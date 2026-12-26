import type { Anchor, AskSource, Board, BoardScope, Digest, ForestNote, OpIn, OpName, OpOut } from "../shared/types.ts";
import type { Services } from "./services/index.ts";

/** Input arrives from the page as unchecked JSON: `input` is an object, its fields are only
 * promised by the type. Check what you use (see input.ts). Throw `s.problem(...)` for expected
 * failures; anything else is logged and reported as "internal". */
export type Handler<K extends OpName> = (input: OpIn<K>) => OpOut<K> | Promise<OpOut<K>>;
/** Every op whose name starts with `<P>.`: a missing or misspelt one does not compile. */
export type OpsOf<P extends string> = { [K in OpName as K extends `${P}.${string}` ? K : never]: Handler<K> };

/** The one way main.ts starts a part of the backend. `activate` should be quick: start slow
 * work in the background and report it with topics. */
export interface BackendModule<P extends string, Api> {
	activate(s: Services): Running<P, Api> | Promise<Running<P, Api>>;
}
export interface Running<P extends string, Api> {
	ops: OpsOf<P>;
	/** What the other modules may use, through `s.peers`. */
	api: Api;
	/** Stop processes, timers and tasks. Awaited on disable; s.signal is already aborted. */
	dispose?(): void | Promise<void>;
}

export interface ForestApi {
	/** A key is saved. */
	ready(): boolean;
	/** Splits a question into words, searches, merges and ranks. */
	search(question: string, options?: { tag?: string; limit?: number; signal?: AbortSignal }): Promise<ForestNote[]>;
	read(id: string, signal?: AbortSignal): Promise<{ id: string; title: string; text: string; tags: string[] }>;
	/** The owner's description of themselves. */
	profile(signal?: AbortSignal): Promise<{ notes: string; lenses: string; season: string }>;
	save(note: { title: string; text: string; tags?: string[] }): Promise<{ id: string; duplicate?: boolean }>;
}
export interface ContextApi {
	/** Packs that are on and have a digest. Synchronous: planners read it on the hot path. */
	active(): { id: string; name: string; digest: Digest }[];
	/** The anchors of all active packs, with ids made unique across packs. */
	anchors(): Anchor[];
	/** Write a note into the folder from Settings.obsidian. `where` is a path to show. */
	saveToVault(note: { title: string; markdown: string }): Promise<{ where: string }>;
}
export interface BoardApi {
	/** Same as the op `board.ask`. */
	ask(request: { scope: BoardScope; text: string; source: AskSource; about?: string }): Promise<Board>;
	/** New boxes written today by themselves. */
	authored(): { today: number; limit: number };
}
/** Nobody asks the byproduct module for anything. */
export type ByproductApi = Record<string, never>;

export interface Peers { forest: ForestApi; context: ContextApi; byproduct: ByproductApi; board: BoardApi }
