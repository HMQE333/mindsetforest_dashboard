import { isProblem } from "../shared/problem.ts";
import type { AskSource, Board, BoardScope, BoardStep, Problem } from "../shared/types.ts";
import { mediaUrl, type Api } from "./api.ts";
import type { Life } from "./dom.ts";
import { t } from "./i18n.ts";
import { createReader } from "./pump.ts";

export const asProblem = (error: unknown): Problem =>
	isProblem(error) ? error.problem : { code: "internal", message: t("lostBackend"), fix: t("lostBackendFix") };

/** Which video a step has: a new key means "fetch it again". */
export const videoKey = (step: BoardStep): string => step.films.wide.state === "ready" ? JSON.stringify([step.films.wide.params ?? null, step.films.wide.seconds ?? 0]) : "";
/** The animation shows other values than the sliders. */
export const videoIsOld = (step: BoardStep): boolean => {
	const shown = step.films.wide.params;
	return !!shown && Object.keys(step.params).some((key) => JSON.stringify(shown[key]) !== JSON.stringify(step.params[key]));
};

interface Media { still?: { n: number; url: string }; video?: { key: string; url: string; seconds: number } }

/** The board of one scope, as the page sees it: the record, plus pictures and videos already fetched. */
export function openBoardStore(api: Api, scope: BoardScope, life: Life) {
	let board: Board | null = null, loaded = false, trouble: Problem | undefined;
	let started = 0, accepted = 0;
	const media = new Map<string, Media>(), listeners = new Set<() => void>();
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
		for (const [id, m] of media) if (!alive.has(id)) { release(m); media.delete(id); }
		tell();
		void fetchMedia();
	}
	const read = createReader(async () => {
		const mine = ++started;
		try { accept(await api.call("board.get", { scope }), mine); }
		catch (error) { trouble = asProblem(error); loaded = true; tell(); }
	});
	/** Every change answers with the board itself. */
	async function change(run: () => Promise<Board>): Promise<Board> {
		const mine = ++started, next = await run();
		accept(next, mine);
		return next;
	}

	/** Pictures first, then videos in order, one at a time: the browser has few connections. */
	const fetchMedia = createReader(async () => {
		for (;;) {
			const now = board;
			if (!now || life.over) return;
			const step = now.steps.find((s) => s.still && media.get(s.id)?.still?.n !== s.still && !failed.has(`${s.id}/${s.still}`));
			if (step) {
				try {
					const { still, jpeg } = await api.call("board.still", { boardId: now.id, stepId: step.id });
					// The number we were told about may be older than the picture; both count as fetched.
					set(step.id, { still: { n: Math.max(still, step.still), url: mediaUrl(jpeg, "image/jpeg") } });
				} catch { failed.add(`${step.id}/${step.still}`); }
				continue;
			}
			const film = now.steps.find((s) => videoKey(s) && media.get(s.id)?.video?.key !== videoKey(s) && !failed.has(`${s.id}/${videoKey(s)}`));
			if (!film) return;
			const key = videoKey(film);
			try {
				const video = await api.call("board.video", { boardId: now.id, stepId: film.id });
				if (video) set(film.id, { video: { key, url: mediaUrl(video.mp4, "video/mp4"), seconds: video.seconds } });
				else failed.add(`${film.id}/${key}`);
			} catch { failed.add(`${film.id}/${key}`); }
		}
	});
	function set(id: string, part: Media) {
		if (life.over || !board?.steps.some((step) => step.id === id)) { release(part); return; }
		const old = media.get(id) ?? {};
		if (part.still && old.still) URL.revokeObjectURL(old.still.url);
		if (part.video && old.video) URL.revokeObjectURL(old.video.url);
		media.set(id, { ...old, ...part });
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
		media: (id: string): Media => media.get(id) ?? {},
		onChange(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
		reload: read,
		change,
		ask: (text: string, source: AskSource, more: { about?: string; fresh?: boolean } = {}) =>
			change(() => api.call("board.ask", { scope, text, source, ...more })),
	};
}
export type BoardStore = ReturnType<typeof openBoardStore>;
function release(m: Media) { if (m.still) URL.revokeObjectURL(m.still.url); if (m.video) URL.revokeObjectURL(m.video.url); }
