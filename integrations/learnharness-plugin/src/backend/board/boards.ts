import { randomUUID, createHash } from "node:crypto";
import fs from "node:fs";
import { MAX_JPEG_BYTES, MAX_VIDEO_BYTES, type AskSource, type AuthorJob, type Board, type BoardScope, type BoardStep, type BoardSummary, type Lang, type Manifest, type Params, type Plan, type PlanStep, type Quality } from "../../shared/types.ts";
import { ProblemError } from "../../shared/problem.ts";
import { isObject } from "../input.ts";
import type { Services } from "../services/index.ts";
import { MAX_ATTEMPTS, writeBox } from "./author.ts";
import type { Engine, FrameResult } from "./engine.ts";
import { exampleOf } from "./examples-pl.ts";
import type { Memory } from "./graph.ts";
import { Media } from "./media.ts";
import { complete, sameParams } from "./params.ts";
import { makePlan, type Draft } from "./planner.ts";
import type { Setup } from "./setup.ts";
import { EngineGone, EngineRefusal } from "./worker-process.ts";
import { keyOf, pointsElsewhere } from "./words.ts";

/** The living boards: one per scope (a session, or our own page), and the ones shown before.
 *
 * Records are kept in memory and written to one file after each change that matters. Pictures come
 * in two rounds: a still of every box as soon as possible, then the films, one after another. */

const KEEP = 60;
const STILL_WIDTH = 960;
export interface AskRequest { scope: BoardScope; text: string; source: AskSource; about?: string; fresh?: boolean }

interface Saved { boards: Board[]; current: Record<BoardScope, string> }
interface Film { boardId: string; stepId: string; quality: Quality }
interface Run { stop: AbortController; source: AskSource; planned: Promise<Board>; done: Promise<void> }

export type Boards = Awaited<ReturnType<typeof openBoards>>;

export async function openBoards(s: Services, engine: Engine, catalog: () => Promise<Manifest[]>, setup: Setup, memory: Memory, boxFolder: string) {
	const media = new Media(s.dataDirectory);
	const store = s.store<Saved>({
		file: "board/boards.json", version: 1, empty: () => ({ boards: [], current: {} }),
		migrate(data) {
			const d = isObject(data) ? data : {};
			const boards = (Array.isArray(d.boards) ? d.boards : []).filter((b): b is Board => isObject(b) && typeof b.id === "string" && typeof b.scope === "string" && Array.isArray(b.steps));
			// Until 0.1.0 a step had one film, always wide.
			for (const board of boards) for (const step of board.steps as (BoardStep & { video?: BoardStep["films"]["wide"] })[]) { step.films ??= { wide: step.video ?? { state: "none" }, compact: { state: "none" } }; delete step.video; }
			const ids = new Set(boards.map((b) => b.id));
			return { boards, current: Object.fromEntries(Object.entries(isObject(d.current) ? d.current : {}).filter(([, id]) => ids.has(id as string))) as Record<string, string> };
		},
	});
	const saved = await store.read();
	const boards = new Map(saved.boards.map((b) => [b.id, b]));
	const current = new Map(Object.entries(saved.current));
	const runs = new Map<BoardScope, Run>();
	const authors = new Map<string, AbortController>();
	const films: Film[] = [];
	let filming = false;

	// What was under way when the app stopped did not finish.
	for (const board of boards.values()) {
		if (board.phase !== "ready" && board.phase !== "failed") board.phase = board.steps.length ? "ready" : "failed";
		if (board.phase === "failed" && !board.problem) board.problem = s.problem("cancelled", { en: "This picture was not finished.", pl: "Ten obraz nie został dokończony." }).problem;
		if (board.author && !["ready", "failed", "cancelled"].includes(board.author.state)) board.author.state = "cancelled";
		for (const step of board.steps) {
			if (step.still && !media.has(media.stillFile(board.id, step.id))) step.still = 0;
			if (step.films.wide.state !== "ready" && step.films.wide.state !== "failed") step.films.wide = { state: "none" };
			else if (step.films.wide.state === "ready" && !media.has(media.filmFile(board.id, step.id))) step.films.wide = { state: "none" };
		}
	}
	void media.sweep(new Set(boards.keys()));

	let revision = Date.now();
	const touch = (board: Board) => {
		board.revision = revision = Math.max(revision + 1, Date.now());
		board.updatedAt = new Date().toISOString();
		if (current.get(board.scope) === board.id) s.emit("board.changed", { scope: board.scope, boardId: board.id, revision: board.revision, phase: board.phase });
	};
	let writing: Promise<unknown> | undefined, again = false;
	/** At most one write runs and one waits; the waiting one takes the newest state. */
	const save = () => {
		if (s.signal.aborted) return;
		if (writing) { again = true; return; }
		writing = store.update(() => ({ boards: [...boards.values()], current: Object.fromEntries(current) }))
			.catch((error) => { if (!s.signal.aborted) s.log.warn("boards could not be saved", error); })
			.finally(() => { writing = undefined; if (again) { again = false; save(); } });
	};
	const forget = () => {
		const shown = new Set(current.values());
		const old = [...boards.values()].filter((b) => !shown.has(b.id)).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
		while (boards.size > KEEP && old.length) { const board = old.shift()!; boards.delete(board.id); void media.drop(board.id); }
		// Sessions come and go: the oldest of many shown boards goes too.
		if (boards.size > KEEP * 3) for (const board of [...boards.values()].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt)).slice(0, boards.size - KEEP * 3)) remove(board);
	};
	function remove(board: Board) {
		authors.get(board.id)?.abort();
		boards.delete(board.id);
		if (current.get(board.scope) === board.id) current.delete(board.scope);
		void media.drop(board.id);
	}

	const need = (id: unknown): Board => {
		const board = typeof id === "string" ? boards.get(id) : undefined;
		if (!board) throw s.problem("not-found", { en: "This board no longer exists.", pl: "Tej tablicy już nie ma." });
		return board;
	};
	const needStep = (board: Board, id: unknown): BoardStep => {
		const step = board.steps.find((item) => item.id === id);
		if (!step) throw s.problem("not-found", { en: "This picture is no longer on the board.", pl: "Tego obrazu nie ma już na tablicy." });
		return step;
	};
	const shown = (scope: BoardScope) => { const id = current.get(scope); return id ? boards.get(id) : undefined; };
	const blank = (scope: BoardScope, asked: string, source: AskSource): Board => {
		const at = new Date().toISOString();
		return { id: randomUUID(), scope, revision: 0, phase: "thinking", asked, source, planBy: "model", title: "", say: "", concept: "", fit: "exact", steps: [], timing: {}, createdAt: at, updatedAt: at };
	};
	const stepOf = (step: PlanStep, manifest: Manifest): BoardStep => ({ id: randomUUID().slice(0, 8), box: step.box, params: complete(manifest, step.params), caption: step.caption, manifest, still: 0, films: { wide: { state: "none" }, compact: { state: "none" } } });

	/** What the learner reads when something goes wrong. Engine trouble also reaches the setup page. */
	const asProblem = (error: unknown): ProblemError => {
		if (error instanceof ProblemError) return error;
		if (error instanceof EngineGone && error.why === "start") return setup.failedToStart(error);
		if (error instanceof EngineGone || error instanceof EngineRefusal) return s.problem("engine-failed", { en: "This picture could not be drawn: {why}", pl: "Nie udało się narysować tego obrazu: {why}" }, { values: { why: error.message.slice(0, 300) }, fix: { en: "Move a slider or ask for it in other words.", pl: "Przesuń suwak albo poproś o to innymi słowami." } });
		s.log.warn("the board failed", error);
		return s.problem("internal", { en: "Something went wrong on the board.", pl: "Coś poszło nie tak na tablicy." });
	};

	// ---------------------------------------------------------------- pictures
	/** Draws the final state of a step as it is now. Returns false when it changed meanwhile. */
	async function still(board: Board, step: BoardStep, signal?: AbortSignal): Promise<boolean> {
		const params = step.params;
		let { jpeg } = await engine.frame(step.box, params, STILL_WIDTH, signal);
		if (jpeg.length > MAX_JPEG_BYTES * 4 / 3) jpeg = (await engine.frame(step.box, params, 640, signal)).jpeg;
		if (step.params !== params || !boards.has(board.id)) return false;
		await media.write(media.stillFile(board.id, step.id), Buffer.from(jpeg, "base64"));
		step.still = Math.max(step.still + 1, Date.now());
		return true;
	}
	function film(board: Board, step: BoardStep, quality: Quality, first = false) {
		const at = films.findIndex((f) => f.stepId === step.id);
		if (at !== -1) films.splice(at, 1);
		step.films.wide = { ...step.films.wide, state: "queued" };
		delete step.films.wide.error;
		const entry = { boardId: board.id, stepId: step.id, quality };
		if (first) films.unshift(entry); else films.push(entry);
		void roll();
	}
	/** Renders the queue, one film at a time, always from the parameters of that moment. */
	async function roll() {
		if (filming) return;
		filming = true;
		for (let next = films.shift(); next && !s.signal.aborted; next = films.shift()) {
			const { boardId, stepId } = next;
			const board = boards.get(boardId), step = board?.steps.find((item) => item.id === stepId);
			if (!board || !step || step.films.wide.state !== "queued") continue;
			if (current.get(board.scope) !== board.id) { step.films.wide = { state: "none" }; continue; } // nobody is looking
			const params = step.params, file = media.filmFile(boardId, stepId), fresh = file.replace(/\.mp4$/, ".new.mp4");
			step.films.wide = { ...step.films.wide, state: "rendering" }; // the previous film stays available
			touch(board);
			try {
				let quality = next.quality;
				let film = await engine.render(step.box, params, quality, fresh, s.signal);
				if (fs.statSync(fresh).size > MAX_VIDEO_BYTES && quality === "good") { quality = "draft"; film = await engine.render(step.box, params, quality, fresh, s.signal); }
				if (fs.statSync(fresh).size > MAX_VIDEO_BYTES) throw new EngineRefusal("the film is too large");
				if (!boards.has(boardId) || !board.steps.includes(step)) { fs.rmSync(fresh, { force: true }); continue; }
				fs.renameSync(fresh, file);
				// Changed while we rendered: `set` has queued it again, and this film is still the best there is.
				const stale = films.some((f) => f.stepId === stepId);
				step.films.wide = { state: stale ? "queued" : "ready", params, seconds: film.seconds };
				board.timing.video ??= Date.now() - (started.get(board.id) ?? Date.now());
			} catch (error) {
				fs.rmSync(fresh, { force: true });
				if (s.signal.aborted) break;
				if (!films.some((f) => f.stepId === stepId)) step.films.wide = { state: "failed", error: asProblem(error).problem.message };
			}
			touch(board);
			save();
		}
		filming = false;
	}
	/** When the ask of a board began, for `timing`. */
	const started = new Map<string, number>();

	/** Stills of all steps, then "ready". Throws only when no step could be drawn. */
	async function draw(board: Board, steps: BoardStep[], signal: AbortSignal | undefined) {
		const quality = s.settings.get().board.quality;
		// The first film starts beside the first still: they use different workers.
		for (const step of steps) film(board, step, quality);
		let failure: unknown, drawn = 0;
		for (const step of steps) {
			try {
				await still(board, step, signal);
				drawn++;
				board.timing.firstFrame ??= Date.now() - (started.get(board.id) ?? Date.now());
				touch(board);
			} catch (error) {
				signal?.throwIfAborted();
				failure ??= error;
				step.films.wide = { state: "failed", error: asProblem(error).problem.message };
			}
		}
		if (failure && !drawn) throw failure;
		board.phase = "ready";
		touch(board);
		save();
	}

	// ---------------------------------------------------------------- asking
	function begin(scope: BoardScope, source: AskSource, work: (signal: AbortSignal, planned: (board: Board) => void) => Promise<void>): Run {
		runs.get(scope)?.stop.abort();
		const stop = new AbortController();
		const signal = AbortSignal.any([stop.signal, s.signal]);
		let tell!: { resolve(board: Board): void; reject(error: unknown): void };
		const planned = new Promise<Board>((resolve, reject) => { tell = { resolve, reject }; });
		planned.catch(() => {});
		const run: Run = { stop, source, planned, done: Promise.resolve() };
		runs.set(scope, run);
		run.done = work(signal, tell.resolve).then(() => tell.reject(new Error("ended without a plan")), (error: unknown) => {
			if (signal.aborted) { tell.reject(s.problem("cancelled", { en: "Stopped.", pl: "Zatrzymano." })); return; }
			const problem = asProblem(error);
			const board = shown(scope);
			if (board) { board.phase = "failed"; board.problem = problem.problem; touch(board); save(); }
			tell.reject(problem);
		}).finally(() => { if (runs.get(scope) === run) runs.delete(scope); });
		return run;
	}
	const put = (board: Board) => { boards.set(board.id, board); current.set(board.scope, board.id); forget(); };

	function ask(request: AskRequest): Run {
		const { scope, text, source } = request, about = request.about ?? "";
		setup.launch(); // throws the reason at once when there is nothing to draw with
		const at = Date.now();
		let holder = shown(scope);
		const before = holder?.steps.length ? structuredClone(holder) : undefined;
		if (!holder) { holder = blank(scope, text, source); put(holder); }
		holder.phase = "thinking";
		holder.asked = text;
		holder.source = source;
		delete holder.problem;
		touch(holder);

		return begin(scope, source, async (signal, planned) => {
			// "Show me this" next to a marked passage is about the passage.
			const subjectText = keyOf(text) && !pointsElsewhere(text) ? text : about.length <= 160 ? about : "";
			engine.warm(); // the second worker too, while the model thinks
			const boxes = await catalog();
			signal.throwIfAborted();
			const known = !request.fresh && subjectText && !(about && subjectText === text) ? memory.recall(subjectText) : undefined;
			const usable = known?.plan.steps.every((step) => boxes.some((m) => m.id === step.box));
			let draft: Draft | undefined;
			if (!known || !usable) {
				const like = `${text} ${about.slice(0, 400)}`;
				const packs = s.peers.context?.active() ?? [];
				draft = await makePlan(s, {
					text, about: about.slice(0, 3000), board: before, another: !!request.fresh, boxes, signal, lang: s.lang(), byTutor: source === "teacher",
					evidence: memory.near(like), likely: memory.rank(like, boxes).slice(0, 5).map((m) => m.id),
					context: packs.length ? { goal: packs.map((p) => p.digest.goal).filter(Boolean).join("; ").slice(0, 400), anchors: (s.peers.context?.anchors() ?? []).slice(0, 16) } : undefined,
				});
			}
			signal.throwIfAborted();

			const apply = async (d: Draft | undefined): Promise<{ board: Board; steps: BoardStep[] }> => {
				const plan: Omit<Plan, "missing"> & { missing?: string } = d?.plan ?? { ...known!.plan, concept: known!.label };
				const manifestOf = (id: string) => boxes.find((m) => m.id === id)!;
				let board: Board, steps: BoardStep[];
				if (d?.mode === "change" && before) {
					board = holder!;
					steps = [];
					board.steps.forEach((step, i) => {
						const next = plan.steps[i]!;
						step.caption = next.caption || step.caption;
						if (!sameParams(step.params, next.params)) { step.params = next.params; steps.push(step); }
					});
					delete board.verdict;
				} else {
					// The old board goes back to what it was, into the history; its place is taken by a new one.
					if (before) Object.assign(holder!, { phase: before.phase === "failed" ? "failed" : "ready", asked: before.asked, source: before.source, ...(before.problem ? { problem: before.problem } : {}) });
					board = holder!.steps.length ? blank(scope, text, source) : holder!;
					board.steps = steps = plan.steps.map((step) => stepOf(step, manifestOf(step.box)));
				}
				Object.assign(board, { phase: "drawing", asked: text, source, planBy: d ? "model" : "graph", title: plan.title, say: plan.say, concept: plan.concept, fit: plan.fit, timing: { plan: Date.now() - at } });
				started.set(board.id, at);
				put(board);
				touch(board);
				save();
				return { board, steps };
			};
			let { board, steps } = await apply(draft);
			planned(board);
			try { await draw(board, steps, signal); } catch (error) {
				signal.throwIfAborted();
				const old = board, changed = old === holder && !!before;
				// A change that cannot be drawn gives the picture back that was there.
				if (changed) Object.assign(old, structuredClone(before), { asked: text, source });
				// The plan was well formed but the engine cannot draw it, for example a formula it does
				// not understand. The planner sees the reason once, if it was not corrected before.
				if (!(error instanceof EngineRefusal) || !draft || draft.corrected) throw error;
				draft = await draft.again([`The engine could not draw ${steps.map((step) => step.box).join(", ")}: ${error.message}`]);
				signal.throwIfAborted();
				if (!changed) old.steps = [];
				({ board, steps } = await apply({ ...draft, mode: "new" }));
				if (old !== board && !changed) remove(old);
				await draw(board, steps, signal);
			}
			if (draft && draft.mode === "new" || known) {
				const plan: Plan = { title: board.title, say: board.say, concept: board.concept, fit: board.fit, steps: board.steps.map(({ box, params, caption }) => ({ box, params, caption })) };
				const wordings = [...(draft?.also ?? []), ...(subjectText && !(about && subjectText === text) ? [subjectText] : [])];
				await memory.record({ plan, wordings });
			}
			if (draft?.plan.missing) {
				board.author = { missing: draft.plan.missing, state: "cancelled", attempt: 0 };
				if (s.settings.get().board.growLibrary && memory.mayAuthor(board.concept)) author(board);
				else { touch(board); save(); }
			}
		});
	}

	// ---------------------------------------------------------------- writing a new box
	function author(board: Board) {
		const missing = board.author?.missing;
		if (!missing) throw s.problem("bad-input", { en: "Nothing is missing on this board.", pl: "Na tej tablicy niczego nie brakuje." });
		if (authors.has(board.id)) return;
		const stop = new AbortController(), signal = AbortSignal.any([stop.signal, s.signal]);
		authors.set(board.id, stop);
		const job: AuthorJob = { missing, state: "writing", attempt: 1 };
		board.author = job;
		touch(board);
		const change = (part: Partial<AuthorJob>) => { Object.assign(job, part); touch(board); };
		void (async () => {
			try {
				const lang: Lang = s.lang();
				const box = await writeBox(s, engine, boxFolder, { missing, asked: board.asked, concept: board.concept, nearest: board.steps[0]?.box ?? "", lang }, signal, change);
				const params = complete(box, box.example);
				delete job.error;
				change({ state: "ready", box, params });
				s.emit("board.library", { reason: "box-added" });
				// From now on this idea is shown with its own box, whether or not this board is switched.
				if (board.concept) await memory.record({ plan: { concept: board.concept, title: board.title, say: box.says[lang], fit: "exact", steps: [{ box: box.id, params, caption: "" }] }, wordings: [] });
			} catch (error) {
				if (signal.aborted) { job.state = "cancelled"; if (!s.signal.aborted) touch(board); return; }
				change({ state: "failed", error: asProblem(error).problem.message });
				if (job.attempt >= MAX_ATTEMPTS && board.concept) await memory.authorFailed(board.concept).catch(() => {});
			} finally { authors.delete(board.id); save(); }
		})();
	}
	function accept(board: Board) {
		const job = board.author;
		if (job?.state !== "ready" || !job.box) throw s.problem("not-found", { en: "There is no new box to use yet.", pl: "Nowa wizualizacja nie jest jeszcze gotowa." });
		const step = stepOf({ box: job.box.id, params: job.params ?? {}, caption: job.box.says[s.lang()] }, job.box);
		board.steps = [step];
		board.say = step.caption; // the old words apologised for the old picture
		step.caption = "";
		board.fit = "exact";
		board.phase = "drawing";
		delete board.author;
		delete board.verdict;
		delete board.problem;
		started.set(board.id, Date.now());
		board.timing = {};
		redraw(board, [step]);
	}
	/** Pictures for a board that needs no plan. */
	function redraw(board: Board, steps: BoardStep[]) {
		touch(board);
		save();
		begin(board.scope, board.source, async (signal, planned) => { planned(board); await draw(board, steps, signal); });
	}

	// ---------------------------------------------------------------- the rest
	return {
		ask,
		get: shown,
		need,
		running: (scope: BoardScope) => runs.get(scope),
		async show(scope: BoardScope, wanted: { box: string; params?: Params; caption?: string }[], title: string, source: AskSource): Promise<Board> {
			setup.launch();
			const boxes = await catalog().catch((error) => { throw asProblem(error); });
			const steps = wanted.map(({ box, params, caption }) => {
				const manifest = boxes.find((m) => m.id === box);
				if (!manifest) throw s.problem("not-found", { en: "There is no box called {box}.", pl: "Nie ma wizualizacji {box}." }, { values: { box } });
				return stepOf({ box, params: params ?? exampleOf(manifest, s.lang()), caption: caption ?? "" }, manifest);
			});
			const board = blank(scope, title || steps[0]!.manifest.title[s.lang()], source);
			Object.assign(board, { phase: "drawing", planBy: "learner", title: title || steps.map((step) => step.manifest.title[s.lang()]).join(" + "), say: steps.length === 1 ? steps[0]!.manifest.says[s.lang()] : "", steps });
			started.set(board.id, Date.now());
			const holder = shown(scope);
			if (holder && !holder.steps.length) remove(holder); else if (holder && holder.phase !== "failed") holder.phase = "ready";
			put(board);
			redraw(board, steps);
			void memory.touch(steps.map((step) => step.box)).catch(() => {});
			return board;
		},
		async readStill(boardId: string, stepId: string) {
			const board = need(boardId), step = needStep(board, stepId), number = step.still;
			const bytes = number ? await media.read(media.stillFile(board.id, step.id)) : undefined;
			if (!bytes) throw s.problem("not-found", { en: "There is no picture yet.", pl: "Obrazu jeszcze nie ma." });
			return { still: number, jpeg: bytes.toString("base64") };
		},
		async readFilm(boardId: string, stepId: string) {
			const step = needStep(need(boardId), stepId);
			if (!step.films.wide.params) return null;
			const { params, seconds = 0 } = step.films.wide;
			const bytes = await media.read(media.filmFile(boardId, stepId));
			return bytes ? { mp4: bytes.toString("base64"), seconds, params } : null;
		},
		async frame(boardId: string, stepId: string, params: Params, width: number): Promise<FrameResult | { overtaken: true }> {
			const step = needStep(need(boardId), stepId);
			setup.launch();
			return engine.drag(step.box, complete(step.manifest, params, step.params), width).then((result) => ("overtaken" in result ? { overtaken: true as const } : { jpeg: result.jpeg, params: result.params, ms: result.ms }), (error) => { throw asProblem(error); });
		},
		async set(boardId: string, stepId: string, params: Params): Promise<Board> {
			const board = need(boardId), step = needStep(board, stepId);
			setup.launch();
			const next = complete(step.manifest, params, step.params);
			if (sameParams(next, step.params) && step.still) return board;
			step.params = next;
			film(board, step, s.settings.get().board.quality, true);
			// The newest value of the slider wins; an older still that arrives late is dropped by `still`.
			void still(board, step).then((fresh) => { if (fresh) { delete board.problem; if (board.phase === "failed") board.phase = "ready"; touch(board); save(); } }, (error) => {
				if (s.signal.aborted || step.params !== next) return;
				board.problem = asProblem(error).problem;
				touch(board);
			});
			touch(board);
			save();
			return board;
		},
		render(boardId: string, stepId: string, quality: Quality): Board {
			const board = need(boardId), step = needStep(board, stepId);
			setup.launch();
			film(board, step, quality, true);
			touch(board);
			return board;
		},
		async judge(boardId: string, verdict: "kept" | "rejected" | null): Promise<Board> {
			const board = need(boardId), from = board.verdict;
			if (from === (verdict ?? undefined)) return board;
			if (verdict) board.verdict = verdict; else delete board.verdict;
			touch(board);
			save();
			await memory.judge({ concept: board.concept, steps: board.steps.map(({ box, params, caption }) => ({ box, params, caption })), from, to: verdict, title: board.title, say: board.say, fit: board.fit });
			return board;
		},
		authorAction(boardId: string, action: "accept" | "cancel" | "start"): Board {
			const board = need(boardId);
			if (action === "accept") { setup.launch(); accept(board); }
			else if (action === "start") { setup.launch(); author(board); }
			else {
				authors.get(board.id)?.abort();
				if (board.author) board.author.state = "cancelled";
				touch(board);
				save();
			}
			return board;
		},
		history(scope: BoardScope | undefined, limit: number): BoardSummary[] {
			return [...boards.values()].filter((b) => b.steps.length && (!scope || b.scope === scope)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit)
				.map((b) => ({ id: b.id, scope: b.scope, title: b.title, concept: b.concept, asked: b.asked, boxes: b.steps.map((step) => step.box), ...(b.verdict ? { verdict: b.verdict } : {}), updatedAt: b.updatedAt }));
		},
		async open(boardId: string, scope: BoardScope): Promise<Board> {
			const old = need(boardId);
			let board = old;
			if (old.scope !== scope) {
				board = { ...structuredClone(old), id: randomUUID(), scope, createdAt: new Date().toISOString() };
				if (board.author && board.author.state !== "ready") board.author.state = "cancelled";
				for (const step of board.steps) for (const file of ["stillFile", "filmFile"] as const) await media.copy(media[file](old.id, step.id), media[file](board.id, step.id));
			}
			runs.get(scope)?.stop.abort();
			const holder = shown(scope);
			if (holder && holder !== board) { if (holder.steps.length) { if (holder.phase === "thinking" || holder.phase === "drawing") holder.phase = "ready"; } else remove(holder); }
			put(board);
			const lost = board.steps.filter((step) => !media.has(media.stillFile(board.id, step.id)) || step.films.wide.state === "none");
			if (lost.length && setup.ready()) { board.phase = "drawing"; redraw(board, lost); } else { board.phase = "ready"; touch(board); save(); }
			return board;
		},
		delete(boardId: string) {
			const board = need(boardId);
			if (current.get(board.scope) === board.id) runs.get(board.scope)?.stop.abort();
			remove(board);
			s.emit("board.changed", { scope: board.scope, boardId: board.id, revision: revision = Math.max(revision + 1, Date.now()), phase: "ready" });
			save();
		},
		async thumb(box: string): Promise<string> {
			const boxes = await catalog().catch((error) => { throw asProblem(error); });
			const manifest = boxes.find((m) => m.id === box);
			if (!manifest) throw s.problem("not-found", { en: "There is no box called {box}.", pl: "Nie ma wizualizacji {box}." }, { values: { box } });
			const version = createHash("sha256").update(JSON.stringify([s.ctx.manifest.version, manifest, exampleOf(manifest, s.lang())])).digest("hex").slice(0, 10);
			const file = media.thumbFile(box, version);
			const ready = await media.read(file);
			if (ready) return ready.toString("base64");
			const { jpeg } = await engine.frame(box, exampleOf(manifest, s.lang()), 320).catch((error) => { throw asProblem(error); });
			await media.write(file, Buffer.from(jpeg, "base64"));
			return jpeg;
		},
		async dispose() {
			for (const run of runs.values()) run.stop.abort();
			await Promise.allSettled([...runs.values()].map((run) => run.done));
		},
		/** Save after a change made elsewhere, for tests. */
		settled: async () => { while (writing) await writing; },
	};
}
