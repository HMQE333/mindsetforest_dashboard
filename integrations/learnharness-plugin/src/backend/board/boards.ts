import { randomUUID, createHash } from "node:crypto";
import { commandIn } from "../../shared/commands.ts";
import { compareMode, paramsFor, wordsOnly } from "../../shared/picture.ts";
import { MAX_JPEG_BYTES, tutorScope, type AskSource, type Board, type BoardScope, type BoardStep, type BoardSummary, type AuthorJob, type FactRow, type Manifest, type Params, type Plan, type PlanStep, type Quality, type Theme, type View } from "../../shared/types.ts";
import { ProblemError } from "../../shared/problem.ts";
import type { Services } from "../services/index.ts";
import type { Engine, FrameResult } from "./engine.ts";
import { exampleOf } from "./examples-pl.ts";
import { createFilms } from "./films.ts";
import type { Memory } from "./graph.ts";
import { contentKey, Media } from "./media.ts";
import { openNewBoxes } from "./new-boxes.ts";
import { complete, sameParams } from "./params.ts";
import { makePlan, type Draft } from "./planner.ts";
import { readyPlan } from "./ready-plans.ts";
import type { Setup } from "./setup.ts";
import { beginVersion, capture, childOf, compareWith, dropVersion, emptyPast, load, pack, parentOf, requestsOf, thin, unpack, versionNow, type Past, type Saved, type Step } from "./versions.ts";
import { EngineGone, EngineRefusal } from "./worker-process.ts";
import { goesFrom, wordsStay } from "./swap.ts";
import { asksInside, goesOn, keyOf, pointsElsewhere } from "./words.ts";

/** The living boards: one per scope (a session, the tutor's place beside it, or our own page), and the ones
 * shown before. Each is one version out of its past (versions.ts), with pictures that are named by what they
 * show (media.ts) and films that are made while somebody looks (films.ts).
 *
 * Records are kept in memory and written to one file after each change that matters. */

/** Boards kept in all. Kept pictures and those on a screen are not counted out until there are HARD_KEEP. */
const KEEP = 150, HARD_KEEP = 600;
/** Boards beyond the newest so many hold only their kept versions and the last one. */
const WITH_PAST = 40;
const SLIDER_MS = 60_000;
/** A view counts as looked at when it was asked for within this time of the last look at the scope: a page asks again
 * after every change, so one that went away falls behind at once. */
const LOOK_MS = 5000, THEME_MS = 3000;
const STILL_WIDTH = { wide: 960, compact: 800, wideHalves: 1280, compactHalves: 640 };

export interface AskRequest { scope: BoardScope; text: string; source: AskSource; about?: string; fresh?: boolean; view?: View | undefined; /** A change starts from this board of another scope; the answer goes to `scope`. */ from?: Board | undefined }
interface Run { stop: AbortController; source: AskSource; planned: Promise<Board>; /** The words were read against the picture, or nobody will. */ read: Promise<void>; done: Promise<void>; /** This board goes into the memory when it is done; a verdict on it waits until then. */ recording?: Board | undefined; /** Takes back what is on the board but was not drawn yet; false when there was nothing of it left. */ undo?: (() => boolean) | undefined }

export type Boards = Awaited<ReturnType<typeof openBoards>>;

export async function openBoards(s: Services, engine: Engine, catalog: () => Promise<Manifest[]>, setup: Setup, memory: Memory, boxFolder: string) {
	const media = new Media(s.dataDirectory);
	const store = s.store<Saved>({ file: "board/boards.json", version: 2, empty: () => ({ boards: [], past: {}, current: {} }), migrate: unpack });
	const saved = await store.read();
	const boards = new Map(saved.boards.map((b) => [b.id, b]));
	const pasts = new Map(Object.entries(saved.past));
	const current = new Map(Object.entries(saved.current));
	const runs = new Map<BoardScope, Run>();
	/** When somebody last asked for or changed a board, and when the ask of it began, for `timing`. */
	const acted = new Map<string, number>(), started = new Map<string, number>();
	const seen = new Map<BoardScope, Map<View, number>>();
	/** The palette of the pages. Two pages that do not agree must not take each other's pictures away in turns, so a change is
	 * taken back only after a while. */
	let theme: Theme = saved.theme ?? "dark", themeSince = 0;

	const pastOf = (board: Board): Past => { let past = pasts.get(board.id); if (!past) pasts.set(board.id, past = emptyPast()); return past; };
	const shown = (scope: BoardScope) => { const id = current.get(scope); return id ? boards.get(id) : undefined; };
	const isShown = (board: Board) => current.get(board.scope) === board.id;
	const usedBy = (board: Board) => new Set([board, ...pastOf(board).list].flatMap(({ steps }) => steps).flatMap((step: BoardStep) => [contentKey(step), ...(["wide", "compact"] as const).flatMap((view) => { const film = step.films[view]; return film.params ? [contentKey({ box: step.box, params: film.params, compare: film.compare, short: film.short })] : []; })]));

	const films = createFilms({
		engine, media, signal: s.signal,
		shown: (id) => { const board = boards.get(id); return board && isShown(board) ? board : undefined; },
		views: (board) => views(board.scope),
		theme: () => theme,
		actedAt: (id) => acted.get(id) ?? 0,
		changed(board, done) {
			if (done) { board.timing.video ??= Date.now() - (started.get(board.id) ?? Date.now()); void media.tidy(board.id, usedBy(board)); }
			touch(board);
			save();
		},
		why: (error) => asProblem(error, true).problem.message,
	});

	// ---------------------------------------------------------------- who looks
	function see(scope: BoardScope, view: View | undefined) {
		if (!view) return;
		let looks = seen.get(scope);
		if (!looks) seen.set(scope, looks = new Map());
		looks.set(view, Date.now());
	}
	function wear(wanted: Theme | undefined) {
		if (!wanted || wanted === theme || Date.now() - themeSince < THEME_MS) return;
		theme = wanted;
		themeSince = Date.now();
		films.prune();
		save();
		// The board that is asked for is looked after by whoever asks; these are on other pages.
		for (const scope of seen.keys()) { const board = shown(scope); if (board) heal(board); }
	}
	/** The picture that a step shows on the pages as they look now. */
	const faceOf = (step: BoardStep) => `${contentKey(step)}${theme === "light" ? ".light" : ""}`;
	/** The views somebody looks at, the latest first. */
	function views(scope: BoardScope): View[] {
		const looks = [...(seen.get(scope) ?? [])].sort((a, b) => b[1] - a[1]);
		return looks.length ? looks.filter(([, at]) => looks[0]![1] - at <= LOOK_MS).map(([view]) => view) : ["wide"];
	}

	// ---------------------------------------------------------------- records
	let revision = Date.now();
	/** What the page may do with this version. */
	function mark(board: Board) {
		const past = pastOf(board), before = parentOf(past);
		board.version = past.list.length ? past.now : 1;
		board.back = !!before || (!!past.replaced && boards.has(past.replaced));
		board.forward = !!childOf(past) || !!next(board);
		for (const step of board.steps) { if (compareWith(before, step, "en")) step.comparable = true; else delete step.comparable; }
		return board;
	}
	/** The newest board that took this one's place. */
	const next = (board: Board) => [...boards.values()].filter((b) => b.scope === board.scope && pasts.get(b.id)?.replaced === board.id && b.steps.length).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
	const touch = (board: Board) => {
		if (!boards.has(board.id)) return;
		capture(board, pastOf(board));
		films.prune();
		board.revision = revision = Math.max(revision + 1, Date.now());
		board.updatedAt = new Date().toISOString();
		if (isShown(board)) s.emit("board.changed", { scope: board.scope, boardId: board.id, revision: board.revision, phase: board.phase });
	};
	let writing: Promise<unknown> | undefined, again = false;
	/** At most one write runs and one waits; the waiting one takes the newest state. */
	const save = () => {
		if (s.signal.aborted) return;
		if (writing) { again = true; return; }
		writing = store.update(() => pack({ boards: [...boards.values()], past: Object.fromEntries(pasts), current: Object.fromEntries(current), ...(theme === "light" ? { theme } : {}) }) as unknown as Saved)
			.catch((error) => { if (!s.signal.aborted) s.log.warn("boards could not be saved", error); })
			.finally(() => { writing = undefined; if (again) { again = false; save(); } });
	};
	const isKept = (board: Board) => board.verdict === "kept" || pastOf(board).list.some((v) => v.verdict === "kept");
	const forget = () => {
		const byAge = [...boards.values()].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
		for (const board of byAge.slice(0, -WITH_PAST)) if (!isShown(board) && thin(pastOf(board))) void media.tidy(board.id, usedBy(board));
		for (const board of byAge) if (boards.size > KEEP && !isShown(board) && !isKept(board)) remove(board);
		for (const board of byAge) if (boards.size > HARD_KEEP) remove(board);
	};
	function remove(board: Board) {
		newBoxes.cancel(board);
		const before = pasts.get(board.id)?.replaced;
		for (const past of pasts.values()) if (past.replaced === board.id) { if (before) past.replaced = before; else delete past.replaced; }
		boards.delete(board.id);
		pasts.delete(board.id);
		for (const map of [acted, started]) map.delete(board.id);
		if (isShown(board)) current.delete(board.scope);
		films.prune();
		void media.drop(board.id);
	}
	const need = (id: unknown): Board => {
		const board = typeof id === "string" ? boards.get(id) : undefined;
		if (!board) throw s.problem("not-found", { en: "This board no longer exists.", pl: "Tej tablicy już nie ma." });
		return board;
	};
	const needStep = (board: Board, id: unknown): Step => {
		const step = board.steps.find((item) => item.id === id);
		if (!step) throw s.problem("not-found", { en: "This picture is no longer on the board.", pl: "Tego obrazu nie ma już na tablicy." });
		return step;
	};
	const blank = (scope: BoardScope, asked: string, source: AskSource): Board => {
		const at = new Date().toISOString();
		return { id: randomUUID(), scope, revision: 0, phase: "thinking", asked, source, planBy: "model", title: "", say: "", concept: "", fit: "exact", steps: [], timing: {}, createdAt: at, updatedAt: at };
	};
	const stepOf = (step: PlanStep, manifest: Manifest): Step => ({
		id: randomUUID().slice(0, 8), box: step.box, params: complete(manifest, step.params), caption: step.caption.trim(), manifest, still: 0, films: { wide: { state: "none" }, compact: { state: "none" } },
		...(step.controls?.length ? { controls: step.controls } : {}), ...(step.compare ? { compare: step.compare, comparedBy: "plan" as const } : {}), ...(step.short ? { short: step.short } : {}), ...(step.look?.trim() ? { look: step.look.trim() } : {}),
	});
	/** What the planner and the graph know of a step: not a comparison the learner made for a moment. */
	const planStep = ({ box, params, caption, controls, compare, comparedBy, own, short, look }: Step): PlanStep => {
		const side = comparedBy === "learner" ? own : compare;
		return { box, params, caption, ...(controls ? { controls } : {}), ...(side ? { compare: side } : {}), ...(short ? { short } : {}), ...(look ? { look } : {}) };
	};
	/** This board takes the place in its scope. */
	const put = (board: Board) => {
		const before = shown(board.scope);
		boards.set(board.id, board);
		current.set(board.scope, board.id);
		if (before && before !== board) newBoxes.left(before);
		forget();
	};
	/** `board` comes after `before`: "back" leads there. Never in a circle. */
	const follow = (board: Board, before: Board | undefined) => {
		if (!before?.steps.length || before === board) return;
		for (let id: string | undefined = before.id; id; id = pasts.get(id)?.replaced) if (id === board.id) return;
		pastOf(board).replaced = before.id;
	};

	/** What the learner reads when something goes wrong. Engine trouble also reaches the setup page, but not
	 * when only the films cannot be made. */
	const asProblem = (error: unknown, film = false): ProblemError => {
		if (error instanceof ProblemError) return error;
		if (!film && error instanceof EngineGone && error.why === "start") return setup.failedToStart(error);
		if (film && error instanceof EngineGone) return s.problem("engine-failed", { en: "The film could not be made this time.", pl: "Tym razem nie udało się zrobić filmu." }, { detail: error.message.slice(0, 300) });
		// The engine speaks English and to a programmer, so what it said goes under "details".
		if (error instanceof EngineGone) return s.problem("engine-failed", error.why === "timeout"
			? { en: "Drawing this picture took too long, so it was stopped.", pl: "Rysowanie tego obrazu trwało zbyt długo, więc zostało przerwane." }
			: { en: "The drawing engine stopped in the middle of this picture.", pl: "Silnik rysujący zatrzymał się w połowie tego obrazu." }, { detail: error.message.slice(0, 300), fix: { en: "Try again: the engine starts by itself.", pl: "Spróbuj jeszcze raz: silnik uruchomi się sam." } });
		// An extra pack that a newer version came without, or a box they deleted: no slider and no other words bring it back.
		if (error instanceof EngineRefusal && /\bno box called\b/.test(error.message)) return s.problem("engine-failed", { en: "The box this picture was made with is no longer on the shelf.", pl: "Nie ma już klocka, z którego powstał ten obraz." }, { detail: error.message.slice(0, 300), fix: { en: "If it came with an extra pack, install the version of the plugin that holds the pack: the picture is saved and will draw again. Or ask for another picture.", pl: "Jeśli był z dodatkowej paczki, zainstaluj wersję wtyczki z tą paczką: obraz jest zapisany i narysuje się znowu. Możesz też poprosić o inny obraz." } });
		if (error instanceof EngineRefusal) return s.problem("engine-failed", { en: "This picture could not be drawn with these numbers and words.", pl: "Nie udało się narysować tego obrazu z tymi liczbami i słowami." }, { detail: error.message.slice(0, 300), fix: { en: "Move a slider or ask for it in other words.", pl: "Przesuń suwak albo poproś o to innymi słowami." } });
		s.log.warn("the board failed", error);
		return s.problem("internal", { en: "Something went wrong on the board.", pl: "Coś poszło nie tak na tablicy." });
	};
	const newBoxes = await openNewBoxes(s, engine, boxFolder, memory, { shown: isShown, changed: (board) => { touch(board); save(); }, why: (error) => asProblem(error).problem.message, finished: (board) => void swap(board) });

	// ---------------------------------------------------------------- pictures
	const drawing = new Map<string, Promise<string>>();
	/** The final state of a step in one view, from disk or drawn now. Resolves with the file. */
	async function picture(boardId: string, step: BoardStep, view: View, signal?: AbortSignal): Promise<string> {
		const { box, compare, manifest } = step, params = paramsFor(step, view), colours = theme, file = media.still(boardId, contentKey(step), view, colours);
		if (media.has(file)) return file;
		const now = drawing.get(file);
		// Somebody else is drawing it; if they give up, it is our turn.
		if (now) return now.catch((error) => { if (signal?.aborted) throw signal.reason; if (error instanceof EngineRefusal || error instanceof EngineGone || error instanceof ProblemError) throw error; return picture(boardId, step, view, signal); });
		const work = (async () => {
			const width = STILL_WIDTH[compareMode(manifest, compare) === "halves" ? `${view}Halves` as const : view], how = { view, compare, theme: colours, signal };
			let { jpeg } = await engine.frame(box, params, width, how);
			if (jpeg.length > MAX_JPEG_BYTES * 4 / 3) jpeg = (await engine.frame(box, params, 640, how)).jpeg;
			if (boards.has(boardId)) await media.write(file, Buffer.from(jpeg, "base64"));
			return file;
		})().finally(() => drawing.delete(file));
		drawing.set(file, work);
		return work;
	}
	/** Makes sure the step's picture is there as the step is now. False when it changed meanwhile. */
	async function still(board: Board, id: string, view: View, signal?: AbortSignal): Promise<boolean> {
		const step = board.steps.find((item) => item.id === id);
		if (!step) return false;
		const face = faceOf(step);
		await picture(board.id, step, view, signal);
		const now = board.steps.find((item) => item.id === id) as Step | undefined;
		if (!now || faceOf(now) !== face || !boards.has(board.id)) return false;
		if (now.drawn !== face) { now.drawn = face; now.still = Math.max(now.still + 1, Date.now()); }
		return true;
	}
	/** Films of these steps, for everybody who looks. */
	const film = (board: Board, steps: readonly BoardStep[]) => { for (const view of views(board.scope)) for (const step of steps) films.want(board, step, view, s.settings.get().board.quality); };

	/** One row of numbers per step, and one more for the other side of a comparison. */
	async function factsOf(steps: readonly PlanStep[], manifestOf: (box: string) => Manifest | undefined, signal?: AbortSignal): Promise<FactRow[]> {
		return (await Promise.all(steps.map(async ({ box, params, compare }) => {
			const sides = [params, ...(compare ? [{ ...params, ...compare.params }] : [])];
			return manifestOf(box) ? engine.facts(box, sides, signal, { words: true, course: true }) : sides.map((side) => ({ params: side, facts: {}, warnings: [] }));
		}))).flat();
	}
	/** The finished film of each step as one picture for the reader, in the view somebody looks at. A film that is being made is waited for; for a picture that is
	 * not on the board yet the engine makes a draft. */
	const sheetsOf = (scope: BoardScope, steps: readonly PlanStep[], signal: AbortSignal): Promise<string[]> => {
		const view = views(scope)[0]!, colours = theme;
		return Promise.all(steps.map(async (step) => {
			const content = contentKey(step), here = () => { const board = shown(scope), mine = board?.steps.find((item) => contentKey(item) === content); return board && mine && { board, mine }; };
			for (let now = here(); now && films.awaited(now.board, now.mine, view); now = here()) { await new Promise((resolve) => setTimeout(resolve, 60)); signal.throwIfAborted(); }
			const file = () => { const now = here(); return now && media.bestFilm(now.board.id, content, view, colours); };
			return engine.sheet(step.box, paramsFor(step, view), file, { view, compare: step.compare, theme: colours, signal });
		}));
	};
	/** Whether a change can be seen at all, in the view somebody looks at. */
	const sameDrawing = async (scope: BoardScope, one: PlanStep, other: PlanStep, signal: AbortSignal): Promise<boolean> => {
		const view = views(scope)[0]!, [a, b] = await Promise.all([one, other].map((step) => engine.frame(step.box, paramsFor(step, view), 640, { view, compare: step.compare, theme, signal })));
		return a!.jpeg === b!.jpeg;
	};
	/** The numbers of the picture shown, for the tutor. Quietly: a picture is good without them. */
	async function facts(board: Board): Promise<void> {
		await Promise.all(board.steps.map(async (step) => {
			if (step.facts || !Object.keys(step.manifest.facts ?? {}).length) return;
			const [row] = await engine.facts(step.box, [step.params], s.signal).catch(() => []);
			const now = board.steps.find((item) => item.id === step.id);
			if (row && now?.params === step.params) now.facts = row.facts;
		}));
	}

	/** Stills of all steps, then "ready", unless its words are still being read. Throws only when none could be drawn. */
	async function draw(board: Board, signal: AbortSignal, onFirst = () => {}, done = true) {
		// The first film starts beside the first still: they use different workers.
		film(board, board.steps);
		void facts(board);
		const view = views(board.scope)[0]!;
		let failure: unknown, drawn = 0;
		for (const { id } of [...board.steps]) {
			try {
				await still(board, id, view, signal);
				signal.throwIfAborted(); // a picture found on disk does not notice that it was taken back
				if (!drawn++) onFirst();
				board.timing.firstFrame ??= Date.now() - (started.get(board.id) ?? Date.now());
				touch(board);
			} catch (error) {
				signal.throwIfAborted();
				failure ??= error;
				const step = board.steps.find((item) => item.id === id), message = asProblem(error).problem.message;
				if (step) step.films = { ...step.films, [view]: { state: "failed", error: message } };
				if (error instanceof EngineGone && error.why === "start") break;
			}
		}
		if (failure && !drawn) throw failure;
		if (done) board.phase = "ready";
		touch(board);
		save();
	}
	/** Being drawn for a finished board, or could not be: that is not tried again at every look. */
	const healed = new Set<string>();
	/** A finished board without a picture or film in a view somebody looks at: after a restart in the middle, in a view
	 * nobody asked for so far, or because what came after it was taken back. */
	function heal(board: Board) {
		if (s.signal.aborted || !board.steps.length || (board.phase !== "ready" && board.phase !== "failed") || runs.has(board.scope) || !setup.ready() || !isShown(board)) return;
		const wanted = views(board.scope);
		for (const step of board.steps as Step[]) for (const view of wanted) {
			const file = media.still(board.id, contentKey(step), view, theme);
			if (!(step.drawn === faceOf(step) && media.has(file)) && !healed.has(file)) {
				healed.add(file);
				void still(board, step.id, view, s.signal).then((fresh) => { healed.delete(file); if (fresh) { if (board.phase === "failed" && !board.problem) board.phase = "ready"; touch(board); save(); } }, (error) => {
					if (s.signal.aborted || step.still) return;
					board.problem = asProblem(error).problem;
					touch(board);
				});
			}
			const { state } = step.films[view];
			if (state === "none" || (state === "ready" && !films.fileOf(board.id, step, view)) || ((state === "queued" || state === "rendering") && !films.awaited(board, step, view))) films.want(board, step, view, s.settings.get().board.quality);
		}
	}

	// ---------------------------------------------------------------- one thing at a time in a scope
	/** Ends what is going on in a scope and gives back what the learner saw before it. True when that took a picture
	 * off the board which was not drawn yet. */
	function halt(scope: BoardScope): boolean {
		const run = runs.get(scope);
		let taken = false;
		if (run) { runs.delete(scope); run.stop.abort(); taken = run.undo?.() ?? false; run.undo = undefined; }
		const board = shown(scope);
		if (board && (board.phase === "thinking" || board.phase === "drawing")) calm(board);
		return taken;
	}
	/** Nobody thinks about it any more: the picture is what it is, and an empty board says that it was stopped. */
	const unfinished = () => s.problem("cancelled", { en: "This picture was not finished.", pl: "Ten obraz nie został dokończony." }).problem;
	function calm(board: Board) {
		const version = versionNow(pastOf(board));
		if (version) { board.asked = version.asked; board.source = version.source; }
		if (board.steps.length) board.phase = "ready";
		else { board.phase = "failed"; board.problem ??= unfinished(); }
		delete board.since;
		delete board.nearby;
	}
	function begin(scope: BoardScope, source: AskSource, asked: string, work: (run: Run, signal: AbortSignal, planned: (board: Board) => void, read: () => void) => Promise<void>): Run {
		const stop = new AbortController();
		const signal = AbortSignal.any([stop.signal, s.signal]);
		let tell!: { resolve(board: Board): void; reject(error: unknown): void };
		const planned = new Promise<Board>((resolve, reject) => { tell = { resolve, reject }; });
		planned.catch(() => {});
		let read!: () => void;
		const run: Run = { stop, source, planned, read: new Promise((resolve) => { read = resolve; }), done: Promise.resolve() };
		runs.set(scope, run);
		run.done = work(run, signal, tell.resolve, read).then(() => tell.reject(new Error("ended without a plan")), (error: unknown) => {
			if (signal.aborted) { tell.reject(s.problem("cancelled", { en: "Stopped.", pl: "Zatrzymano." })); return; }
			const problem = asProblem(error);
			run.undo?.();
			run.undo = undefined;
			const board = shown(scope);
			if (board) { calm(board); Object.assign(board, { phase: "failed", asked, problem: problem.problem }); touch(board); save(); }
			tell.reject(problem);
		}).finally(() => {
			read();
			if (runs.get(scope) !== run) return;
			runs.delete(scope);
			// What stands there now may lack a picture or a film that made way for this run.
			const board = shown(scope);
			if (board) heal(board);
		});
		return run;
	}
	const undoVersion = (board: Board, version: number) => () => {
		const past = pastOf(board), before = parentOf(past);
		if (past.now !== version || !before) return false;
		load(board, past, before.n);
		dropVersion(past, version);
		calm(board);
		filmAgain(board);
		touch(board);
		save();
		return true;
	};
	/** A board that comes back gets the films that made way for what came after it. */
	const filmAgain = (board: Board) => { if (setup.ready()) film(board, board.steps); };
	/** Takes a board away that could not be drawn, or was stopped before it was. */
	const undoBoard = (board: Board, before: Board | undefined) => () => {
		if (pastOf(board).now !== 1) return false; // the learner has moved a slider of it already: it is theirs
		if (before && boards.has(before.id)) {
			current.set(before.scope, before.id);
			remove(board);
			calm(before);
			filmAgain(before);
			touch(before);
		} else {
			// Nothing was there before: an empty board that can say what went wrong.
			pasts.set(board.id, emptyPast());
			Object.assign(board, { steps: [], title: "", say: "", concept: "" });
		}
		save();
		return true;
	};

	function ask(request: AskRequest): Run {
		const { scope, text, source, view } = request, about = request.about ?? "";
		if (!setup.ready()) setup.launch(); // throws the reason at once when there is nothing to draw with
		const at = Date.now();
		see(scope, view);
		halt(scope);
		const base = request.from ?? shown(scope);
		/** What the planner sees; a slider may move while it thinks. */
		const before = base?.steps.length ? { title: base.title, concept: base.concept, say: base.say, asked: requestsOf(pastOf(base), (id) => pasts.get(id), (said) => goesOn(said) || pointsElsewhere(said)), steps: base.steps.map((step) => ({ ...step })) } : undefined;
		let holder = shown(scope);
		if (!holder) { holder = blank(scope, text, source); put(holder); }
		/** What the answer is put on or after. */
		let mine = holder;
		Object.assign(mine, { phase: "thinking", asked: text, source, since: new Date(at).toISOString() });
		delete mine.problem;
		delete mine.nearby;
		acted.set(mine.id, at);
		touch(mine);

		return begin(scope, source, text, async (run, signal, planned, read) => {
			const another = !!request.fresh || commandIn(text) === "another";
			// "Show me this" next to a marked passage is about the passage.
			const subjectText = another && !request.fresh ? "" : keyOf(text) && !pointsElsewhere(text) ? text : about.length <= 160 ? about : "";
			engine.warm(); // the second worker too, while the model thinks
			const open = offeredInDoubt(), boxes = (await catalog()).filter(({ id }) => !open.has(id) || before?.steps.some((step) => step.box === id));
			signal.throwIfAborted();
			const manifestOf = (id: string) => boxes.find((m) => m.id === id);
			const known = !another && subjectText && !(about && subjectText === text) ? memory.recall(subjectText, before) ?? ready(text) : undefined;
			const usable = known?.plan.steps.every((step) => manifestOf(step.box));
			let draft: Draft | undefined;
			if (!known || !usable) {
				const like = `${text} ${about.slice(0, 400)}`, likely = memory.rank(like, boxes);
				if (likely.length) { mine.nearby = likely.slice(0, 2).map(({ id, title }) => ({ box: id, title })); touch(mine); }
				const packs = s.peers.context?.active() ?? [];
				draft = await makePlan(s, {
					text, about: about.length > 3000 ? `${about.slice(0, 2400)} … ${about.slice(-550)}` : about, board: before, another, boxes, signal, lang: s.lang(), byTutor: source === "teacher",
					full: memory.inFull(boxes), evidence: memory.near(like), likely: likely.slice(0, 5).map((m) => m.id), facts: (steps) => factsOf(steps, manifestOf, signal), tries: (box, all) => engine.facts(box, all, signal), sheets: (steps) => sheetsOf(scope, steps, signal), alike: (one, other) => sameDrawing(scope, one, other, signal),
					context: packs.length ? { goal: packs.map((p) => p.digest.goal).filter(Boolean).join("; ").slice(0, 400), anchors: (s.peers.context?.anchors() ?? []).slice(0, 16) } : undefined,
				});
			}
			signal.throwIfAborted();

			/** Puts the plan on the board as something that can be taken back. */
			const apply = (d: Draft | undefined): Board => {
				const plan: Omit<Plan, "missing"> = d?.plan ?? { ...known!.plan, concept: known!.label };
				let board = mine;
				if (d?.mode === "change" && before) {
					// Only what the answer changes is written over the steps as they are by now.
					const live = base === mine ? mine.steps : before.steps;
					const steps = live.map((step, i): Step => {
						const next = plan.steps[i]!, was = before.steps[i]!.params;
						const names = d.named?.[i] ?? Object.keys(next.params).filter((name) => JSON.stringify(next.params[name]) !== JSON.stringify(was[name]));
						const { facts: _facts, compare: _compare, comparedBy: _by, own: _own, look: _look, ...rest } = step as Step;
						return { ...rest, params: { ...step.params, ...Object.fromEntries(names.map((name) => [name, next.params[name]!])) }, caption: next.caption || step.caption, ...(next.look ? { look: next.look } : {}), ...(next.controls?.length ? { controls: next.controls } : {}), ...(next.compare ? { compare: next.compare, comparedBy: "plan" as const } : {}), ...(next.short ? { short: next.short } : {}) };
					});
					if (base !== mine) board = place(steps.map(({ drawn: _drawn, ...step }) => ({ ...step, id: randomUUID().slice(0, 8), still: 0, films: { wide: { state: "none" }, compact: { state: "none" } } })));
					else { const version = beginVersion(board, pastOf(board), "words", text, source, about); board.steps = steps; run.undo = undoVersion(board, version.n); }
					if (steps.some((step, i) => !sameParams(step.params, plan.steps[i]!.params))) board.moved = true;
				} else board = place(plan.steps.map((step) => stepOf(step, manifestOf(step.box)!)));
				Object.assign(board, { phase: "drawing", asked: text, source, planBy: d ? "model" : "graph", title: plan.title, say: plan.say, concept: plan.concept, fit: plan.fit, timing: { plan: Date.now() - at } });
				delete board.author;
				delete board.problem;
				started.set(board.id, at);
				acted.set(board.id, at);
				touch(board);
				save();
				return board;
			};
			/** A new board, or the empty one that has been waiting. */
			const place = (steps: Step[]): Board => {
				const old = mine.steps.length ? mine : undefined;
				if (old) calm(old);
				const board = old ? blank(scope, text, source) : mine;
				delete board.since;
				delete board.nearby;
				put(board);
				follow(board, old);
				beginVersion(board, pastOf(board), "words", text, source, about);
				board.steps = steps;
				run.undo = undoBoard(board, old);
				return board;
			};
			const settle = () => { run.undo = undefined; };
			let board!: Board, version = 0, reading: Promise<Draft | undefined> | undefined;
			const show = async () => {
				board = apply(draft);
				version = pastOf(board).now;
				run.recording = draft?.mode === "change" ? undefined : board;
				planned(board);
				reading = draft?.check();
				reading?.catch(() => {}); // awaited below, when the picture is up
				await draw(board, signal, settle, !reading);
			};
			try { await show(); } catch (error) {
				signal.throwIfAborted();
				// The plan was well formed but the engine cannot draw it, for example a formula it does
				// not understand. The planner sees the reason once, if it was not corrected before.
				if (!(error instanceof EngineRefusal) || !draft || draft.corrected) throw error;
				const boxesOf = board.steps.map((step) => step.box).join(", ");
				// Moved by the learner meanwhile, it is theirs and stays: what comes now stands behind it, not in its place.
				if (!run.undo?.()) mine = board;
				run.undo = undefined;
				Object.assign(mine, { phase: "thinking", asked: text, source, since: new Date(at).toISOString() });
				touch(mine);
				draft = await draft.again([`The engine could not draw ${boxesOf}: ${error.message}`]);
				signal.throwIfAborted();
				await show();
			}
			signal.throwIfAborted();
			// "Take it apart and show me" got words in frames: a drawing is begun now, and the page says so, not only when the words are read.
			const begun = !!draft?.plan.missing && wordsOnly(draft.plan.steps) && !!asksInside(text) && isShown(board);
			if (begun) { newBoxes.missing(board, draft!.plan.missing!, draft!.lang); void run.done.then(() => swap(board)); }
			const better = await reading;
			signal.throwIfAborted();
			if (better) { await amend(board, version, better, manifestOf, signal); draft = { ...better, mode: draft!.mode }; }
			if (reading) { board.phase = "ready"; touch(board); save(); }
			read();
			if (draft?.mode !== "change") {
				const wordings = [...(draft?.also ?? []), ...(subjectText && !(about && subjectText === text) ? [subjectText] : [])];
				// The picture is up: that it could not be remembered is no reason to call it failed.
				await memory.record({ plan: { title: board.title, say: board.say, concept: board.concept, fit: board.fit, steps: board.steps.map(planStep) }, wordings, followUp: !!before, ...(before ? { beside: before.concept || before.title } : {}), other: !!before && board.steps.map((step) => step.box).join() !== before.steps.map((step) => step.box).join() }).catch((error) => s.log.warn("the picture could not be remembered", error));
				run.recording = undefined;
				if (board.verdict) await memory.judge({ ...judged(board), to: board.verdict }).catch((error) => s.log.warn("the verdict could not be remembered", error));
			}
			if (draft?.plan.missing && !begun) newBoxes.missing(board, draft.plan.missing, draft.lang);
		});
	}
	/** The words read against the numbers came back corrected: the same version gets them, so that Undo still leads to what
	 * was there before the ask. What the learner moved meanwhile stays where they put it. */
	async function amend(board: Board, version: number, better: Draft, manifestOf: (box: string) => Manifest | undefined, signal: AbortSignal) {
		const { plan, changed } = better, past = pastOf(board), before = { steps: board.steps as Step[], title: board.title, say: board.say };
		const moved = past.now !== version, words = { title: plan.title, say: plan.say, concept: plan.concept, fit: plan.fit };
		const corrected = (step: Step, i: number, all: boolean): Step => {
			const next = plan.steps[i]!, { compare: _compare, comparedBy: _by, own: _own, controls: _controls, look: _look, ...rest } = step;
			const sides = !all ? { compare: step.compare, comparedBy: step.comparedBy, own: step.own } : step.comparedBy === "learner" ? { compare: step.compare, comparedBy: step.comparedBy, own: next.compare } : next.compare ? { compare: next.compare, comparedBy: "plan" } : {};
			const made = { ...rest, ...Object.fromEntries(Object.entries(sides).filter(([, value]) => value)), caption: next.caption, ...(next.look ? { look: next.look } : {}), ...(next.controls?.length ? { controls: next.controls } : {}), ...(next.short ? { short: next.short } : {}),
				params: all ? { ...step.params, ...Object.fromEntries(changed![i]!.map((name) => [name, next.params[name]!])) } : step.params } as Step;
			if (contentKey(made) !== contentKey(step)) delete made.facts;
			return made;
		};
		/** Whether another picture is to be drawn. */
		let redraw = true;
		if (changed?.length === board.steps.length) {
			board.steps = before.steps.map((step, i) => corrected(step, i, !moved));
			redraw = board.steps.some((step, i) => contentKey(step) !== contentKey(before.steps[i]!));
			const first = past.list.find((v) => v.n === version);
			if (moved && first) Object.assign(first, words, { steps: first.steps.map((step, i) => corrected(step, i, true)) });
		} else {
			// Another picture altogether. If the learner has begun to play with this one, theirs is one step back.
			if (moved) beginVersion(board, past, "words", versionNow(past)?.asked ?? board.asked, board.source);
			board.steps = plan.steps.map((step) => stepOf(step, manifestOf(step.box)!));
		}
		Object.assign(board, words);
		touch(board);
		save();
		if (!redraw) return;
		try { await draw(board, signal, () => {}, false); } catch (error) {
			signal.throwIfAborted();
			if (!(error instanceof EngineRefusal)) throw error;
			// The better picture cannot be drawn. The one before is true as a picture, and so are its words, but for those that were denied.
			const first = better.first;
			board.steps = before.steps.map(({ look, ...step }, i) => { const now = first ? first.steps[i]?.look : look; return { ...step, caption: first?.steps[i]?.caption ?? step.caption, ...(now ? { look: now } : {}) }; });
			Object.assign(board, { title: first?.title ?? before.title, say: first?.say ?? before.say, fit: "stretch" });
			await draw(board, signal, () => {}, false);
		}
	}
	/** Boxes that are only offered, because something in them is in doubt: no other board is planned with one until the learner has taken it. */
	const offeredInDoubt = (): ReadonlySet<string> => new Set([...boards.values()].flatMap(({ author }) => (author?.box?.origin === "user" && !author.shown && (author.doubt !== undefined || author.differs !== undefined) ? [author.box.id] : [])));
	const judged = (board: Board) => ({ concept: board.concept, steps: board.steps.map(planStep), title: board.title, say: board.say, fit: board.fit });
	/** Our own picture for one of our own examples, unless the learner did not want it. */
	const ready = (text: string) => { const plan = readyPlan(text); return plan && memory.near(text, 50).some((past) => past.concept === plan.label && past.rejected > past.kept) ? undefined : plan; };
	const stepFor = (job: AuthorJob, box: Manifest) => stepOf({ box: box.id, params: job.params ?? {}, caption: job.caption ?? "", ...(job.point ? { look: job.point } : {}), ...(job.compare ? { compare: job.compare } : {}) }, box);
	/** The new box comes on the board as a version of its own, so one Undo leads back. It stands where the pictures stood that it was made for; the others stay. */
	function take(board: Board, box: Manifest, step: Step, author?: AuthorJob) {
		const version = beginVersion(board, pastOf(board), "box", board.asked, board.source);
		// The answer to the question stays. What sent the eye to an old picture goes with it, and the new one brings a sentence of its own (`look`).
		const job = board.author?.box?.id === step.box ? board.author : undefined, mine = job?.asked === board.asked && (job.over === undefined || job.over === board.say), goes = goesFrom(board.steps, mine ? job?.instead : undefined);
		const first = goes[0] ?? 0, steps = board.steps.flatMap((old, i) => [...(i === first ? [step] : []), ...(goes.includes(i) ? [] : [old])]);
		Object.assign(board, { steps, say: (mine && job?.say) || wordsStay(board.say) || box.says[board.author?.lang ?? s.lang()], fit: "exact", timing: {} });
		if (author) board.author = author; else delete board.author;
		delete board.problem;
		started.set(board.id, Date.now());
		acted.set(board.id, Date.now());
		redraw(board, undoVersion(board, version.n));
		// Only now, because it is what they look at: this idea is shown with its own box from here on, unless they kept another picture.
		if (board.concept) void memory.record({ plan: { concept: board.concept, title: board.title, say: board.say, fit: "exact", steps: (board.steps as Step[]).map(planStep) }, wordings: [] }).catch(() => {});
	}
	/** A picture that only comes close and that the learner has only looked at makes room by itself for the one made for their question, once somebody has looked at that
	 * one too, moment by moment, and nothing in it is in doubt; words in frames do no less. With a slider moved, a verdict given, a comparison
	 * open, something being asked or another board on the screen it is their place, and the new box is only offered. */
	const untouched = (board: Board) => isShown(board) && !!board.author?.seen && board.author.differs === undefined && board.author.doubt === undefined && board.phase === "ready" && !runs.has(board.scope) && !board.verdict && !board.moved && (wordsOnly(board.steps) || board.fit !== "exact") && board.steps.every((step) => step.comparedBy !== "learner");
	async function swap(board: Board) {
		const job = board.author, version = pastOf(board).now, mine = () => untouched(board) && board.author === job && pastOf(board).now === version && !s.signal.aborted;
		if (job?.state !== "ready" || !job.box || !mine()) return;
		const step = stepFor(job, job.box);
		// Drawn first, so that the place is never empty. What cannot be drawn is still offered, and says why when it is taken.
		try { await picture(board.id, step, views(board.scope)[0]!, s.signal); } catch { return; }
		if (mine()) take(board, job.box, step, { missing: job.missing, state: "ready", attempt: job.attempt, shown: true });
	}
	/** Pictures for a board that needs no plan. */
	function redraw(board: Board, undo?: Run["undo"]) {
		board.phase = "drawing";
		touch(board);
		save();
		begin(board.scope, board.source, board.asked, async (mine, signal, planned) => { mine.undo = undo; planned(board); await draw(board, signal, () => { mine.undo = undefined; }); });
	}
	/** Another version, or another board, comes on the screen. What it shows is usually on disk. */
	function present(board: Board): Board {
		started.set(board.id, Date.now());
		acted.set(board.id, Date.now());
		delete board.problem;
		const view = views(board.scope)[0]!;
		const whole = (board.steps as Step[]).every((step) => step.drawn === faceOf(step) && media.has(media.still(board.id, contentKey(step), view, theme)));
		if (whole || !setup.ready()) { board.phase = "ready"; if (setup.ready()) film(board, board.steps); touch(board); save(); } else redraw(board);
		return board;
	}
	/** The step's comparison with the version before, or none. */
	function comparison(board: Board, step: Step): Step {
		const { compare: _compare, comparedBy: _by, own, ...rest } = step;
		const compare = compareWith(parentOf(pastOf(board)), step, s.lang());
		const kept = own ? { compare: own, comparedBy: "plan" as const } : {};
		return compare ? { ...rest, compare, comparedBy: "learner", ...(own ? { own } : {}) } : { ...rest, ...kept };
	}
	const replace = (board: Board, step: Step) => { board.steps = board.steps.map((item) => (item.id === step.id ? step : item)); return step; };

	// What was under way when the app stopped did not finish; `heal` goes on with it when somebody looks.
	for (const board of [...boards.values()]) {
		try {
			for (const step of [...board.steps, ...pastOf(board).list.flatMap((v) => v.steps)] as Step[]) {
				if (step.drawn === undefined && step.still) { media.adopt(board.id, step.id, contentKey(step)); step.drawn = contentKey(step); }
				if (!(["wide", "compact"] as const).some((view) => (["dark", "light"] as const).some((colours) => media.has(media.still(board.id, contentKey(step), view, colours))))) delete step.drawn;
				if (!step.drawn) step.still = 0;
				films.know(board.id, step);
				for (const view of ["wide", "compact"] as const) if (step.films[view].state !== "failed" && !(step.films[view].state === "ready" && films.fileOf(board.id, step, view))) step.films[view] = { state: "none" };
			}
			if (board.author && !["ready", "failed", "cancelled"].includes(board.author.state)) board.author = { ...board.author, state: "cancelled" };
			if (board.phase === "thinking" || board.phase === "drawing") calm(board);
			if (!board.steps.length) { board.phase = "failed"; board.problem ??= unfinished(); }
		} catch (error) {
			s.log.warn("a saved board could not be read and is left out", error);
			boards.delete(board.id);
			pasts.delete(board.id);
			if (isShown(board)) current.delete(board.scope);
		}
	}
	void media.sweep(new Map([...boards.values()].map((board) => [board.id, usedBy(board)])));

	// ---------------------------------------------------------------- the rest
	const fold = (text: string) => text.toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/\p{M}/gu, "");
	const api = {
		ask,
		/** Somebody looks at this scope. */
		look(scope: BoardScope, view?: View, colours?: Theme): Board | undefined {
			see(scope, view);
			wear(colours);
			const board = shown(scope);
			if (board) heal(board);
			return board && mark(board);
		},
		get: (scope: BoardScope) => { const board = shown(scope); return board && mark(board); },
		need,
		running: (scope: BoardScope) => runs.get(scope),
		/** The engine is ready (again): go on with the boards somebody has looked at. */
		resume() { for (const scope of seen.keys()) { const board = shown(scope); if (board) heal(board); } },
		/** Where the tutor draws, and which picture it means by "the same, but": the one touched last. */
		tutorPlace(chatId: string): { scope: BoardScope; from?: Board } {
			const own = shown(chatId), theirs = shown(tutorScope(chatId));
			if (!own?.steps.length || versionNow(pastOf(own))?.source === "teacher") return { scope: chatId };
			const time = (board: Board) => acted.get(board.id) ?? Date.parse(board.updatedAt);
			return { scope: tutorScope(chatId), ...(!theirs?.steps.length || time(own) > time(theirs) ? { from: own } : {}) };
		},
		facts,
		cancel(scope: BoardScope): Board | undefined {
			const running = runs.has(scope);
			halt(scope);
			const board = shown(scope);
			if (!board) return undefined;
			if (!board.steps.length) {
				remove(board);
				s.emit("board.changed", { scope, boardId: board.id, revision: revision = Math.max(revision + 1, Date.now()), phase: "ready" });
				save();
				return undefined;
			}
			if (board.problem || running) { delete board.problem; calm(board); touch(board); save(); }
			heal(board);
			return mark(board);
		},
		async show(scope: BoardScope, wanted: { box: string; params?: Params; caption?: string }[], title: string, source: AskSource, view?: View): Promise<Board> {
			if (!setup.ready()) setup.launch();
			const boxes = await catalog().catch((error) => { throw asProblem(error); });
			const steps = wanted.map(({ box, params, caption }) => {
				const manifest = boxes.find((m) => m.id === box);
				if (!manifest) throw s.problem("not-found", { en: "There is no box called {box}.", pl: "Nie ma wizualizacji {box}." }, { values: { box } });
				return stepOf({ box, params: params ?? exampleOf(manifest, s.lang()), caption: caption || manifest.says[s.lang()] }, manifest);
			});
			see(scope, view);
			halt(scope);
			const holder = shown(scope), asked = title || steps[0]!.manifest.title[s.lang()];
			const board = blank(scope, asked, source);
			put(board);
			follow(board, holder);
			beginVersion(board, pastOf(board), "words", asked, source);
			Object.assign(board, { planBy: "learner", title: title || steps.map((step) => step.manifest.title[s.lang()]).join(" + "), say: steps.length === 1 ? steps[0]!.manifest.says[s.lang()] : "", steps });
			started.set(board.id, Date.now());
			acted.set(board.id, Date.now());
			const old = holder?.steps.length ? holder : undefined;
			if (holder && !old) remove(holder);
			redraw(board, undoBoard(board, old));
			void memory.touch(steps.map((step) => step.box)).catch(() => {});
			return mark(board);
		},
		async readStill(boardId: string, stepId: string, view?: View) {
			const board = need(boardId), step = needStep(board, stepId);
			see(board.scope, view);
			const none = () => s.problem("not-found", { en: "There is no picture yet.", pl: "Obrazu jeszcze nie ma." });
			const wish = view ?? views(board.scope)[0]!, content = contentKey(step);
			let file: string | undefined = media.still(boardId, content, wish, theme);
			if (!media.has(file)) {
				if (setup.ready()) { file = await picture(boardId, step, wish, s.signal).catch((error) => { throw asProblem(error); }); await still(board, stepId, wish, s.signal).catch(() => false); }
				// Without an engine another view or palette is better than nothing.
				else file = ([wish, wish === "wide" ? "compact" : "wide"] as const).flatMap((view) => [media.still(boardId, content, view, theme), media.still(boardId, content, view, theme === "light" ? "dark" : "light")]).find(media.has);
			}
			const bytes = file ? await media.read(file) : undefined;
			if (!bytes) throw none();
			return { still: board.steps.find((item) => item.id === stepId)?.still ?? step.still, jpeg: bytes.toString("base64") };
		},
		async readFilm(boardId: string, stepId: string, view?: View) {
			const board = need(boardId), step = needStep(board, stepId);
			const wish = view ?? views(board.scope)[0]!, film = step.films[wish], file = films.fileOf(boardId, step, wish);
			const bytes = file ? await media.read(file) : undefined;
			return bytes ? { mp4: bytes.toString("base64"), seconds: film.seconds ?? 0, params: film.params! } : null;
		},
		async frame(boardId: string, stepId: string, params: Params, width: number, view?: View): Promise<FrameResult | { overtaken: true }> {
			const board = need(boardId), step = needStep(board, stepId), seen = view ?? views(board.scope)[0]!;
			if (!setup.ready()) setup.launch();
			return engine.drag(step.box, paramsFor({ params: complete(step.manifest, params, step.params), short: step.short }, seen), width, { view: seen, compare: step.compare, theme })
				.then((result) => ("overtaken" in result ? { overtaken: true as const } : { jpeg: result.jpeg, params: result.params, ms: result.ms }), (error) => { throw asProblem(error); });
		},
		set(boardId: string, stepId: string, params: Params, view?: View): Board {
			const board = need(boardId), step = needStep(board, stepId), past = pastOf(board);
			if (!setup.ready()) setup.launch();
			see(board.scope, view);
			const next = complete(step.manifest, params, step.params);
			if (sameParams(next, step.params) && step.still) return mark(board);
			const version = versionNow(past);
			if (version?.by === "slider" && !version.verdict && !childOf(past) && Date.now() - version.at < SLIDER_MS) version.at = Date.now();
			else beginVersion(board, past, "slider", version?.asked ?? board.asked, version?.source ?? board.source);
			const { facts: _facts, ...rest } = step;
			let moved: Step = replace(board, { ...rest, params: next });
			if (step.comparedBy === "learner") moved = replace(board, comparison(board, moved));
			board.moved = true;
			acted.set(board.id, Date.now());
			film(board, [moved]);
			void facts(board);
			// The newest value of the slider wins; an older still that arrives late is dropped by `still`.
			void still(board, stepId, views(board.scope)[0]!, s.signal).then((fresh) => {
				if (!fresh) return;
				if (board.phase !== "thinking") delete board.problem;
				if (board.phase === "failed") { board.phase = "ready"; calm(board); }
				touch(board);
				save();
			}, (error) => {
				if (s.signal.aborted || board.steps.find((item) => item.id === stepId)?.params !== next) return;
				board.problem = asProblem(error).problem;
				touch(board);
			});
			touch(board);
			save();
			return mark(board);
		},
		back(boardId: string, view?: View): Board {
			const board = need(boardId), past = pastOf(board), before = parentOf(past), other = past.replaced ? boards.get(past.replaced) : undefined;
			see(board.scope, view);
			const now = shown(board.scope);
			if (now && now !== board) return mark(now); // a page that is behind
			// While the model still thinks nothing has changed yet: there is only the request to stop. A second press goes back.
			if (board.phase === "thinking" && board.steps.length && runs.has(board.scope)) { halt(board.scope); return mark(present(board)); }
			// Asked before anything is stopped: a refused step back must not end what is going on.
			if (!before && !other) throw s.problem("not-found", { en: "There is nothing before this picture.", pl: "Przed tym obrazem nic nie było." });
			// Taking back what is still being drawn is the whole step.
			if (halt(board.scope)) return mark(present(shown(board.scope)!));
			if (before) { capture(board, past); load(board, past, before.n); return mark(present(board)); }
			put(other!);
			return mark(present(other!));
		},
		forward(boardId: string, view?: View): Board {
			const board = need(boardId), past = pastOf(board);
			see(board.scope, view);
			const now = shown(board.scope);
			if (now && now !== board) return mark(now);
			const after = childOf(past), other = after ? undefined : next(board);
			if (!after && !other) throw s.problem("not-found", { en: "There is nothing after this picture.", pl: "Po tym obrazie nic nie ma." });
			halt(board.scope); // what was being drawn is the newest, so it is not what comes after
			if (after) { capture(board, past); load(board, past, after.n); return mark(present(board)); }
			put(other!);
			return mark(present(other!));
		},
		compare(boardId: string, stepId: string, on: boolean, view?: View): Board {
			const board = need(boardId), step = needStep(board, stepId);
			if (!setup.ready()) setup.launch();
			see(board.scope, view);
			if (on) {
				const changed = comparison(board, { ...step, ...(step.comparedBy === "plan" ? { own: step.compare } : {}) } as Step);
				if (changed.comparedBy !== "learner") throw s.problem("not-found", { en: "There is no other setting before this one to compare with.", pl: "Przed tym ustawieniem nie było innego, z którym można porównać." });
				replace(board, changed);
			} else {
				const { compare: _compare, comparedBy, own, ...rest } = step;
				replace(board, { ...rest, ...(comparedBy === "learner" && own ? { compare: own, comparedBy: "plan" as const } : {}) });
			}
			acted.set(board.id, Date.now());
			film(board, [needStep(board, stepId)]);
			void still(board, stepId, views(board.scope)[0]!, s.signal).then((fresh) => { if (fresh) { touch(board); save(); } }, (error) => { if (s.signal.aborted) return; board.problem = asProblem(error).problem; touch(board); });
			touch(board);
			save();
			return mark(board);
		},
		render(boardId: string, stepId: string, quality: Quality, view?: View): Board {
			const board = need(boardId), step = needStep(board, stepId);
			if (!setup.ready()) setup.launch();
			see(board.scope, view);
			acted.set(board.id, Date.now());
			films.want(board, step, view ?? views(board.scope)[0]!, quality, true);
			touch(board);
			return mark(board);
		},
		async judge(boardId: string, verdict: "kept" | "rejected" | null): Promise<Board> {
			const board = need(boardId), from = board.verdict;
			if (from === (verdict ?? undefined)) return mark(board);
			if (verdict) board.verdict = verdict; else delete board.verdict;
			touch(board);
			save();
			if (runs.get(board.scope)?.recording !== board) await memory.judge({ ...judged(board), from, to: verdict });
			return mark(board);
		},
		authorAction(boardId: string, action: "accept" | "cancel" | "start"): Board {
			const board = need(boardId);
			if (action === "cancel") { newBoxes.cancel(board); touch(board); save(); return mark(board); }
			if (!setup.ready()) setup.launch();
			if (action === "start") { newBoxes.start(board); return mark(board); }
			const job = board.author;
			if (job?.state !== "ready" || !job.box) throw s.problem("not-found", { en: "There is no new box to use yet.", pl: "Nowa wizualizacja nie jest jeszcze gotowa." });
			halt(board.scope);
			take(board, job.box, stepFor(job, job.box));
			return mark(board);
		},
		authored: newBoxes.authored,
		history({ scope, limit, offset, query }: { scope?: BoardScope | undefined; limit: number; offset: number; query: string }): { boards: BoardSummary[]; total: number } {
			const words = fold(query).split(/\s+/).filter(Boolean);
			const found = [...boards.values()].filter((b) => {
				if (!b.steps.length || (scope && b.scope !== scope && b.scope !== tutorScope(scope))) return false;
				const text = words.length ? fold([b, ...pastOf(b).list].flatMap((v) => [v.title, v.asked, v.concept]).join(" \n ")) : "";
				return words.every((word) => text.includes(word));
			}).map((board) => ({ board, kept: isKept(board) })).sort((a, b) => Number(b.kept) - Number(a.kept) || b.board.updatedAt.localeCompare(a.board.updatedAt));
			return {
				total: found.length,
				boards: found.slice(offset, offset + limit).map(({ board: b, kept }) => {
					const verdict = b.verdict ?? (kept ? "kept" as const : undefined), first = b.steps.find((step) => step.still);
					return { id: b.id, scope: b.scope, title: b.title, concept: b.concept, asked: versionNow(pastOf(b))?.asked ?? b.asked, boxes: b.steps.map((step) => step.box), ...(verdict ? { verdict } : {}), updatedAt: b.updatedAt, ...(first ? { stepId: first.id, still: first.still } : {}) };
				}),
			};
		},
		async open(boardId: string, scope: BoardScope, view?: View): Promise<Board> {
			const old = need(boardId);
			see(scope, view);
			let board = old;
			// It is on its way to this very place: stopping it would take it away.
			if (isShown(old) && old.scope === scope && old.phase === "drawing") return mark(old);
			if (old.scope !== scope) {
				const { author, problem: _problem, ...rest } = old, past = pastOf(old);
				board = { ...rest, id: randomUUID(), scope, steps: old.steps.map((step) => ({ ...step })), timing: {}, createdAt: new Date().toISOString(), ...(author?.state === "ready" ? { author } : {}) };
				const copy: Past = { now: past.now, next: past.next, list: past.list.map((v) => ({ ...v, steps: v.steps.map((step) => ({ ...step })) })) };
				await media.copy(old.id, board.id);
				boards.set(board.id, board);
				pasts.set(board.id, copy);
				for (const step of [...board.steps, ...copy.list.flatMap((v) => v.steps)]) films.know(board.id, step);
				calm(board);
			}
			halt(scope);
			const holder = shown(scope);
			put(board);
			follow(board, holder);
			if (holder && holder !== board && !holder.steps.length) remove(holder);
			return mark(present(board));
		},
		delete(boardId: string) {
			const board = need(boardId);
			if (isShown(board)) halt(board.scope);
			remove(board);
			s.emit("board.changed", { scope: board.scope, boardId: board.id, revision: revision = Math.max(revision + 1, Date.now()), phase: "ready" });
			save();
		},
		async thumb(box: string): Promise<string> {
			const boxes = await catalog().catch((error) => { throw asProblem(error); });
			const manifest = boxes.find((m) => m.id === box);
			if (!manifest) throw s.problem("not-found", { en: "There is no box called {box}.", pl: "Nie ma wizualizacji {box}." }, { values: { box } });
			const version = createHash("sha256").update(JSON.stringify([s.ctx.manifest.version, manifest, exampleOf(manifest, s.lang()), ...(theme === "light" ? [theme] : [])])).digest("hex").slice(0, 10);
			const file = media.thumb(box, version);
			const ready = await media.read(file);
			if (ready) return ready.toString("base64");
			const { jpeg } = await engine.frame(box, exampleOf(manifest, s.lang()), 320, { theme }).catch((error) => { throw asProblem(error); });
			await media.write(file, Buffer.from(jpeg, "base64"));
			return jpeg;
		},
		async dispose() {
			newBoxes.dispose();
			for (const run of runs.values()) run.stop.abort();
			await Promise.allSettled([...runs.values()].map((run) => run.done));
		},
		/** Save after a change made elsewhere, for tests. */
		settled: async () => { while (writing) await writing; },
	};
	return api;
}
