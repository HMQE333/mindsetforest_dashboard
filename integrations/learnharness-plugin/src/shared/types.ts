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
export const MAX_CONTROLS = 3; // sliders a plan puts in front; the rest fold away
export const MAX_CONTROL_LABEL = 28; // characters; a unit has at most 12
export const MAX_VERSIONS = 20; // of one board; kept ones and the one shown are never dropped
export const MAX_ANALOGIES = 3; // in one briefing; none is a normal answer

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
	/** The raw technical text (a provider's English error), for a folded "details" line. Never a secret. */
	detail?: string;
	/** Where the UI should offer to go. */
	goTo?: "setup" | "models" | "forest" | "context" | "byproduct"
		| "obsidian"; // this plugin's settings, at "where finds are saved"
}

// ------------------------------------------------------------------ how a picture is framed
/** "wide" 16:9 for the lesson card, a big window and full screen; "compact" 6:5 with larger words and
 * parts one under another, for the side panel. Sizes and the rule that picks one: picture.ts. */
export type View = "wide" | "compact";
/** The palette of a picture: "light" on a light page. Absent = "dark". */
export type Theme = "dark" | "light";

// ------------------------------------------------------------------ boxes (engine contract)
/** A label may name text parameters: "{in_name} per step" reads "coffee per step". See labelOf in picture.ts. */
interface ParamBase { label: Bilingual; /** Drawn only when these parameters have one of these values: `{marks: ["mean", "both"]}`. */ used_when?: Record<string, ParamValue[]> }
export type Param =
	| (ParamBase & { type: "number" | "int"; min: number; max: number; step: number; default: number; /** The range is there for true values in any unit: a slider spans a few times the value it starts from, not min to max. */ wide?: boolean })
	| (ParamBase & { type: "choice"; options: string[]; default: string })
	| (ParamBase & { type: "text"; max: number; default: string })
	| (ParamBase & { type: "list"; item: "text" | "number"; minItems: number; maxItems: number; /** Characters each text may have without being cut. Absent = 80. */ max?: number; default: string[] | number[] })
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
	/** "pack": of an extra pack in engine/packs, with a licence of its own; only a personal build has any. */
	origin: "builtin" | "pack" | "user";
	/** Only of a pack: its name, the words of the example in Polish, and what its choices are called. */
	pack?: string; example_pl?: Params; option_names?: Record<string, Bilingual>;
	/** And whose work it is adapted from, shown wherever the box is. */
	credit?: { author: string; work: string; url: string; licence: string; licence_url?: string };
	// The rest is required of every built-in box and every new one. It is optional here only because
	// boxes and boards saved before it existed do not have it.
	/** What the fixed parts of the picture claim whatever the words are: "always shows the sum of both
	 * waves". A planner must not use the box where this would be false. English at most 110 characters. */
	always?: Bilingual;
	/** For the planner: where in the numbers the behaviour changes. "gain x delay: under 0.4 calm, about 1 overshoots". */
	regime?: string;
	/** What `facts` returns for this box, 1 to 6 of them. */
	facts?: Record<string, FactSpec>;
	/** Parameters, 0 to 3, worth moving first when a plan names no controls. */
	main?: string[];
	/** Parameters whose other value this box can show as a ghost in the same picture. A comparison that
	 * differs only in these is a ghost, any other one is two halves: compareMode in picture.ts. */
	ghost?: string[];
	/** Of a box that a model wrote: what its parts do to each other (["hand", "moves", "door"]), measured on its film, or why nothing touches. */
	links?: string | string[][];
}

/** null = the thing does not happen ("time until it settles" of a loop that never does). */
export type FactValue = number | string | boolean | null;
export interface FactSpec {
	label: Bilingual;
	unit?: string;
	/** Outside these the picture misleads, whatever it is about; the row then carries `why` as a warning. */
	min?: number; max?: number; is?: boolean;
	/** English, for the planner: what is wrong and which number to move. */
	why?: string;
}
/** Numbers of the final picture for one set of parameters, computed by the box, not read off by a model. */
export interface FactRow {
	/** Things that stand side by side in the wide view stand one under the other in the narrow one. */
	turned?: boolean; params: Params; facts: Record<string, FactValue>; /** English, for the model. Empty = fine. */ warnings: string[]; /** Only when asked with `words`: texts that a drawing cuts in either view, English, naming the parameter and what is seen. */ cuts?: string[]; /** Only when asked with `course`, for pictures with curves: at most 4. */ course?: Course[]; /** Only when asked with `words`, for a box that a model wrote: what is drawn besides the words. */ drawn?: Drawn[]; /** One sentence about this very picture, built from what is switched on in it. */ says?: Record<Lang, string>; /** Only when asked with `words`: every word of the last picture as the eye meets it. */ texts?: DrawnWord[]; /** The same for names alone, where the box knows what each stands for: its color there, or "empty outline". */ tints?: { name: string; color: string }[]; /** With `words`, for a box that a model wrote: where each moving part goes, in % of the picture from the left and from below. */ moves?: { part: string; from: [number, number]; middle: [number, number]; to: [number, number]; seconds: [number, number] }[]; /** And which parts were declared to touch, and measured. */ touching?: { parts: string[]; seconds: [number, number] }[] }
/** Its own color, and that of the drawn thing it names (the swatch of a key, the box it stands in); % from the left and from below. `gone`: that thing is an empty outline. */
export interface DrawnWord { text: string; color: string; beside?: string; at?: [number, number]; gone?: boolean }
/** Things of one color and size in a picture: % of its width and height, and how many there are. */
export interface Drawn { color: string; w: number; h: number; at: string; n: number }
/** What one curve of the final picture does from its first point to its last. */
export interface Course { name: string; /** Name of the axis it runs along. */ x?: string; first: number; middle: number; last: number; highest: number; highest_at: number; lowest: number; lowest_at: number }

/** The same box again, one or two parameters different. The step's own params are "this", `params` is
 * laid over them for "that". Names stand in the picture, at most 24 characters each. */
export interface Compare {
	params: Params;
	/** Of the step itself: "z tarciem". */
	name: string;
	/** Of the other one: "bez tarcia". */
	other: string;
	/** Two halves only: "name" stands left, or on top. Absent: the other one does, as "before" stands before "now". */
	first?: "name";
}

export type Quality = "draft" | "good";
export type EngineRequest = { id: number } & (
	| { op: "catalog" }
	/** `view` is "wide" when absent. `width` in pixels of the whole picture; the height follows the view. */
	| { op: "frame"; box: string; params: Params; width: number; view?: View; compare?: Compare; theme?: Theme; /** How numbers are written: "109 200", "12,5". */ lang?: Lang }
	| { op: "render"; box: string; params: Params; quality: Quality; out: string; view?: View; compare?: Compare; theme?: Theme; lang?: Lang }
	/** A film as one picture to look at: `moments` of it (2 to 7, 3 when absent), out of the file `film` or of a draft made for it. `ends`: also the main slider at both ends, and the narrow view. */
	| { op: "sheet"; box: string; params: Params; film?: string; moments?: number; ends?: boolean; view?: View; compare?: Compare; theme?: Theme; lang?: Lang }
	/** One row per entry of `params`, in order. No drawing: a few milliseconds each. */
	| { op: "facts"; box: string; params: Params[]; /** Also lay the picture out in both views and tell which texts it cuts (FactRow.cuts). For a plan, not for a slider. */ words?: boolean; /** Also tell what each curve does (FactRow.course). */ course?: boolean; lang?: Lang }
	/** Draws the example and the extremes in both views. */
	| { op: "check"; source: string }
	| { op: "reload" }
);
/** No id and no reply of its own: the request `target` answers `{ok: false, cancelled: true}` within
 * about 100 ms, running or still waiting. Unknown and finished targets are ignored. */
export interface EngineCancel { op: "cancel"; target: number }
export interface EngineReady { ready: true; manim: string; boxes: number }
export interface EngineResults {
	catalog: { boxes: Manifest[]; /** Files that were left out, and why: English, for the log. */ problems?: Record<string, string> };
	frame: { jpeg: string; params: Params; ms: number; width?: number; height?: number };
	render: { path: string; seconds: number; ms: number; width?: number; height?: number };
	sheet: { jpeg: string; width: number; height: number; moments: { at?: number; what: string }[]; ms: number };
	facts: { rows: FactRow[] };
	/** `table`: the example, then each number alone at its lowest and at its highest. For the truth round. */
	check: { manifest: Manifest; jpeg: string; table?: FactRow[]; /** Every text in the last frame of the example. */ texts?: string[]; /** Its film as one picture, with `ends`: see the op "sheet". */ sheet?: string; /** The same film in the narrow view. */ narrow?: string };
	reload: { boxes?: number };
}
export type CheckStage = "fence" | "load" | "facts" | "frame" | "render";
export type EngineReply<K extends keyof EngineResults = keyof EngineResults> =
	| ({ id: number; ok: true } & EngineResults[K])
	| { id: number; ok: false; error: string; stage?: CheckStage; cancelled?: true };

// ------------------------------------------------------------------ board
/** A slider in the words of the subject: "kawa na godzinę", "mg". In the language of the request. */
export interface Control { param: string; label: string; unit?: string }
export interface PlanStep {
	box: string; params: Params; caption: string;
	/** 1 to MAX_CONTROLS, in the order to show. Absent: the box's `main`. */
	controls?: Control[];
	compare?: Compare;
	/** One sentence that sends the eye to a thing in this very picture. It belongs to the picture and leaves with it, so nothing of the answer is in it. Absent in older records. */
	look?: string;
	/** Shorter words for the compact view, where the long ones would be cut; the wide one keeps them. See paramsFor in picture.ts. */
	short?: ShortWords;
}
/** `as` stands in the compact view for as long as the parameter is still `of`. */
export type ShortWords = Record<string, { of: ParamValue; as: ParamValue }>;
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
/** Where the tutor draws while the learner has a picture of their own on the session's board. */
export const tutorScope = (chatId: string): BoardScope => `${chatId}.tutor`;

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
	/** Changes with every new final state, 0 = none yet. One number for both views: `board.still` draws
	 * the view you ask for when it is not there yet. */
	still: number;
	/** One film per view, made only for a view somebody looks at. */
	films: Record<View, Film>;
	/** The same box, still on the board in the version before this one, had other values: "compare with before" works. */
	comparable?: boolean;
	/** Who asked for `compare`: the plan, or the learner with "compare with before". */
	comparedBy?: "plan" | "learner";
	/** Facts of this final state, for the tutor and for tests. */
	facts?: Record<string, FactValue>;
}
export interface Film {
	state: "none" | "queued" | "rendering" | "ready" | "failed";
	/** What this film shows. Compare with the step's `params` and `compare` to know that it is out of date. */
	params?: Params;
	compare?: Compare;
	short?: ShortWords;
	seconds?: number;
	error?: string;
}
/** A new box being written in the background because nothing fitted. */
export interface AuthorJob {
	missing: string;
	state: "waiting" /* others are written first */ | "writing" | "checking" | "repairing" | "ready" | "failed" | "cancelled";
	/** 1..4: the first try and up to three repairs. */
	attempt: number;
	/** A model has looked at the finished drawing, moment by moment and beside the old one, and found nothing wrong in it. */
	seen?: true;
	/** "ready", and it stands on the board already: it took the place of a picture that only came close. That one is one step back. */
	shown?: true;
	/** Set when ready: offer it. The backend swaps by itself when nobody has touched the picture that only came close, the new one was `seen`, and nothing is in `doubt`. */
	box?: Manifest;
	/** The setting that answers the learner's question, its second case, and what to watch. */
	params?: Params;
	compare?: Compare;
	caption?: string;
	/** The language of the lesson or the setting, in which its words are written, whatever language the request came in. Absent in older records. */
	lang?: Lang;
	/** The words beside the new picture, and the request they answer: another request for the same idea keeps its own answer. */
	say?: string;
	asked?: string;
	/** What was said beside the old picture when `say` was made of it: those words stay, and only sentences that spoke of the old picture change. */
	over?: string;
	/** What to look at in the new picture, by its author: the `look` of its step. */
	point?: string;
	/** Places of the pictures on the board that it stands in for; the others stay beside it. Absent: the first, and those that are only words. */
	instead?: number[];
	/** It denies something that the checked words say, so it never takes the place by itself. One sentence for the learner on what, or "". */
	differs?: string;
	/** Set when anything is left in doubt: nobody saw it moment by moment, something in it may not be so, or the old picture answers as well. Then it never takes the place by itself. One sentence for the learner on what, or "". */
	doubt?: string;
	error?: string;
}
export interface Board {
	id: string;
	scope: BoardScope;
	/** Grows with every change; drop anything older than what you show. */
	revision: number;
	phase: BoardPhase;
	/** What the learner said last. While "thinking" about a change it is the new words; the title, say and
	 * steps are still those of the picture shown, and the sliders stay usable. */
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
	/** Of the version shown. */
	verdict?: "kept" | "rejected";
	problem?: Problem;
	/** While "thinking": when it began. Show the seconds after 5, and `nearby` after 15. */
	since?: Iso;
	/** While "thinking": up to 2 boxes that fit by words and past use, to put up at once with board.show. Often empty. */
	nearby?: { box: string; title: Bilingual }[];
	/** Every change by words or slider is a new version; nothing shown is lost. Absent = 1. */
	version?: number;
	/** There is something to go back to (board.back) or forward to again (board.forward). */
	back?: boolean;
	forward?: boolean;
	/** A slider was moved after `say` and the captions were written: show them as "about the first setting". */
	moved?: boolean;
	/** Milliseconds from the ask; absent until reached. For O7. */
	timing: { plan?: number; firstFrame?: number; video?: number };
	createdAt: Iso;
	updatedAt: Iso;
}
export interface BoardSummary {
	id: string; scope: BoardScope; title: string; concept: string; asked: string;
	boxes: string[]; verdict?: Board["verdict"]; updatedAt: Iso;
	/** For a thumbnail through board.still: the first step that has a picture. */
	stepId?: string; still?: number;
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
	step?: "find-python" | "download-python" | "create-env" | "install-packages" | "download-gl" | "check-draw";
	/** 0..1 when known. */
	progress?: number;
	python?: { path: string; version: string; origin: "private" | "chosen" };
	manim?: string;
	boxes?: number;
	/** The last lines of the installer, without paths to secrets. */
	log: string[];
	problem?: Problem;
	/** Drawing without a graphics driver, Windows only. "offered" only after the check found no OpenGL 3.3:
	 * show the size, the two sources and a button; nothing is fetched without that click ("setup.softwareGl"). */
	softwareGl?: { state: "offered" | "on"; megabytes: number; from: string[] };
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
	/** Part of the known thing -> part of the new one. `link`: what the two do alike, 1 to 3 words; it
	 * becomes the `links` of analogy_bridge. */
	maps: { known: string; fresh: string; link?: string }[];
	text: string;
	/** Where it stops being true, and what is true there instead. Required, at most 240 characters. */
	breaks: string;
}
export interface Briefing {
	chatId: string;
	state: "none" | "making" | "ready" | "failed";
	/** Why this lesson matters for the learner's own goal. */
	why?: string;
	analogies: Analogy[]; // 0..MAX_ANALOGIES when ready, best first; `why` can be missing too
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
	/** What an hour of lesson costs with these wishes, roughly, for the line beside the switch. */
	hourly?: { passes: number; tokens: number };
	/** Vaults of the contexts, to offer "save to <name>" while none is chosen in settings. */
	vaults?: { name: string; folder: string }[];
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
		/** Which of the app's models plans the pictures and reads their words, unless one is chosen for "planner":
		 * "better" = Strong, "faster" = Cheap, helped by Strong when its picture only half fits. */
		pictures: "better" | "faster";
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
	/** A model that will not work well as it is set up, for example with a context that is too small. */
	modelNotes?: Partial<Record<ModelUse, Problem>>;
	/** New boxes written today without being asked for, and the most a day allows. */
	authored?: { today: number; limit: number };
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
	/** The learner clicked "draw without a graphics driver": fetch it, keep it, check again. Returns at once. */
	"setup.softwareGl": { in: Record<string, never>; out: SetupStatus };
	/** Deletes the private environment. Boxes and history stay. */
	"setup.remove": { in: Record<string, never>; out: SetupStatus };

	// board. `view` everywhere: what the caller can show now, "wide" when absent. It decides which films are made.
	/** "I am looking at this in this view." A finished board that lacks a still or a film in it gets them
	 * made (interrupted boards recover here); a failed film is not tried again. */
	"board.get": { in: { scope: BoardScope; view?: View; /** What the page looks like now. Remembered for all pictures until the next board.get that names one. */ theme?: Theme }; out: Board | null };
	/** Say anything: a new picture, or a change to the one shown. Returns at once, in most cases
	 * with phase "thinking". A newer ask in the same scope replaces a running one. */
	"board.ask": { in: { scope: BoardScope; text: string; source: AskSource; /** Selected lesson text it refers to. */ about?: string; /** Skip the graph and plan again. */ fresh?: boolean; view?: View }; out: Board };
	/** Stop thinking or drawing. The picture shown before stays as it was, with no problem set. */
	"board.cancel": { in: { scope: BoardScope }; out: Board | null };
	/** Put a box up directly. No model call. */
	"board.show": { in: { scope: BoardScope; steps: { box: string; params?: Params; caption?: string }[]; title?: string; source?: AskSource; view?: View }; out: Board };
	/** The final state of a step, as shown last. */
	"board.still": { in: { boardId: string; stepId: string; view?: View }; out: { still: number; jpeg: string } };
	/** Slider drag. Latest wins: an overtaken call gets `overtaken`. Changes nothing saved. */
	"board.frame": { in: { boardId: string; stepId: string; params: Params; width?: number; view?: View }; out: { jpeg: string; params: Params; ms: number } | { overtaken: true } };
	/** Slider let go: a new version with these params, a new still, a new film. */
	"board.set": { in: { boardId: string; stepId: string; params: Params; view?: View }; out: Board };
	/** The version before, or the board this one took the place of; and forward again. The answer can be another board. */
	"board.back": { in: { boardId: string; view?: View }; out: Board };
	"board.forward": { in: { boardId: string; view?: View }; out: Board };
	/** "Compare with before", and off again. Changes how the version shown is drawn, not the version. */
	"board.compare": { in: { boardId: string; stepId: string; with: "before" | "nothing"; view?: View }; out: Board };
	/** Queue a film again, for example in "good" quality. */
	"board.render": { in: { boardId: string; stepId: string; quality?: Quality; view?: View }; out: Board };
	/** The finished MP4 (H.264, plays in a <video> through a Blob URL). null = not ready. */
	"board.video": { in: { boardId: string; stepId: string; view?: View }; out: { mp4: string; seconds: number; params: Params } | null };
	/** Keep or reject: evidence for the next plan. null takes it back. */
	"board.judge": { in: { boardId: string; verdict: "kept" | "rejected" | null }; out: Board };
	/** Use, drop or start the box being written for this board. */
	"board.author": { in: { boardId: string; action: "accept" | "cancel" | "start" }; out: Board };
	/** Kept ones first, then newest. `query` searches titles, words asked and concepts, whatever the accents. */
	"board.history": { in: { scope?: BoardScope; limit?: number; offset?: number; query?: string }; out: { boards: BoardSummary[]; /** How many match in all. */ total?: number } };
	/** Bring an old board back into a scope. */
	"board.open": { in: { boardId: string; scope: BoardScope; view?: View }; out: Board };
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
	/** `vault`: one of ByproductState.vaults; it is stored as the choice in settings, then the find is saved. */
	"byproduct.save": { in: { chatId: string; itemId: string; to: SaveTarget; vault?: string }; out: ByproductItem };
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
	/** -> board.get(scope); then board.still / board.video for steps whose `still` or film changed. */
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
	show_on_board: { boardId?: string; scope: BoardScope; title: string; say: string; boxes: { box: string; caption: string; look?: string }[]; problem?: Problem };
	context_lookup: { query: string; hits: { title: string; from: string; excerpt: string }[]; problem?: Problem };
	archive_search: { question: string; notes: ForestNote[]; problem?: Problem };
	archive_read: { id: string; title: string; tags: string[]; chars: number; problem?: Problem };
	archive_save: { id?: string; title: string; duplicate?: boolean; problem?: Problem };
}
