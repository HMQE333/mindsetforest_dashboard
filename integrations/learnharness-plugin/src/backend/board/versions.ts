import { createHash } from "node:crypto";
import { MAX_VERSIONS, type AskSource, type Board, type BoardStep, type Compare, type Lang, type Manifest, type Params, type Theme } from "../../shared/types.ts";
import { isObject } from "../input.ts";
import { sameParams } from "./params.ts";

/** What a board looked like, change by change. Each version knows which one it was made from, so taking a
 * change back never loses it: a change made after that starts a branch beside it. Pure bookkeeping; the
 * living board is `Board`, a copy of one version plus what is going on right now. */

/** A step with what only this side needs. */
export interface Step extends BoardStep {
	/** Which picture `still` stands for (contentKey). */
	drawn?: string;
	/** The plan's own comparison, put aside while the learner compares with before. */
	own?: Compare;
}
type Content = Pick<Board, "title" | "say" | "concept" | "fit" | "planBy" | "asked" | "source" | "verdict" | "moved" | "author">;
export interface Version extends Content {
	n: number;
	from?: number;
	by: "words" | "slider" | "box";
	/** When it was made, and for a slider version when it was last moved. */
	at: number;
	/** The marked passage it was asked about. */
	about?: string;
	steps: Step[];
}
export interface Past {
	/** The version shown. */
	now: number;
	next: number;
	list: Version[];
	/** The board whose place in the scope this one took. */
	replaced?: string;
}
const FIELDS = ["title", "say", "concept", "fit", "planBy", "verdict", "moved", "author"] as const;
/** Params, films and comparisons are always replaced as a whole, never changed inside. */
const copy = (steps: readonly BoardStep[]): Step[] => steps.map((step) => ({ ...step, films: { ...step.films } }));

export const emptyPast = (): Past => ({ now: 0, next: 1, list: [] });
export const versionNow = (past: Past): Version | undefined => past.list.find((v) => v.n === past.now);
export const parentOf = (past: Past): Version | undefined => { const from = versionNow(past)?.from; return from === undefined ? undefined : past.list.find((v) => v.n === from); };
/** The newest one made from the version shown. */
export const childOf = (past: Past): Version | undefined => past.list.filter((v) => v.from === past.now).sort((a, b) => b.n - a.n)[0];

/** Writes the living board into its version. What is `asked` right now may be a question still being thought
 * about, so that and `source` belong to the version from its beginning. */
export function capture(board: Board, past: Past): void {
	const version = versionNow(past);
	if (!version) return;
	for (const field of FIELDS) { if (board[field] === undefined) delete version[field]; else (version as unknown as Record<string, unknown>)[field] = board[field]; }
	version.steps = copy(board.steps);
	// Nobody makes films for a version that is not shown: kept as "being made", it would wait for ever when it comes back.
	for (const { films } of version.steps) for (const view of ["wide", "compact"] as const) if (films[view].state === "queued" || films[view].state === "rendering") films[view] = { ...films[view], state: "none" };
}
/** The board changes now: what it is goes into its version, a new one begins. Change the board after this. */
export function beginVersion(board: Board, past: Past, by: Version["by"], asked: string, source: AskSource, about = ""): Version {
	capture(board, past);
	const version = { n: past.next++, ...(past.list.length ? { from: past.now } : {}), by, at: Date.now(), asked, source, ...(about ? { about: about.slice(0, 1000) } : {}), steps: [] } as unknown as Version;
	past.list.push(version);
	past.now = version.n;
	delete board.verdict;
	delete board.moved;
	while (past.list.length > MAX_VERSIONS && dropOne(past));
	return version;
}
/** Takes one away; those made from it hang on the one before it. */
export function dropVersion(past: Past, n: number): void {
	const gone = past.list.find((v) => v.n === n);
	if (!gone) return;
	past.list = past.list.filter((v) => v !== gone);
	for (const v of past.list) if (v.from === n) { if (gone.from === undefined) delete v.from; else v.from = gone.from; }
}
/** What the version shown was asked for with, oldest first: the words of its own changes, and of the board it went on from when it was asked for as a
 * follow-up ("and without friction?"). The numbers of the picture come from there. The first request and the newest ones. */
export function requestsOf(past: Past, pastOf: (board: string) => Past | undefined, isFollowUp: (text: string) => boolean): string[] {
	const out: string[] = [];
	for (let all: Past | undefined = past, boards = 0; all && boards < 4; boards++) {
		let first = "";
		for (let v = versionNow(all), n = 0; v && n <= MAX_VERSIONS; n++) {
			if (v.by === "words" && v.source !== "example") { first = v.about ? "" : v.asked; out.push(v.about ? `${v.asked}\n${v.about}`.trim() : v.asked); }
			const { from }: Version = v;
			v = from === undefined ? undefined : all.list.find((one) => one.n === from);
		}
		all = first && isFollowUp(first) && all.replaced ? pastOf(all.replaced) : undefined;
	}
	const said = [...new Set(out.filter((text) => text.trim()).reverse())];
	return said.length > 4 ? [said[0]!, ...said.slice(-3)] : said;
}
function dropOne(past: Past): boolean {
	const old = past.list.find((v) => v.n !== past.now && v.verdict !== "kept" && v.n !== versionNow(past)?.from);
	if (old) dropVersion(past, old.n);
	return !!old;
}
/** Only what is kept and what is shown: for boards long gone from the screen. */
export function thin(past: Past): boolean {
	const before = past.list.length;
	for (const v of [...past.list]) if (v.n !== past.now && v.verdict !== "kept") dropVersion(past, v.n);
	return past.list.length < before;
}
/** Shows another version. */
export function load(board: Board, past: Past, n: number): void {
	const version = past.list.find((v) => v.n === n);
	if (!version) return;
	past.now = n;
	for (const field of [...FIELDS, "asked", "source"] as const) { if (version[field] === undefined) delete board[field]; else (board as unknown as Record<string, unknown>)[field] = version[field]; }
	board.steps = copy(version.steps);
}

/** The values the other version had, as a comparison; undefined when there is nothing to compare. */
export function compareWith(before: Version | undefined, step: BoardStep, lang: Lang): Compare | undefined {
	const old = before?.steps.find((item) => item.id === step.id && item.box === step.box);
	if (!old || sameParams(old.params, step.params)) return undefined;
	const params: Params = Object.fromEntries(Object.entries(old.params).filter(([name, value]) => JSON.stringify(value) !== JSON.stringify(step.params[name])));
	return { params, ...(lang === "pl" ? { name: "teraz", other: "przed" } : { name: "now", other: "before" }) };
}

// ------------------------------------------------------------------ on disk
export interface Saved { boards: Board[]; past: Record<string, Past>; current: Record<string, string>; /** The palette the pages had last. */ theme?: Theme }
/** A manifest is 3 KB and stands in every step of every version: on disk each one is kept once. */
interface Packed { boards: unknown[]; past: Record<string, unknown>; current: Record<string, string>; theme?: Theme; manifests: Record<string, Manifest> }
const names = new WeakMap<Manifest, string>();
const nameOf = (manifest: Manifest) => { let name = names.get(manifest); if (!name) names.set(manifest, name = createHash("sha256").update(JSON.stringify(manifest)).digest("hex").slice(0, 16)); return name; };

export function pack(saved: Saved): Packed {
	const manifests: Packed["manifests"] = {};
	const flat = <T extends { steps: BoardStep[] }>(item: T) => ({ ...item, steps: item.steps.map((step) => { const name = nameOf(step.manifest); manifests[name] = step.manifest; return { ...step, manifest: name }; }) });
	return { boards: saved.boards.map(flat), past: Object.fromEntries(Object.entries(saved.past).map(([id, past]) => [id, { ...past, list: past.list.map(flat) }])), current: saved.current, ...(saved.theme ? { theme: saved.theme } : {}), manifests };
}
/** Today's shape out of whatever the file holds. A damaged entry costs only itself: a step that cannot be
 * shown is dropped, and a board or version left without steps with it. */
export function unpack(data: unknown): Saved {
	const d = isObject(data) ? data : {}, manifests = isObject(d.manifests) ? d.manifests : {};
	const steps = (value: unknown): Step[] => (Array.isArray(value) ? value : []).flatMap((raw: unknown) => {
		if (!isObject(raw) || typeof raw.id !== "string" || !/^[A-Za-z0-9-]+$/.test(raw.id) || typeof raw.box !== "string" || !isObject(raw.params)) return [];
		const manifest = typeof raw.manifest === "string" ? manifests[raw.manifest] : raw.manifest;
		if (!isObject(manifest) || !isObject(manifest.params) || !isObject(manifest.title) || !Object.values(manifest.params).every(isObject)) return [];
		// Until 0.1.0 a step had one film, always wide.
		const { video, ...rest } = raw, films = isObject(raw.films) ? raw.films : { wide: video };
		const film = (value: unknown) => (isObject(value) && typeof value.state === "string" ? value : { state: "none" });
		return [{ ...rest, manifest, caption: typeof raw.caption === "string" ? raw.caption : "", ...(typeof raw.look === "string" || !("look" in raw) ? {} : { look: undefined }), still: typeof raw.still === "number" ? raw.still : 0, films: { wide: film(films.wide), compact: film(films.compact) } } as unknown as Step];
	});
	const text = (value: unknown) => (typeof value === "string" ? value : "");
	const words = (raw: Record<string, unknown>) => ({ title: text(raw.title), say: text(raw.say), concept: text(raw.concept), asked: text(raw.asked) });
	const boards: Board[] = [], past: Record<string, Past> = {};
	for (const raw of Array.isArray(d.boards) ? d.boards : []) {
		if (!isObject(raw) || typeof raw.id !== "string" || !/^[A-Za-z0-9-]+$/.test(raw.id) || typeof raw.scope !== "string" || !Array.isArray(raw.steps)) continue;
		const now = new Date().toISOString(), good = steps(raw.steps);
		if (raw.steps.length && !good.length) continue;
		const { author, problem, timing, ...rest } = raw;
		const board = {
			phase: "ready", source: "typed", planBy: "model", fit: "exact", revision: 0, ...rest, ...words(raw), steps: good,
			createdAt: text(raw.createdAt) || now, updatedAt: text(raw.updatedAt) || now, timing: isObject(timing) ? timing : {},
			...(isObject(author) && typeof author.missing === "string" ? { author } : {}), ...(isObject(problem) && typeof problem.message === "string" ? { problem } : {}),
		} as unknown as Board;
		boards.push(board);
		const old = isObject(d.past) ? d.past[board.id] : undefined;
		const list = (isObject(old) && Array.isArray(old.list) ? old.list : []).flatMap((v: unknown): Version[] => {
			if (!isObject(v) || !Number.isInteger(v.n)) return [];
			const good = steps(v.steps);
			return good.length ? [{ fit: "exact", planBy: "model", source: "typed", by: "words", at: 0, ...v, ...words(v), steps: good } as unknown as Version] : [];
		});
		const known: Past = { now: isObject(old) ? Number(old.now) : 0, next: 1 + Math.max(0, ...list.map((v) => v.n)), list, ...(isObject(old) && typeof old.replaced === "string" ? { replaced: old.replaced } : {}) };
		for (const v of list) if (v.from !== undefined && !list.some((other) => other.n === v.from && other.n < v.n)) delete v.from;
		if (board.steps.length && !versionNow(known)) { beginVersion(board, known, "words", board.asked, board.source); if (raw.verdict === "kept" || raw.verdict === "rejected") board.verdict = raw.verdict; capture(board, known); }
		past[board.id] = known;
	}
	const ids = new Set(boards.map((b) => b.id));
	return { boards, past, current: Object.fromEntries(Object.entries(isObject(d.current) ? d.current : {}).filter(([, id]) => ids.has(id as string))) as Record<string, string>, ...(d.theme === "light" ? { theme: "light" as const } : {}) };
}
