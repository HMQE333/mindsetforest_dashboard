import type { Control, Compare, Params, Plan, Theme, View } from "../../src/shared/types.ts";

/** A board that stands already: what a planner would have answered for it. `mode`, `also` and the like are filled in. */
export interface Prior {
	/** The words it was asked for with. */
	asked: string;
	title: string; say: string; concept: string; fit?: Plan["fit"];
	steps: { box: string; params: Params; caption: string; look?: string; controls?: Control[]; compare?: Compare; means?: Record<string, string> }[];
}
/** One case of an exam: an entry of `cases` in <folder>/cases.ts. */
export interface Case {
	id: string;
	lang: "pl" | "en";
	/** voice, typed: said to the board. passage: a marked passage and "Show this on the board". tutor: the tutor calls its tool. now: "Show what we are talking about now". */
	source: "voice" | "typed" | "passage" | "tutor" | "now";
	/** What is said, verbatim; with "tutor" the request it writes. With "passage" and "now" the app sends words of its own, and this is not sent. */
	ask: string;
	/** A file in <folder>/lessons. */
	lesson?: string;
	/** The marked passage; with "tutor" the passage that it names. */
	passage?: string;
	/** A string only describes it: then <folder>/priors/<id>.json holds the board. */
	prior?: Prior | string;
	/** A file in <folder>/profiles: what the learner wants and knows. */
	profile?: string;
	/** For whoever writes and marks the exam. Never sent. */
	contrast?: boolean;
	expect?: unknown;
	/** What the page looks like. Absent: the narrow panel, as it opens; for the tutor the wide card in the lesson. */
	view?: View;
	theme?: Theme;
}
/** All that the harness may know of a case. Any other field, whoever added it, is for whoever marks the exam. */
export const SENT = ["id", "lang", "source", "ask", "lesson", "passage", "prior", "profile", "view", "theme"] as const;
export type Sent = Pick<Case, (typeof SENT)[number]>;
