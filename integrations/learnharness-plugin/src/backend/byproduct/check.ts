/** What the model hands in is checked here: the quote must stand in the lesson, the kind must have
 * been asked for, the anchor must exist, and it must not be something already collected. */
import type { ByproductItem, WishKind } from "../../shared/types.ts";
import type { Aliases } from "../context/briefing.ts";
import { likeness } from "../forest/words.ts";
import { isObject } from "../input.ts";
import { looksLikeCredential } from "../services/redact.ts";
import { MAX_PER_PASS } from "./prompt.ts";

/** Compare as a reader would: marks of emphasis, kinds of quotes and dashes, and spaces do not count. */
const read = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`~#>]+/g, "")
	.replace(/[„”“«»‟]/g, '"').replace(/[‘’‚‛]/g, "'").replace(/[‐-―−]/g, "-").replace(/\s+/g, " ").trim();
export function occurs(quote: string, passage: string): boolean {
	const q = read(quote).replace(/^["'\s]+|["'\s.…]+$/g, "");
	return q.length >= 12 && q.split(" ").length >= 3 && read(passage).includes(q);
}

export type Draft = Pick<ByproductItem, "kind" | "title" | "body" | "quote" | "anchorId" | "anchorName">;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const same = (a: Pick<Draft, "title" | "body">, b: Pick<Draft, "title" | "body">) =>
	likeness(`${a.title} ${a.body}`, `${b.title} ${b.body}`) >= 0.6 || likeness(a.title, b.title) >= 0.8;

/** The usable items, and why the others were refused, in words the model can act on. */
export function checkItems(result: unknown, by: { passage: string; kinds: WishKind[]; known: Aliases; earlier: Pick<ByproductItem, "title" | "body">[] }): { items: Draft[]; faults: string[] } {
	const items: Draft[] = [], faults: string[] = [];
	for (const raw of isObject(result) && Array.isArray(result.items) ? result.items : []) {
		if (!isObject(raw)) continue;
		const title = text(raw.title, 160).replace(/\s+/g, " "), body = text(raw.body, 1600), quote = text(raw.quote, 400).replace(/\s+/g, " ");
		const kind = by.kinds.find((k) => k === raw.kind), key = text(raw.known, 20).toUpperCase().replace(/^(?:""|NONE|-)$/, ""), anchor = by.known.get(key);
		const refuse = (why: string) => { faults.push(`"${title || "?"}": ${why}`); };
		if (!title || body.length < 40) { refuse("title or body is missing."); continue; }
		if (!kind) { refuse(`the learner did not ask for the kind "${String(raw.kind)}".`); continue; }
		if (!occurs(quote, by.passage)) { refuse("the quote is not in the passage. Copy it letter for letter."); continue; }
		if (key && !anchor) { refuse(`"${key}" is not on the list of things the learner holds.`); continue; }
		if (looksLikeCredential({ text: `${title}\n${body}` })) continue;
		const draft: Draft = { kind, title, body, quote, ...(anchor ? { anchorId: anchor.id, anchorName: anchor.name } : {}) };
		if (by.earlier.some((e) => same(e, draft)) || items.some((e) => same(e, draft))) continue; // said already: silence is right, not another try
		if (items.length < MAX_PER_PASS) items.push(draft);
	}
	return { items, faults };
}
