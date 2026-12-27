/** Where a quote stands in the lesson. A model copies nearly right: a word off, half a sentence, three words
 * of a short one. What can be found again is mended from the lesson itself; what cannot was made up. */
import { flat, holds, wordsOf } from "../forest/words.ts";

/** Compare as a reader would: marks of emphasis, kinds of quotes and dashes, and spaces do not count. */
const read = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`~#>|]+/g, " ")
	.replace(/[„”“«»‟]/g, '"').replace(/[‘’‚‛]/g, "'").replace(/[‐-―−]/g, "-").replace(/\s+/g, " ").replace(/ (?=[.,;:!?)"…])/g, "").trim();
const bare = (quote: string) => read(quote).replace(/^["'\s.…-]+|["'\s.…]+$/g, "");
const count = (text: string) => text.split(/\s+/).filter(Boolean).length;
/** As it is shown: without the marks of Markdown. */
const clean = (text: string) => text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`~#>|]+/g, " ").replace(/^\s*(?:[-•]|\d+[.)])\s+/, "").replace(/\s+/g, " ").replace(/ (?=[.,;:!?)”"…])/g, "").trim();
const sentences = (text: string) => text.split(/(?<=[.!?…]["”)*_]*)\s+(?=["„“(*_]*[\p{Lu}\d])|\n+/u).map((raw) => ({ raw, plain: read(raw) })).filter((s) => /[\p{L}\p{N}]/u.test(s.plain));

export function occurs(quote: string, passage: string): boolean {
	const q = bare(quote);
	return q.length >= 12 && count(q) >= 4 && read(passage).includes(q);
}
export interface Place { /** The quote, mended if it had to be. */ quote: string; /** The whole sentence it stands in, with its conditions. */ sentence: string; /** Which sentence. */ at: number; /** Where in the text it begins and ends, to compare the order of two. */ from: number; to: number; /** Copied letter for letter, not mended. */ exact?: true; /** A few words that stand in other sentences too. */ many?: true }
/** `least`: a quote of fewer words is widened to its sentence, if it can be only that one. */
export function locate(quote: string, passage: string, least = 4): Place | undefined {
	const q = bare(quote);
	if (q.length < 3) return undefined;
	const all = sentences(passage), text = all.map((s) => s.plain).join(" ");
	const starts: number[] = [];
	for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + 1)) if (!/[\p{L}\p{N}]/u.test(text[i - 1] ?? "") && !/[\p{L}\p{N}]/u.test(text[i + q.length] ?? "")) starts.push(i);
	if (starts.length) {
		const short = count(q) < least;
		if (short && (starts.length > 1 || count(q) < 2)) return undefined;
		let from = 0, end = 0;
		const ends = all.map((s) => (end += s.plain.length + 1));
		from = ends.findIndex((e) => e > starts[0]!);
		const to = ends.findIndex((e) => e >= starts[0]! + q.length), whole = (a: number, b: number) => clean(all.slice(a, b + 1).map((s) => clean(s.raw)).join(" "));
		const sentence = whole(from, to);
		return { quote: !short ? quote.replace(/\s+/g, " ").trim() : count(sentence) >= least ? sentence : from > 0 ? whole(from - 1, to) : whole(from, to + 1), sentence, at: from, from: starts[0]!, to: starts[0]! + q.length, ...(short ? {} : { exact: true as const }), ...(starts.length > 1 && count(q) < 4 ? { many: true as const } : {}) };
	}
	// Nearly right: one sentence holds almost every word of it, and only one does.
	const words = wordsOf(quote);
	if (words.length < 4) return undefined;
	const shares = all.map((s, at) => ({ at, share: words.filter((w) => holds(flat(s.plain), w)).length / words.length })).sort((a, b) => b.share - a.share);
	if (!shares[0] || shares[0].share < 0.8 || shares[0].share === shares[1]?.share) return undefined;
	const sentence = clean(all[shares[0].at]!.raw);
	const start = all.slice(0, shares[0].at).reduce((n, s) => n + s.plain.length + 1, 0);
	return { quote: sentence, sentence, at: shares[0].at, from: start, to: start + all[shares[0].at]!.plain.length };
}
