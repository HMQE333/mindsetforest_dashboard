import { wordsOnly } from "../../shared/picture.ts";
import type { AuthorJob, Board, Lang } from "../../shared/types.ts";
import { isObject } from "../input.ts";
import type { Services } from "../services/index.ts";
import { MAX_ATTEMPTS, writeBox } from "./author.ts";
import type { Engine } from "./engine.ts";
import type { Memory } from "./graph.ts";
import type { Standing } from "./swap.ts";
import { complete } from "./params.ts";
import { keyOf, languageOf } from "./words.ts";

/** Which new boxes are written, and when. Each costs calls of the strong model, so: one at a time, a short
 * line, the same idea only once, and by itself only a few a day. */

export const MAX_WAITING = 3, MAX_A_DAY = 5;
/** An approximate picture has to stay on the screen this long before a better box is written by itself. Changed by tests. */
export const patience = { ms: 20_000 };

interface Job { key: string; boards: Set<Board>; state: AuthorJob; byLearner: boolean; stop: AbortController; asked: string; concept: string; nearest: string; /** The board that asked first, as it was last seen with this job. */ standing: Standing }

const standingOf = (board: Board): Standing => ({ title: board.title, say: board.say, steps: board.steps.map(({ box, params, caption, compare, look }) => ({ box, params, caption, ...(compare ? { compare } : {}), ...(look ? { look } : {}) })) });

export type NewBoxes = Awaited<ReturnType<typeof openNewBoxes>>;
export async function openNewBoxes(s: Services, engine: Engine, boxFolder: string, memory: Memory, host: {
	shown(board: Board): boolean;
	/** Tell the page and save. */
	changed(board: Board): void;
	why(error: unknown): string;
	/** Its box is ready. */
	finished(board: Board): void;
}) {
	const today = () => new Date().toLocaleDateString("sv");
	const store = s.store<{ day: string; count: number }>({ file: "board/new-boxes.json", version: 1, empty: () => ({ day: "", count: 0 }), migrate: (d) => (isObject(d) && typeof d.day === "string" && Number.isFinite(d.count) ? { day: d.day, count: Number(d.count) } : { day: "", count: 0 }) });
	let spent = await store.read();
	const count = () => (spent.day === today() ? spent.count : 0);
	const jobs: Job[] = [];
	const waits = new Map<Board, NodeJS.Timeout>();
	let writing: Job | undefined;

	const tell = (job: Job, change: Partial<AuthorJob>) => { Object.assign(job.state, change); for (const board of job.boards) host.changed(board); };
	/** What the page shows with a "write it" button. */
	const offer = (board: Board, missing: string, lang: Lang | undefined) => { board.author = { missing, state: "cancelled", attempt: 0, ...(lang ? { lang } : {}) }; };
	/** The language of the board's own words: the tutor may ask in English in the middle of a Polish lesson. */
	const langOf = (board: Board): Lang => board.author?.lang ?? languageOf([board.title, board.say, ...board.steps.map((step) => step.caption)].join(" ")) ?? languageOf(board.asked) ?? s.lang();
	const forget = (board: Board) => { clearTimeout(waits.get(board)); waits.delete(board); };

	function add(board: Board, byLearner: boolean) {
		const missing = board.author?.missing;
		if (!missing) throw s.problem("bad-input", { en: "Nothing is missing on this board.", pl: "Na tej tablicy niczego nie brakuje." });
		forget(board);
		const key = keyOf(board.concept) || board.id, known = (writing?.key === key ? writing : undefined) ?? jobs.find((job) => job.key === key);
		if (known) {
			known.boards.add(board);
			known.byLearner ||= byLearner;
			board.author = known.state;
			host.changed(board);
			return;
		}
		if (jobs.length >= MAX_WAITING) {
			// What the learner asks for goes before what we would do by ourselves.
			const other = byLearner ? jobs.findLast((job) => !job.byLearner) : undefined;
			if (!other) {
				if (byLearner) throw s.problem("internal", { en: "Three new visualizations are waiting already.", pl: "Trzy nowe wizualizacje już czekają w kolejce." }, { fix: { en: "Try again when one is ready.", pl: "Spróbuj ponownie, gdy któraś będzie gotowa." } });
				return;
			}
			drop(other);
		}
		const job: Job = { key, boards: new Set([board]), state: { missing, state: "waiting", attempt: 1, lang: langOf(board) }, byLearner, stop: new AbortController(), asked: board.asked, concept: board.concept, nearest: board.steps[0]?.box ?? "", standing: standingOf(board) };
		board.author = job.state;
		jobs.push(job);
		host.changed(board);
		void work();
	}
	function drop(job: Job) {
		const at = jobs.indexOf(job);
		if (at !== -1) jobs.splice(at, 1);
		job.stop.abort();
		tell(job, { state: "cancelled" });
	}
	async function work() {
		if (writing) return;
		for (let job = next(); job && !s.signal.aborted; job = next()) {
			writing = job;
			const signal = AbortSignal.any([job.stop.signal, s.signal]);
			try {
				if (!job.byLearner) { const day = today(); spent = await store.update((d) => (d.day === day ? { day, count: d.count + 1 } : { day, count: 1 })); }
				tell(job, { state: "writing", attempt: 1 });
				const box = await writeBox(s, engine, boxFolder, { missing: job.state.missing, asked: job.asked, concept: job.concept, nearest: job.nearest, lang: job.state.lang!, now: () => { const live = [...job.boards].find((board) => board.author === job.state && board.phase === "ready"); return live ? (job.standing = standingOf(live)) : job.standing; } }, signal, (change) => tell(job, change));
				delete job.state.error;
				tell(job, { state: "ready", box, params: job.state.params ?? complete(box, box.example) });
				for (const board of job.boards) host.finished(board);
				if (box.origin === "user") s.emit("board.library", { reason: "box-added" });
			} catch (error) {
				if (s.signal.aborted) return;
				if (signal.aborted) tell(job, { state: "cancelled" });
				else {
					tell(job, { state: "failed", error: host.why(error) });
					if (job.state.attempt >= MAX_ATTEMPTS && job.concept) await memory.authorFailed(job.concept).catch(() => {});
				}
			} finally { writing = undefined; }
		}
	}
	function next(): Job | undefined {
		const at = jobs.findIndex((job) => job.byLearner);
		return jobs.splice(Math.max(0, at), 1)[0];
	}
	return {
		/** The planner says that no box shows this well. */
		missing(board: Board, missing: string, lang?: Lang) {
			offer(board, missing, lang);
			if (!s.settings.get().board.growLibrary || !memory.mayAuthor(board.concept) || count() >= MAX_A_DAY) return host.changed(board);
			// Words in frames are no picture to look at for a while.
			if (board.fit === "none" || wordsOnly(board.steps)) add(board, false);
			else {
				host.changed(board);
				const version = board.version;
				waits.set(board, setTimeout(() => { waits.delete(board); if (host.shown(board) && board.version === version && board.author?.state === "cancelled" && count() < MAX_A_DAY && !s.signal.aborted) add(board, false); }, patience.ms));
			}
		},
		start: (board: Board) => add(board, true),
		/** The learner does not want it for this board. */
		cancel(board: Board) {
			forget(board);
			const job = writing?.boards.has(board) ? writing : jobs.find((item) => item.boards.has(board));
			if (job && job.boards.size > 1) { job.boards.delete(board); board.author = { ...job.state, state: "cancelled" }; }
			else if (job) drop(job);
			else if (board.author) board.author = { ...board.author, state: "cancelled" };
		},
		/** Another board took its place: it loses its place in the line, unless the learner asked for the box. One that
		 * is being written already is finished, because it is paid for. */
		left(board: Board) {
			forget(board);
			for (const job of [...jobs]) if (!job.byLearner && job.boards.has(board) && ![...job.boards].some((other) => other !== board && host.shown(other))) drop(job);
		},
		authored: () => ({ today: count(), limit: MAX_A_DAY }),
		dispose() { for (const timer of waits.values()) clearTimeout(timer); waits.clear(); for (const job of [...jobs, ...(writing ? [writing] : [])]) job.stop.abort(); },
	};
}
