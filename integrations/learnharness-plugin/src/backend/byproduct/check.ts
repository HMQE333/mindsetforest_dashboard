/** What the model hands in is checked here: the quote must stand in the lesson, the kind must have
 * been asked for, the anchor must exist, a mnemonic must unpack into facts of the lesson, a memory
 * palace needs a free spot, and it must not be something already collected. */
import type { ByproductItem, WishKind } from "../../shared/types.ts";
import type { Aliases } from "../context/briefing.ts";
import { flat, holds, likeness, sharedWords, wordsOf } from "../forest/words.ts";
import { isObject } from "../input.ts";
import { looksLikeCredential } from "../services/redact.ts";
import { MAX_PER_PASS } from "./prompt.ts";

/** Compare as a reader would: marks of emphasis, kinds of quotes and dashes, and spaces do not count. */
const read = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`~#>]+/g, "")
	.replace(/[„”“«»‟]/g, '"').replace(/[‘’‚‛]/g, "'").replace(/[‐-―−]/g, "-").replace(/\s+/g, " ").trim();
const count = (text: string) => text.split(/\s+/).filter(Boolean).length;
export function occurs(quote: string, passage: string): boolean {
	const q = read(quote).replace(/^["'\s]+|["'\s.…]+$/g, "");
	return q.length >= 12 && count(q) >= 4 && read(passage).includes(q);
}

export type Draft = Pick<ByproductItem, "kind" | "title" | "body" | "quote" | "anchorId" | "anchorName">;
/** An item, and for a memory palace the spot it takes. */
export interface Checked { item: Draft; place?: string }
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const same = (a: Pick<Draft, "title" | "body">, b: Pick<Draft, "title" | "body">) =>
	likeness(`${a.title} ${a.body}`, `${b.title} ${b.body}`) >= 0.6 || likeness(a.title, b.title) >= 0.8;

/** Fewer words than these cannot hold what the kind promises. The learner's own wish may ask for one sentence. */
const LEAST: Partial<Record<WishKind, number>> = { custom: 6, mnemonic: 12, question: 15 };
/** Why this is not a mnemonic for this lesson. Whether the phrase is good, no code can tell; whether it stands
 * for something, and for one thing at a time, it can. */
function mnemonicFault(raw: Record<string, unknown>, said: string, passage: string): string | undefined {
	const parts = (Array.isArray(raw.unpack) ? raw.unpack : []).flatMap((u) => (isObject(u) && flat(text(u.part, 80)).trim() && flat(text(u.means, 200)).trim() ? [{ part: flat(text(u.part, 80)), means: text(u.means, 200) }] : []));
	if (parts.length < 2) return 'a mnemonic needs "unpack": every part of the phrase and the fact it stands for.';
	if (text(raw.alone, 400).length < 10) return 'say under "alone" what the phrase claims when read by itself; if that is not true, drop the item.';
	const seen = new Map<string, string>();
	for (const { part, means } of parts) {
		const shown = part.trim(), words = wordsOf(means);
		if (!said.includes(part)) return `the part "${shown}" is not in the title or the body.`;
		if (!(words.length ? words.some((w) => holds(passage, w)) : passage.includes(flat(means)))) return `"${means}" is not in the passage: a mnemonic carries what was taught.`;
		if (seen.has(part) && seen.get(part) !== flat(means)) return `"${shown}" stands for two different things; nobody can tell which one is meant.`;
		seen.set(part, flat(means));
	}
	return undefined;
}
/** The body of a memory palace starts with its spot. */
export const spotOf = (body: string): string => body.split(/[.,:;!?\n]/)[0]!.trim().slice(0, 60);
/** Two names of one spot: "lustro w przedpokoju" and "przedpokój, lustro". "Kitchen table" and "kitchen window" are two spots. */
export function sameSpot(a: string, b: string): boolean {
	const x = wordsOf(a), y = wordsOf(b);
	return flat(a) === flat(b) || (x.length > 0 && x.length === y.length && x.every((w) => holds(flat(b), w)));
}

/** The usable items, and why the others were refused, in words the model can act on. */
export function checkItems(result: unknown, by: {
	passage: string; kinds: WishKind[]; known: Aliases; earlier: Pick<ByproductItem, "title" | "body">[];
	/** Spots of memory palaces already in use, in any lesson. */ walk?: string[];
	/** The learner asked for another language: words cannot be compared then. */ foreign?: boolean;
}): { items: Checked[]; faults: string[] } {
	const items: Checked[] = [], faults: string[] = [], passage = flat(by.passage);
	for (const raw of isObject(result) && Array.isArray(result.items) ? result.items : []) {
		if (!isObject(raw)) continue;
		const title = text(raw.title, 160).replace(/\s+/g, " "), body = text(raw.body, 1600), quote = text(raw.quote, 400).replace(/\s+/g, " ");
		const kind = by.kinds.find((k) => k === raw.kind), key = text(raw.known, 20).toUpperCase().replace(/^(?:""|NONE|-)$/, ""), anchor = by.known.get(key);
		const refuse = (why: string) => { faults.push(`"${title || "?"}": ${why}`); };
		if (!title || body.length < 40) { refuse("title or body is missing."); continue; }
		if (!kind) { refuse(`the learner did not ask for the kind "${String(raw.kind)}".`); continue; }
		if (!occurs(quote, by.passage)) { refuse("the quote is not in the passage, or shorter than 4 words. Copy it letter for letter."); continue; }
		if (key && !anchor) { refuse(`"${key}" is not on the list of things the learner holds.`); continue; }
		if (count(body) < (LEAST[kind] ?? 25)) { refuse(`the body has ${count(body)} words: a note about an item, not the finished item.`); continue; }
		// Real items share nine words and more with their passage; "make a video about this topic" shares none.
		if (kind !== "custom" && !by.foreign && sharedWords(`${title} ${body}`, passage) < 2) { refuse("nothing in it comes from this passage; it would fit any lesson."); continue; }
		if (kind === "mnemonic") { const why = mnemonicFault(raw, flat(`${title} ${body}`), by.foreign ? `${passage}${flat(body)}` : passage); if (why) { refuse(why); continue; } }
		const place = kind === "memory-palace" ? (text(raw.place, 80) || spotOf(body)).replace(/\s+/g, " ") : "";
		if (place && [...(by.walk ?? []), ...items.flatMap((i) => i.place ?? [])].some((w) => sameSpot(w, place))) { refuse(`the spot "${place}" is taken by another picture; go on to the next one.`); continue; }
		if (looksLikeCredential({ text: `${title}\n${body}` })) continue;
		const draft: Draft = { kind, title, body, quote, ...(anchor ? { anchorId: anchor.id, anchorName: anchor.name } : {}) };
		if (by.earlier.some((e) => same(e, draft)) || items.some((e) => same(e.item, draft))) continue; // said already: silence is right, not another try
		if (items.length < MAX_PER_PASS) items.push({ item: draft, ...(place ? { place } : {}) });
	}
	return { items, faults };
}
