/**
 * The wire contract. Everything that crosses a boundary is declared here:
 *   frontend <-> backend   `Ops` (ctx.call) and `Topics` (ctx.events)
 *   backend  <-> engine    `EngineRequest` / `EngineReply` (JSON lines, see DESIGN.md)
 *   tool     ->  renderer  `ToolDetails` (AgentToolResult.details)
 * Types only, plus a few constants both sides need. No imports from Node or the DOM.
 *
 * SIZE LIMITS (read in upstream 0.9.3, app/api/plugins/[id]/call -> src/server/plugin-transport.ts, and
 * measured in the running app: a 25 MiB request and a 43 MiB response pass, a 27 MiB request fails with 400):
 * - A call is one JSON POST read with request.json(). The route itself has no cap, but Next's
 *   proxy buffers request bodies and SILENTLY TRUNCATES them at 26 MiB (next.config.ts
 *   proxyClientMaxBodySize; Next's own default is 10 MiB). We send text only: MAX_CALL_INPUT.
 * - A response is Response.json(...) with no cap. It is held in memory whole on both sides, so
 *   one picture or one video travels per call, as base64 (+33%): MAX_JPEG_BYTES, MAX_VIDEO_BYTES.
 *   Package assets cannot serve video: they are a start-up snapshot of dist/.
 * - ctx.events goes over one SSE stream shared by the whole app: hints only, never media.
 * - A browser opens at most 6 HTTP/1.1 connections per host and the app keeps one for SSE. So no
 *   op waits for a model, a render or an install: it answers at once, and a topic says when to
 *   call again. Only `board.frame`, `board.video`, `forest.*` and folder checks take real time.
 */

// ------------------------------------------------------------------ limits
export const MAX_CALL_INPUT = 1024 * 1024; // characters of JSON; enforced in frontend/api.ts and backend/wire.ts
export const MAX_JPEG_BYTES = 1024 * 1024; // raw, before base64
export const MAX_VIDEO_BYTES = 8 * 1024 * 1024; // raw, before base64; a 3 s draft is well under 1 MiB
export const MAX_STEPS = 3; // boxes in one plan
export const MAX_ANCHORS = 24; // in one digest

// ------------------------------------------------------------------ basics
export type Lang = "pl" | "en";
/** Text we ship in both languages. */
export type Bilingual = Record<Lang, string>;
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
/** ISO 8601 UTC. */
export type Iso = string;

/** Why something did not work. `message` and `fix` are already in the reader's language. */
export type ProblemCode =
	| "bad-input" // the caller sent something invalid
	| "not-found"
	| "no-python" | "no-manim" | "engine-failed" | "installing" | "install-failed"
	| "no-model" | "model-failed" | "bad-plan"
	| "no-vault" | "vault-unreadable" | "looks-secret"
	| "no-key" | "key-refused" | "missing-scope" | "forest-unreachable"
	| "newer-data" // written by a newer plugin version: read-only for us
	| "cancelled" | "internal";
export interface Problem {
	code: ProblemCode;
	message: string;
	/** What the learner can do about it. */
	fix?: string;
	/** Where the UI should offer to go. */
	goTo?: "setup" | "models" | "forest" | "context" | "byproduct";
}

// ------------------------------------------------------------------ boxes (engine contract)
interface ParamBase { label: Bilingual }
export type Param =
	| (ParamBase & { type: "number" | "int"; min: number; max: number; step: number; default: number })
	| (ParamBase & { type: "choice"; options: string[]; default: string })
	| (ParamBase & { type: "text"; max: number; default: string })
	| (ParamBase & { type: "list"; item: "text" | "number"; minItems: number; maxItems: number; default: string[] | number[] })
	| (ParamBase & { type: "bool"; default: boolean });
export type ParamValue = number | string | boolean | string[] | number[];
export type Params = Record<string, ParamValue>;

export interface Manifest {
	id: string;
	title: Bilingual;
	/** One sentence: what this box makes visible. */
	says: Bilingual;
	good_for: string[];
	/** Structure words used for routing: "feedback", "sequence", "comparison", ... */
	shape: string[];
	params: Record<string, Param>;
	example: Params;
	origin: "builtin" | "user";
}

export type Quality = "draft" | "good";
export type EngineRequest = { id: number } & (
	| { op: "catalog" }
	| { op: "frame"; box: string; params: Params; width: number }
	| { op: "render"; box: string; params: Params; quality: Quality; out: string }
	| { op: "check"; source: string }
	| { op: "reload" }
);
export interface EngineReady { ready: true; manim: string; boxes: number }
export interface EngineResults {
	catalog: { boxes: Manifest[] };
	frame: { jpeg: string; params: Params; ms: number };
	render: { path: string; seconds: number; ms: number };
	check: { manifest: Manifest; jpeg: string };
	reload: { boxes?: number };
}
export type CheckStage = "fence" | "load" | "frame" | "render";
export type EngineReply<K extends keyof EngineResults = keyof EngineResults> =
	| ({ id: number; ok: true } & EngineResults[K])
	| { id: number; ok: false; error: string; stage?: CheckStage };

// ------------------------------------------------------------------ board
export interface PlanStep { box: string; params: Params; caption: string }
/** What the planner model must return. Validated against manifests before use. */
export interface Plan {
	title: string;
	/** One or two sentences said next to the picture. */
	say: string;
	/** Short canonical name of the phenomenon, in English: the key in the graph. */
	concept: string;
	fit: "exact" | "stretch" | "none";
	steps: PlanStep[]; // 1..MAX_STEPS
	/** What no box can show. With fit other than "exact" this starts the author. */
	missing?: string;
}

/** Where a board belongs: a session id, or HOME_SCOPE for the plugin's own view. */
export type BoardScope = string;
export const HOME_SCOPE = "home";

export type AskSource = "typed" | "dictated" | "selection" | "example" | "analogy" | "teacher";
export type BoardPhase =
	| "thinking" // waiting for a plan
	| "drawing" // the plan is fixed; pictures are on their way
	| "ready"
	| "failed"; // `problem` says why; the previous steps stay visible

export interface BoardStep extends PlanStep {
	id: string;
	/** Copied so that a removed user box still has a name and sliders. */
	manifest: Manifest;
	/** Changes with every new final-state picture; 0 = none yet. Fetch with `board.still`. */
	still: number;
	video: {
		state: "none" | "queued" | "rendering" | "ready" | "failed";
		/** The params this video shows. Compare with `params` to know that it is out of date. */
		params?: Params;
		seconds?: number;
		error?: string;
	};
}
/** A new box being written in the background because nothing fitted. */
export interface AuthorJob {
	missing: string;
	state: "writing" | "checking" | "repairing" | "ready" | "failed" | "cancelled";
	/** 1..4: the first try and up to three repairs. */
	attempt: number;
	/** Set when ready: offer it, do not swap the picture by itself. */
	box?: Manifest;
	params?: Params;
	error?: string;
}
export interface Board {
	id: string;
	scope: BoardScope;
	/** Grows with every change; drop anything older than what you show. */
	revision: number;
	phase: BoardPhase;
	/** What the learner said last. */
	asked: string;
	source: AskSource;
	/** "graph" = the concept was known, no model was called. */
	planBy: "graph" | "model" | "learner";
	title: string;
	say: string;
	concept: string;
	fit: Plan["fit"];
	steps: BoardStep[];
	author?: AuthorJob;
	verdict?: "kept" | "rejected";
	problem?: Problem;
	/** Milliseconds from the ask; absent until reached. For O7. */
	timing: { plan?: number; firstFrame?: number; video?: number };
	createdAt: Iso;
	updatedAt: Iso;
}
export interface BoardSummary {
	id: string; scope: BoardScope; title: string; concept: string; asked: string;
	boxes: string[]; verdict?: Board["verdict"]; updatedAt: Iso;
}
export interface BoxInfo extends Manifest { uses: number; kept: number; rejected: number; lastUsed?: Iso }

// ------------------------------------------------------------------ graph of understanding
export type GraphNode =
	/** `label` is the canonical English name, `title` what the learner saw above the picture. */
	| { id: string; kind: "concept"; label: string; title?: string; wordings: string[]; uses: number; lastUsed: Iso }
	| { id: string; kind: "box"; label: Bilingual; boxId: string; origin: Manifest["origin"]; uses: number; lastUsed: Iso };
/** concept -> box: this concept was shown with this box, and how that went. */
export interface GraphEdge {
	id: string;
	from: string;
	to: string;
	/** Position in the chain of boxes, from 0. */
	order: number;
	params: Params;
	caption: string;
	uses: number;
	kept: number;
	rejected: number;
	lastUsed: Iso;
}
export interface Graph { nodes: GraphNode[]; edges: GraphEdge[] }

// ------------------------------------------------------------------ setup of the engine
export interface SetupStatus {
	state: "unknown" | "missing" | "installing" | "ready" | "failed";
	/** Finished or current step, for a progress list. */
	step?: "find-python" | "download-python" | "create-env" | "install-packages" | "check-draw";
	/** 0..1 when known. */
	progress?: number;
	python?: { path: string; version: string; origin: "private" | "chosen" };
	manim?: string;
	boxes?: number;
	/** The last lines of the installer, without paths to secrets. */
	log: string[];
	problem?: Problem;
}

// ------------------------------------------------------------------ context
export type PackSource =
	| { id: string; kind: "text"; title: string; text: string }
	/** `folder` is absolute: a vault or any folder in it. */
	| { id: string; kind: "obsidian"; folder: string }
	/** `profile`: the owner's notes/lenses/season. `notes`: Archive notes by tag and/or words. */
	| { id: string; kind: "mindsetforest"; use: "profile" }
	| { id: string; kind: "mindsetforest"; use: "notes"; tag?: string; query?: string };

export interface Anchor {
	/** Stable in one digest: "a1", "a2", ... The model must cite it; code checks it exists. */
	id: string;
	name: string;
	/** The structure worth carrying over, in one or two sentences. */
	what: string;
	/** Where it came from: "typed", a note path, or an Archive title. */
	from: string;
}
export interface Digest {
	goal: string;
	becoming: string;
	anchors: Anchor[]; // up to MAX_ANCHORS
	season?: string;
	/** "typed" = made without a model from the typed fields. */
	by: "model" | "typed";
	contentHash: string;
	madeAt: Iso;
	/** Notes left out (looked like credentials, too big, unreadable). Never their contents. */
	skipped?: { name: string; why: "looks-secret" | "too-big" | "unreadable" }[];
}
/** What the learner edits. */
export interface PackInput {
	name: string;
	goal: string;
	becoming: string;
	knows: string;
	sources: PackSource[];
}
export interface Pack extends PackInput {
	id: string;
	on: boolean;
	digest?: Digest;
	digestState: "none" | "making" | "ready" | "failed" | "stale";
	problem?: Problem;
	updatedAt: Iso;
}
export interface FolderCheck {
	folder: string;
	/** It, or a parent, contains `.obsidian`. */
	isVault: boolean;
	notes: number;
	skipped: number;
	/** A few note names, so the learner recognises the folder. */
	sample: string[];
}

export interface Analogy {
	/** Always an id from an active digest; anything else is dropped by code (O4). */
	anchorId: string;
	anchorName: string;
	/** Part of the known thing -> part of the new one. */
	maps: { known: string; fresh: string }[];
	text: string;
	/** Where it stops being true. Required. */
	breaks: string;
}
export interface Briefing {
	chatId: string;
	state: "none" | "making" | "ready" | "failed";
	/** Why this lesson matters for the learner's own goal. */
	why?: string;
	analogies: Analogy[]; // 2..4 when ready
	/** Useful right away: things to watch for or to try. */
	tips?: string[];
	packs: { id: string; name: string }[];
	problem?: Problem;
	madeAt?: Iso;
}

// ------------------------------------------------------------------ byproduct
export type WishKind = "video-idea" | "metaphor" | "story" | "anecdote" | "memory-palace" | "mnemonic" | "question" | "custom";
export interface Wishes {
	/** Off until the learner sets wishes. */
	on: boolean;
	kinds: WishKind[];
	/** Free text: "ideas for shorts about ...". Used by kind "custom" and as a steer for the rest. */
	text: string;
	/** Use active context packs for anchors and goals. */
	useContext: boolean;
}
export interface ByproductItem {
	id: string;
	chatId: string;
	kind: WishKind;
	title: string;
	body: string;
	/** Copied from the lesson; code checks that it occurs there. */
	quote: string;
	anchorId?: string;
	anchorName?: string;
	state: "new" | "seen" | "pinned" | "dismissed";
	saved?: { to: SaveTarget; where: string; at: Iso }[];
	createdAt: Iso;
}
export type SaveTarget = "obsidian" | "archive";
export interface ByproductState {
	chatId: string;
	wishes: Wishes;
	/** Newest first, dismissed ones left out. */
	items: ByproductItem[];
	/** For the one count in the top bar. */
	fresh: number;
	working: boolean;
	/** Shown quietly in the panel only; a failure never pops up. */
	problem?: Problem;
	lastPassAt?: Iso;
}

// ------------------------------------------------------------------ MindsetForest
export interface ForestStatus {
	endpoint: string;
	hasKey: boolean;
	/** Known after a successful test. */
	agent?: string;
	scopes?: string[];
	canSave?: boolean;
	checkedAt?: Iso;
	problem?: Problem;
}
export interface ForestNote {
	id: string; title: string; excerpt: string; tags: string[]; createdAt: Iso;
	/** 0..1: share of the question's distinctive words found in the note. */
	coverage?: number;
}

// ------------------------------------------------------------------ settings
/** Where we call a model. Each can have its own choice; otherwise the host's slot is used. */
export type ModelUse = "planner" | "author" | "digest" | "byproduct";
export interface ModelChoice { provider: string; id: string; thinkingLevel?: "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" }
export interface ResolvedModel extends ModelChoice {
	from: "settings" | "strong" | "cheap";
}
export interface Settings {
	language: "auto" | Lang;
	models: Partial<Record<ModelUse, ModelChoice>>;
	board: {
		quality: Quality;
		/** The tutor may put pictures on the board by itself. */
		tutorDraws: boolean;
		/** Write a new box in the background when nothing fits. Costs a strong-model call. */
		growLibrary: boolean;
	};
	/** Where "save to Obsidian" writes: absolute vault path and a folder inside it. */
	obsidian: { vault: string; folder: string };
	/** An interpreter the learner chose instead of the private one. "" = private. */
	python: string;
}
export type SettingsPatch = { [K in keyof Settings]?: Settings[K] extends string ? Settings[K] : Partial<Settings[K]> };
export interface SettingsView {
	settings: Settings;
	/** The language messages are written in now ("auto" resolved). */
	lang: Lang;
	/** What each use resolves to now; null = nothing configured. */
	models: Record<ModelUse, ResolvedModel | null>;
	version: string;
}

// ------------------------------------------------------------------ operations
/** `ctx.call(name, input)`. Names are `<module>.<verb>`; the prefix says which backend module
 * answers. Every op can also answer with a Problem: frontend/api.ts turns it into a ProblemError. */
export interface Ops {
	// core (src/backend/main.ts)
	/** `browserLang` (navigator.language) decides what language "auto" means. */
	"settings.get": { in: { browserLang?: string }; out: SettingsView };
	/** Objects merge one level deep; `models: {planner: null}` is not valid, use `clearModels`. */
	"settings.save": { in: { patch?: SettingsPatch; clearModels?: ModelUse[] }; out: SettingsView };

	// setup of the engine (board module)
	"setup.status": { in: { recheck?: boolean }; out: SetupStatus };
	/** Starts and returns; follow "setup.changed". Calling it again while running changes nothing. */
	"setup.install": { in: Record<string, never>; out: SetupStatus };
	"setup.cancel": { in: Record<string, never>; out: SetupStatus };
	/** Deletes the private environment. Boxes and history stay. */
	"setup.remove": { in: Record<string, never>; out: SetupStatus };

	// board
	"board.get": { in: { scope: BoardScope }; out: Board | null };
	/** Say anything: a new picture, or a change to the one shown. Returns at once, in most cases
	 * with phase "thinking". A newer ask in the same scope replaces a running one. */
	"board.ask": { in: { scope: BoardScope; text: string; source: AskSource; /** Selected lesson text it refers to. */ about?: string; /** Skip the graph and plan again. */ fresh?: boolean }; out: Board };
	/** Put a box up directly. No model call. */
	"board.show": { in: { scope: BoardScope; steps: { box: string; params?: Params; caption?: string }[]; title?: string; source?: AskSource }; out: Board };
	/** The final state of a step, as shown last. */
	"board.still": { in: { boardId: string; stepId: string }; out: { still: number; jpeg: string } };
	/** Slider drag. Latest wins: an overtaken call gets `overtaken`. Changes nothing saved. */
	"board.frame": { in: { boardId: string; stepId: string; params: Params; width?: number }; out: { jpeg: string; params: Params; ms: number } | { overtaken: true } };
	/** Slider let go: store the params, refresh the still, queue the video. */
	"board.set": { in: { boardId: string; stepId: string; params: Params }; out: Board };
	/** Queue a video again, for example in "good" quality. */
	"board.render": { in: { boardId: string; stepId: string; quality?: Quality }; out: Board };
	/** The finished MP4 (H.264, plays in a <video> through a Blob URL). null = not ready. */
	"board.video": { in: { boardId: string; stepId: string }; out: { mp4: string; seconds: number; params: Params } | null };
	/** Keep or reject: evidence for the next plan. null takes it back. */
	"board.judge": { in: { boardId: string; verdict: "kept" | "rejected" | null }; out: Board };
	/** Use, drop or start the box being written for this board. */
	"board.author": { in: { boardId: string; action: "accept" | "cancel" | "start" }; out: Board };
	"board.history": { in: { scope?: BoardScope; limit?: number }; out: { boards: BoardSummary[] } };
	/** Bring an old board back into a scope. */
	"board.open": { in: { boardId: string; scope: BoardScope }; out: Board };
	"board.delete": { in: { boardId: string }; out: { ok: true } };
	"board.boxes": { in: Record<string, never>; out: { boxes: BoxInfo[] } };
	/** Gallery picture: the box drawn once with its `example` (words in our language), about 320 px wide. Cache it on disk
	 * (it only changes with the engine or the box). The frontend asks for one at a time, for cards
	 * on screen, and shows a plain glyph when this fails. */
	"board.thumb": { in: { box: string }; out: { jpeg: string } };
	/** Only boxes with origin "user". */
	"board.removeBox": { in: { box: string }; out: { ok: true } };
	"board.graph": { in: Record<string, never>; out: Graph };
	/** Removing a node removes its edges. */
	"board.prune": { in: { nodes?: string[]; edges?: string[] }; out: Graph };

	// context
	"context.list": { in: Record<string, never>; out: { packs: Pack[] } };
	/** Without `id` a new pack (off). Editing remakes the digest in the background if it is on. */
	"context.save": { in: { id?: string; pack: PackInput }; out: Pack };
	"context.delete": { in: { id: string }; out: { ok: true } };
	/** `chatId`: the open session, so that a briefing can start there (O3). */
	"context.toggle": { in: { id: string; on: boolean; chatId?: string }; out: Pack };
	"context.redigest": { in: { id: string }; out: Pack };
	"context.testFolder": { in: { folder: string }; out: FolderCheck };
	/** Vaults known to an Obsidian installed on this computer. Empty when there is none. */
	"context.vaults": { in: Record<string, never>; out: { vaults: { name: string; folder: string }[] } };
	/** Read, or with `make` start (again). Follow "briefing.changed". */
	"context.briefing": { in: { chatId: string; make?: boolean }; out: Briefing };

	// byproduct
	"byproduct.get": { in: { chatId: string }; out: ByproductState };
	"byproduct.wishes": { in: { wishes?: Partial<Wishes> }; out: Wishes };
	/** The learner looked: "new" becomes "seen". */
	"byproduct.seen": { in: { chatId: string }; out: ByproductState };
	/** pin / unpin / dismiss / restore. */
	"byproduct.mark": { in: { chatId: string; itemId: string; as: "pinned" | "seen" | "dismissed" }; out: ByproductState };
	"byproduct.save": { in: { chatId: string; itemId: string; to: SaveTarget }; out: ByproductItem };
	/** Pinned items of all sessions, newest first. */
	"byproduct.pinned": { in: { limit?: number }; out: { items: ByproductItem[] } };
	/** "Look now": one pass asked for by the learner. Returns at once. */
	"byproduct.run": { in: { chatId: string }; out: ByproductState };

	// MindsetForest
	"forest.status": { in: Record<string, never>; out: ForestStatus };
	/** The key goes in and never comes back out. */
	"forest.saveKey": { in: { key: string; endpoint?: string }; out: ForestStatus };
	"forest.clearKey": { in: Record<string, never>; out: ForestStatus };
	"forest.test": { in: Record<string, never>; out: ForestStatus };
	/** For picking sources by hand; the tutor uses the tools. */
	"forest.search": { in: { question: string; tag?: string; limit?: number }; out: { notes: ForestNote[] } };
}
export type OpName = keyof Ops;
export type OpIn<K extends OpName> = Ops[K]["in"];
export type OpOut<K extends OpName> = Ops[K]["out"];

/** What really travels back: a value, or a Problem that api.ts throws. */
export type Envelope<T> = { ok: true; value: T } | { ok: false; problem: Problem };

// ------------------------------------------------------------------ live topics
/** `ctx.events.emit(topic, payload)`. Hints: re-read with the named op, also after `onResync`. */
export interface Topics {
	/** -> board.get(scope); then board.still / board.video for steps whose `still` or video changed. */
	"board.changed": { scope: BoardScope; boardId: string; revision: number; phase: BoardPhase };
	/** -> board.boxes / board.graph. */
	"board.library": { reason: "box-added" | "box-removed" | "graph" };
	/** Carries the whole status; it is small. */
	"setup.changed": SetupStatus;
	/** -> context.list */
	"context.changed": { packId?: string; anyOn: boolean };
	/** -> context.briefing(chatId) */
	"briefing.changed": { chatId: string; state: Briefing["state"] };
	/** -> byproduct.get(chatId). Update a number, nothing else: no toast, no sound (O5). */
	"byproduct.changed": { chatId: string; fresh: number; working: boolean };
	/** -> forest.status */
	"forest.changed": { hasKey: boolean };
	/** -> settings.get */
	"settings.changed": { lang: Lang };
}
export type TopicName = keyof Topics;

// ------------------------------------------------------------------ tutor tools
export const TOOL = {
	show: "show_on_board",
	lookup: "context_lookup",
	search: "archive_search",
	read: "archive_read",
	save: "archive_save",
} as const;
export type ToolName = (typeof TOOL)[keyof typeof TOOL];

export interface ToolInputs {
	show_on_board: { request: string; about?: string };
	context_lookup: { query: string };
	archive_search: { question: string; tag?: string; limit?: number };
	archive_read: { id: string };
	archive_save: { title: string; text: string; tags?: string[] };
}
/** AgentToolResult.details, read by the frontend renderer as `tool.output`. A tool that could
 * not do its work still returns details with a `problem`, and says so to the model in its text. */
export interface ToolDetails {
	/** A card: title, say, and a button that opens the board. The picture itself comes from board.get. */
	show_on_board: { boardId?: string; scope: BoardScope; title: string; say: string; boxes: { box: string; caption: string }[]; problem?: Problem };
	context_lookup: { query: string; hits: { title: string; from: string; excerpt: string }[]; problem?: Problem };
	archive_search: { question: string; notes: ForestNote[]; problem?: Problem };
	archive_read: { id: string; title: string; tags: string[]; chars: number; problem?: Problem };
	archive_save: { id?: string; title: string; duplicate?: boolean; problem?: Problem };
}
