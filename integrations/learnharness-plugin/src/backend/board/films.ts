import fs from "node:fs";
import { MAX_VIDEO_BYTES, type Board, type BoardStep, type Compare, type Film, type Quality, type Theme, type View } from "../../shared/types.ts";
import type { Engine } from "./engine.ts";
import { paramsFor } from "../../shared/picture.ts";
import { contentKey, type Media } from "./media.ts";
import { EngineRefusal } from "./worker-process.ts";

/** The films that are wanted, made one at a time: those of the board somebody acted on last come first,
 * in step order. One that nobody will see any more is stopped at once, not finished. */

export interface FilmsHost {
	engine: Engine;
	media: Media;
	signal: AbortSignal;
	/** The board while it is on somebody's screen. */
	shown(boardId: string): Board | undefined;
	/** The views somebody looks at, the latest first. */
	views(board: Board): View[];
	/** The palette of the pages now. */
	theme(): Theme;
	/** When somebody last asked for or changed this board. */
	actedAt(boardId: string): number;
	/** A film changed its state; `done`: a new one can be played. */
	changed(board: Board, done: boolean): void;
	/** One sentence for the learner. */
	why(error: unknown): string;
}
interface Entry { boardId: string; stepId: string; view: View; theme: Theme; content: string; quality: Quality; /** Asked for by name, not only because somebody looks. */ explicit: boolean; /** It already made room once. */ yielded: boolean }

export type Films = ReturnType<typeof createFilms>;
export function createFilms(host: FilmsHost) {
	const { media, engine } = host;
	let queue: Entry[] = [];
	let running: { entry: Entry; stop: AbortController; yields: boolean } | undefined;
	let rolling = false;
	/** Seconds of the films on disk, by file. */
	const lengths = new Map<string, number>();

	/** Where this entry's film belongs now; undefined when nobody waits for it. */
	function target(entry: Entry): { board: Board; step: BoardStep } | undefined {
		const board = host.shown(entry.boardId), step = board?.steps.find((item) => item.id === entry.stepId);
		if (!board || !step || contentKey(step) !== entry.content || entry.theme !== host.theme()) return undefined;
		return entry.explicit || host.views(board).includes(entry.view) ? { board, step } : undefined;
	}
	const rank = (entry: Entry): number[] => {
		const board = host.shown(entry.boardId)!;
		return [-host.actedAt(entry.boardId), Math.max(0, host.views(board).indexOf(entry.view)), board.steps.findIndex((step) => step.id === entry.stepId)];
	};
	const earlier = (a: Entry, b: Entry) => { const x = rank(a), y = rank(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! - y[i]!; return 0; };
	const set = (step: BoardStep, view: View, film: Film) => { step.films = { ...step.films, [view]: film }; };
	const playable = (step: BoardStep, content: string, file: string): Film => ({ state: "ready", params: step.params, ...(step.compare ? { compare: step.compare } : {}), ...(step.short ? { short: step.short } : {}), seconds: lengths.get(file)! });

	/** The film that can be played now, perhaps of the values before. */
	function fileOf(boardId: string, step: BoardStep, view: View): string | undefined {
		const film = step.films[view];
		return film.params ? media.bestFilm(boardId, contentKey({ box: step.box, params: film.params, compare: film.compare, short: film.short }), view, host.theme()) : undefined;
	}
	/** Forget what is no longer wanted, and stop it if it is being made. */
	function prune() {
		queue = queue.filter((entry) => {
			if (target(entry)) return true;
			calm(entry);
			return false;
		});
		if (running && !target(running.entry)) running.stop.abort();
	}
	/** A step that waited for a film nobody makes any more does not wait. */
	function calm({ boardId, stepId, view, content }: Entry) {
		const step = host.shown(boardId)?.steps.find((item) => item.id === stepId);
		if (step && contentKey(step) === content && (step.films[view].state === "queued" || step.films[view].state === "rendering")) set(step, view, { ...step.films[view], state: "none" });
	}

	/** This step should have a film in this view. Finds one made before. */
	function want(board: Board, step: BoardStep, view: View, quality: Quality, explicit = false) {
		const content = contentKey(step), theme = host.theme();
		const file = quality === "good" && explicit ? [media.film(board.id, content, view, theme, "good")].find(media.has) : media.bestFilm(board.id, content, view, theme);
		if (file && lengths.has(file)) { set(step, view, playable(step, content, file)); return; }
		// An older card in the lesson, not a board on a screen: its still is enough until it is opened.
		if (!host.shown(board.id)) { const { state: _state, ...before } = step.films[view]; set(step, view, { ...before, state: "none" }); return; }
		const same = (entry: Entry) => entry.boardId === board.id && entry.stepId === step.id && entry.view === view;
		if (running && same(running.entry) && running.entry.content === content && running.entry.theme === theme && running.entry.quality === quality && !running.stop.signal.aborted) return;
		queue = queue.filter((entry) => !same(entry));
		queue.push({ boardId: board.id, stepId: step.id, view, theme, content, quality, explicit, yielded: false });
		const { error: _old, ...before } = step.films[view];
		// The film of the values before stays available, unless it is one for the other palette.
		set(step, view, fileOf(board.id, step, view) ? { ...before, state: "queued" } : { state: "queued" });
		// The one asked for now does not wait for a film on another board; that one is made again after it.
		if (running && running.entry.boardId !== board.id && !running.entry.yielded && host.actedAt(board.id) > host.actedAt(running.entry.boardId)) { running.yields = true; running.stop.abort(); }
		void roll();
	}
	async function roll() {
		if (rolling) return;
		rolling = true;
		await null; // let the caller finish: it queues several, and the best of them goes first
		while (!host.signal.aborted) {
			prune();
			const entry = queue.sort(earlier).shift();
			if (!entry) break;
			await make(entry);
		}
		rolling = false;
	}
	async function make(entry: Entry) {
		const { boardId, stepId, view, theme, content } = entry;
		const at = target(entry)!;
		const { box, compare } = at.step, params = paramsFor(at.step, view);
		const part = `${media.film(boardId, content, view, theme, entry.quality).slice(0, -4)}.part.mp4`;
		const stop = new AbortController(), signal = AbortSignal.any([stop.signal, host.signal]);
		const mine = running = { entry, stop, yields: false };
		set(at.step, view, { ...at.step.films[view], state: "rendering" }); // the previous film stays available
		host.changed(at.board, false);
		try {
			let { quality } = entry;
			let film = await engine.render(box, params, quality, part, { view, theme, compare, signal });
			if (fs.statSync(part).size > MAX_VIDEO_BYTES && quality === "good") { quality = "draft"; film = await engine.render(box, params, quality, part, { view, theme, compare, signal }); }
			if (fs.statSync(part).size > MAX_VIDEO_BYTES) throw new EngineRefusal("the film is too large");
			const file = media.film(boardId, content, view, theme, quality);
			fs.renameSync(part, file);
			lengths.set(file, film.seconds);
			const now = target(entry);
			if (now) { set(now.step, view, playable(now.step, content, file)); host.changed(now.board, true); }
		} catch (error) {
			// After a cancel the worker removes its own file, perhaps a moment later; the next start sweeps the rest.
			fs.rmSync(part, { force: true });
			if (host.signal.aborted) return;
			const now = target(entry);
			if (mine.yields && now) { queue.push({ ...entry, yielded: true }); set(now.step, view, { ...now.step.films[view], state: "queued" }); }
			else if (stop.signal.aborted) calm(entry);
			else if (now) { const { state: _state, ...before } = now.step.films[view]; set(now.step, view, { ...before, state: "failed", error: host.why(error) }); host.changed(now.board, false); }
		} finally { running = undefined; }
	}
	return {
		want, prune, fileOf,
		/** Is this film really being made or waiting for its turn? */
		awaited(board: Board, step: BoardStep, view: View): boolean {
			const content = contentKey(step), same = (entry: Entry) => entry.boardId === board.id && entry.stepId === step.id && entry.view === view && entry.content === content && entry.theme === host.theme();
			return queue.some(same) || (!!running && same(running.entry) && (!running.stop.signal.aborted || running.yields));
		},
		/** From the saved boards: how long the films on disk are. */
		know(boardId: string, step: BoardStep) {
			for (const view of ["wide", "compact"] as const) {
				const film = step.films[view];
				if (!film.params || !film.seconds) continue;
				for (const theme of ["dark", "light"] as const) {
					const file = media.bestFilm(boardId, contentKey({ box: step.box, params: film.params, compare: film.compare as Compare | undefined, short: film.short }), view, theme);
					if (file) lengths.set(file, film.seconds);
				}
			}
		},
	};
}
