import { isProblem } from "../shared/problem.ts";
import type { AskSource, Board, BoardScope, BoardStep, Film, Problem, Theme, View } from "../shared/types.ts";
import { mediaUrl, type Api } from "./api.ts";
import type { Life } from "./dom.ts";
import { t } from "./i18n.ts";
import { createReader } from "./pump.ts";
import { onTheme } from "./theme.ts";

export const asProblem = (error: unknown): Problem =>
	isProblem(error) ? error.problem : { code: "internal", message: t("lostBackend"), fix: t("lostBackendFix") };

const NO_FILM: Film = { state: "none" };
/** A board written by an older version may lack a view. */
export const filmOf = (step: BoardStep, view: View): Film => step.films[view] ?? NO_FILM;
/** Which video a step has in this view: a new key means "fetch it again". */
export const videoKey = (step: BoardStep, view: View): string => {
	const film = filmOf(step, view);
	return film.state === "ready" ? JSON.stringify([film.params ?? null, film.compare ?? null, film.short ?? null, film.seconds ?? 0]) : "";
};
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const sameCompare = (a: Film["compare"], b: Film["compare"]): boolean => !a === !b
	&& (!a || !b || a.name === b.name && a.other === b.other && [...new Set([...Object.keys(a.params), ...Object.keys(b.params)])].every((key) => same(a.params[key], b.params[key])));
/** The animation shows other values, or another comparison, than the picture. */
export const videoIsOld = (step: BoardStep, view: View): boolean => {
	const { params: shown, compare } = filmOf(step, view);
	return !!shown && (Object.keys(step.params).some((key) => !same(shown[key], step.params[key])) || !sameCompare(compare, step.compare));
};

interface Media { still?: { n: number; url: string }; video?: { key: string; url: string; seconds: number } }

/** The board of one scope, as the page sees it: the record, plus pictures and videos already fetched. */
export function openBoardStore(api: Api, scope: BoardScope, life: Life, options: { view?: View } = {}) {
	let board: Board | null = null, loaded = false, trouble: Problem | undefined, view: View = options.view ?? "wide";
	let started = 0, accepted = 0;
	/** By step and view: turning the panel wider and back needs nothing new. */
	const media = new Map<string, Media>(), listeners = new Set<() => void>();
	/** Pictures are drawn light on a light page. `drawn`: what the backend has been told by now. */
	let theme: Theme = onTheme((next) => {
		theme = next; flips++; void read();
		// The backend ignores a change taken back at once. Somebody trying themes on: ask again when it is quiet.
		settled(); settled = life.after(3500, () => { if (flips > 1) { for (const m of media.values()) release(m); media.clear(); failed.clear(); void read(); } flips = 0; });
	}, life), drawn = theme, flips = 0, settled = () => {};
	const at = (id: string, which = view) => `${id}|${drawn}|${which}`;
	const failed = new Set<string>();
	const tell = () => { if (!life.over) for (const listener of [...listeners]) listener(); };
	life.own(() => { for (const m of media.values()) release(m); media.clear(); });

	/** Answers can overtake each other: same board, the higher revision wins; other boards, the later question. */
	function accept(next: Board | null, asked: number) {
		if (life.over) return;
		if (next && board && next.id === board.id) { if (next.revision < board.revision) return; }
		else if (asked < accepted) return;
		accepted = Math.max(accepted, asked);
		board = next; loaded = true; trouble = undefined;
		const alive = new Set(next?.steps.map((step) => step.id));
		for (const [key, m] of media) if (!alive.has(key.slice(0, key.indexOf("|")))) { release(m); media.delete(key); }
		tell();
		void fetchMedia();
	}
	const read = createReader(async () => {
		const mine = ++started, asked = theme;
		try { const next = await api.call("board.get", { scope, view, theme: asked }); drawn = asked; accept(next, mine); }
		catch (error) { trouble = asProblem(error); loaded = true; tell(); }
	});
	/** Every change answers with the board itself. */
	async function change<B extends Board | null>(run: () => Promise<B>): Promise<B> {
		const mine = ++started, next = await run();
		accept(next, mine);
		return next;
	}

	/** Pictures first, then videos in order, one at a time: the browser has few connections. */
	const fetchMedia = createReader(async () => {
		for (;;) {
			const now = board, seen = view, colours = drawn;
			if (!now || life.over) return;
			const step = now.steps.find((s) => s.still && media.get(at(s.id))?.still?.n !== s.still && !failed.has(`${at(s.id)}/${s.still}`));
			if (step) {
				try {
					const { still, jpeg } = await api.call("board.still", { boardId: now.id, stepId: step.id, view: seen });
					// The number we were told about may be older than the picture; both count as fetched.
					if (colours === drawn) set(step.id, seen, { still: { n: Math.max(still, step.still), url: mediaUrl(jpeg, "image/jpeg") } });
				} catch { failed.add(`${at(step.id, seen)}/${step.still}`); }
				continue;
			}
			const film = now.steps.find((s) => videoKey(s, seen) && media.get(at(s.id))?.video?.key !== videoKey(s, seen) && !failed.has(`${at(s.id)}/${videoKey(s, seen)}`) && !failed.has(`${at(s.id)}/not yet ${now.revision}`));
			if (!film) return;
			const key = videoKey(film, seen);
			try {
				const video = await api.call("board.video", { boardId: now.id, stepId: film.id, view: seen });
				if (colours !== drawn) continue;
				if (video) set(film.id, seen, { video: { key, url: mediaUrl(video.mp4, "video/mp4"), seconds: video.seconds } });
				else failed.add(`${at(film.id, seen)}/not yet ${now.revision}`); // The same film is still being made in these colours: the next news of the board may bring it.
			} catch { failed.add(`${at(film.id, seen)}/${key}`); }
		}
	});
	function set(id: string, which: View, part: Media) {
		if (life.over || !board?.steps.some((step) => step.id === id)) { release(part); return; }
		const old = media.get(at(id, which)) ?? {};
		if (part.still && old.still) URL.revokeObjectURL(old.still.url);
		if (part.video && old.video) URL.revokeObjectURL(old.video.url);
		media.set(at(id, which), { ...old, ...part });
		tell();
	}

	life.own(api.on("board.changed", (hint) => {
		if (hint.scope !== scope || (board?.id === hint.boardId && hint.revision <= board.revision)) return;
		void read();
	}));
	life.own(api.onResync(() => { failed.clear(); void read(); }));
	void read();

	return {
		scope,
		get board() { return board; },
		get loaded() { return loaded; },
		/** The backend itself did not answer; `board.problem` is about the picture. */
		get trouble() { return trouble; },
		get view() { return view; },
		get theme() { return theme; },
		/** The place got wider or narrower: from now on everything is asked for in this view. */
		setView(next: View) { if (next === view) return; view = next; tell(); void read(); },
		/** Of the view and colours shown. While its still is on the way another one stands in. */
		media(id: string): Media {
			const mine = media.get(at(id)) ?? {}, other = view === "wide" ? "compact" : "wide";
			const still = mine.still ?? media.get(at(id, other))?.still ?? media.get(`${id}|${drawn === "dark" ? "light" : "dark"}|${view}`)?.still;
			return still ? { ...mine, still } : mine;
		},
		onChange(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
		reload: read,
		change,
		ask: (text: string, source: AskSource, more: { about?: string; fresh?: boolean } = {}) =>
			change(() => api.call("board.ask", { scope, text, source, view, ...more })),
	};
}
export type BoardStore = ReturnType<typeof openBoardStore>;
function release(m: Media) { if (m.still) URL.revokeObjectURL(m.still.url); if (m.video) URL.revokeObjectURL(m.video.url); }
