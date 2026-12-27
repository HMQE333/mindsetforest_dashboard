/** What the model hands in is checked here: the quote must stand in the lesson, the kind must have
 * been asked for, the anchor must exist, mnemonics and memory palaces must unpack into facts of the
 * lesson (memory.ts), a palace needs a free spot, and it must not be something already collected. */
import type { ByproductItem, WishKind } from "../../shared/types.ts";
import type { Aliases } from "../context/briefing.ts";
import type { Beside } from "../context/index.ts";
import { locate } from "../context/quote.ts";
import { adds, flat, holds, likeness, sharedWords, speaksOf, wordsOf } from "../forest/words.ts";
import { isObject } from "../input.ts";
import { looksLikeCredential } from "../services/redact.ts";
import { unpack } from "./memory.ts";
import { MAX_PER_PASS } from "./prompt.ts";

const count = (text: string) => text.split(/\s+/).filter(Boolean).length;

export type Draft = Pick<ByproductItem, "kind" | "title" | "body" | "quote" | "anchorId" | "anchorName">;
/** An item, and for a memory palace the spot it takes. */
export interface Checked { item: Draft; place?: string; point?: string }
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const same = (a: Pick<Draft, "title" | "body">, b: Pick<Draft, "title" | "body">) =>
	likeness(`${a.title} ${a.body}`, `${b.title} ${b.body}`) >= 0.6 || likeness(a.title, b.title) >= 0.8;

/** Fewer words than these cannot hold what the kind promises. The learner's own wish may ask for one sentence. */
const LEAST: Partial<Record<WishKind, number>> = { custom: 6, mnemonic: 8, question: 15 };
/** Names and dates told as true that the passage does not hold; the learner must know to check them. */
function unproven(kind: WishKind, title: string, body: string, passage: string): boolean {
	const all = `${title}. ${body}`, years = all.match(/(?<!\d)(?:1\d{3}|20\d\d)(?!\d)/g) ?? [];
	const names = kind === "anecdote" ? [...all.matchAll(/(?<=[\p{Ll},] )\p{Lu}\p{Ll}{2,}/gu)].map((m) => m[0]) : [];
	return years.some((y) => !passage.includes(` ${y} `)) || names.some((n) => wordsOf(n).some((w) => !holds(passage, w)));
}
/** The body of a memory palace starts with its spot. */
export const spotOf = (body: string): string => body.split(/[.,:;!?\n]/)[0]!.trim().slice(0, 60);
/** Two names of one spot: "lustro w przedpokoju" and "przedpokój, lustro". "Kitchen table" and "kitchen window" are two spots. */
export function sameSpot(a: string, b: string): boolean {
	const x = wordsOf(a), y = wordsOf(b);
	return flat(a) === flat(b) || (x.length > 0 && x.length === y.length && x.every((w) => holds(flat(b), w)));
}

/** The same thought, built on the same thing the learner holds. Points are three to six words, so half of them is much. */
const retold = (point: string, b: Beside) => !point || (b.point ? likeness(b.point, point) >= 0.5 : false) || sharedWords(point, flat(b.text)) >= Math.max(2, wordsOf(point).length * 0.75);

/** The usable items, and why the others were refused, in words the model can act on. */
export function checkItems(result: unknown, by: {
	passage: string; kinds: WishKind[]; known: Aliases; earlier: Pick<ByproductItem, "title" | "body">[];
	/** Spots of memory palaces already in use, in any lesson. */ walk?: string[];
	/** What the briefing shows beside the lesson. */ shown?: Beside[];
	/** The learner asked for another language: words cannot be compared then. */ foreign?: boolean;
}): { items: Checked[]; faults: string[]; /** How many were left out without a word: said already. */ repeats: number } {
	let repeats = 0;
	const items: Checked[] = [], points: string[] = [], places: number[] = [], faults: string[] = [], passage = flat(by.passage);
	for (const raw of isObject(result) && Array.isArray(result.items) ? result.items : []) {
		if (!isObject(raw)) continue;
		const title = text(raw.title, 160).replace(/\s+/g, " "), written = text(raw.body, 1600), said = flat(`${title} ${written}`), stands = locate(text(raw.quote, 400), by.passage), point = text(raw.point, 80);
		const kind = by.kinds.find((k) => k === raw.kind), key = text(raw.known, 20).toUpperCase().replace(/^(?:""|NONE|-)$/, "");
		// An item that names a thing the learner holds, and the passage does not, is built on it, marked or not.
		const marked = by.known.get(key);
		// A K that the text never speaks of is a wrong label: the item stays, the label goes.
		const anchor = (marked && (by.foreign || speaksOf(`${title} ${written}`, marked, by.passage)) ? marked : undefined) ?? (key || by.foreign ? undefined : [...by.known.values()].find((a) => { const w = wordsOf(a.name); return w.length > 0 && w.every((x) => holds(said, x)) && !w.every((x) => holds(passage, x)); }));
		const refuse = (why: string) => { faults.push(`"${title || "?"}": ${why}`); };
		if (!title || written.length < 40) { refuse("title or body is missing."); continue; }
		if (!kind) { refuse(`the learner did not ask for the kind "${String(raw.kind)}".`); continue; }
		if (!stands) { refuse("the quote is not in the passage, or is only a word or two. Copy a whole sentence letter for letter."); continue; }
		if (key && !marked) { refuse(`"${key}" is not on the list of things the learner holds.`); continue; }
		if (count(written) < (LEAST[kind] ?? 25)) { refuse(`the body has ${count(written)} words: a note about an item, not the finished item.`); continue; }
		// Real items share nine words and more with their passage; "make a video about this topic" shares none.
		if (kind !== "custom" && !by.foreign && sharedWords(`${title} ${written}`, passage) < 2) { refuse("nothing in it comes from this passage; it would fit any lesson."); continue; }
		if (anchor && kind !== "custom" && !by.foreign && adds(`${title} ${written}`, anchor, by.passage) < 2) { refuse(`it only says again what the learner wrote about "${anchor.name}"; add what this passage adds to it.`); continue; }
		const check = text(raw.check, 300).replace(/\s+/g, " "), after: string[] = [];
		if (kind !== "story" && !check && unproven(kind, title, written, passage) && !/sprawd|zweryfik|check|verif/i.test(written)) { refuse('it tells names or dates that are not in the passage; say under "check" what to verify.'); continue; }
		if (kind === "memory-palace" || kind === "mnemonic") {
			const facts = unpack(raw, { kind, title, body: written, passage: by.passage });
			if ("fault" in facts) { refuse(facts.fault); continue; }
			after.push(facts.legend);
		}
		if (check && !said.includes(flat(check))) after.push(check);
		const body = [written, ...after].join("\n\n"), quote = stands.quote.slice(0, 400);
		const place = kind === "memory-palace" ? (text(raw.place, 80) || spotOf(written)).replace(/\s+/g, " ") : "";
		if (place && [...(by.walk ?? []), ...items.flatMap((i) => i.place ?? [])].some((w) => sameSpot(w, place))) { refuse(`the spot "${place}" is taken by another picture; go on to the next one.`); continue; }
		if (looksLikeCredential({ text: `${title}\n${body}` })) continue;
		// Said already, here or beside the lesson: silence is right, not another try.
		if (kind === "metaphor" && anchor && by.shown?.some((b) => b.anchorId === anchor.id && retold(point, b))) { repeats++; continue; }
		if (by.shown?.some((b) => likeness(b.text, `${title} ${written}`) >= 0.6)) { repeats++; continue; }
		if (places.includes(stands.at) || (point && points.some((p) => likeness(p, point) >= 0.6))) { repeats++; continue; }
		const draft: Draft = { kind, title, body, quote, ...(anchor ? { anchorId: anchor.id, anchorName: anchor.name } : {}) };
		if (by.earlier.some((e) => same(e, draft)) || items.some((e) => same(e.item, draft))) { repeats++; continue; }
		if (items.length === MAX_PER_PASS) break;
		items.push({ item: draft, ...(place ? { place } : {}), ...(point ? { point } : {}) }); points.push(point); places.push(stands.at);
	}
	return { items, faults, repeats };
}
