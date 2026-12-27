/** Pictures and phrases to remember by. A wrong one is learned for years, so every part names its fact with a
 * quote; code finds the quote, compares what can be compared, and prints the lesson's own sentences under the
 * item. Whatever the picture suggests, the truth with its condition stands beside it. */
import { flat, holds, wordsOf } from "../forest/words.ts";
import { isObject } from "../input.ts";
import { locate, type Place } from "../context/quote.ts";

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
/** Longer than this, a line of the legend shows the quote and not its whole sentence. */
const LINE = 220;
/** Numbers a lesson names things by: 12, IV. A lone "I" is a word in English. */
const numbers = (t: string) => new Set(t.match(/(?<![\p{L}\p{N}])(?:[IVX]{2,5}|[VX]|\d+)(?![\p{L}\p{N}])/gu) ?? []);
/** What cannot be true of a thing at once, on folded text. Only words that hardly mean anything else. */
const OPPOSITES: [RegExp, RegExp][] = [
	[/ (?:w gore|do gory|up|upwards?|ris(?:es?|ing)|rosnie|rosna|unosi\w*|podnosi\w*) /, / (?:w dol|na dol|do dolu|down|downwards?|falls?|falling|drops?|spada\w*|opada\w*|maleje|maleja) /],
	[/ (?:w lewo|po lewej|lew(?:ej|ym|y) |lewa stron\w*|left) ?/, / (?:w prawo|po prawej|praw(?:ej|ym|y) |prawa stron\w*|(?:to|on) the right|right (?:side|hand|half|eye|ear|leg|arm)) ?/],
	[/ (?:do srodka|do wewnatrz|inwards?) /, / (?:na zewnatrz|outwards?) /],
	[/ (?:szybciej|przyspiesza\w*|faster) /, / (?:wolniej|spowalnia\w*|slower|slows?) /],
	[/ (?:wiecej|more) /, / (?:mniej|less|fewer) /],
	[/ (?:otwiera\w*|opens?|opened) /, / (?:zamyka\w*|closes?|closed|shuts?) /],
];
function opposed(scene: string, fact: string): string | undefined {
	const a = flat(scene), b = flat(fact);
	for (const [x, y] of OPPOSITES) for (const [p, q] of [[x, y], [y, x]] as const) {
		const said = p.exec(a), meant = q.exec(b);
		if (said && meant && !q.test(a) && !p.test(b)) return `"${said[0].trim()}" in the picture, "${meant[0].trim()}" in the fact`;
	}
	return undefined;
}

export function unpack(raw: Record<string, unknown>, by: { kind: "memory-palace" | "mnemonic"; title: string; body: string; passage: string }): { fault: string } | { legend: string } {
	const fault = (why: string) => ({ fault: why });
	const parts = (Array.isArray(raw.unpack) ? raw.unpack : []).flatMap((u) => {
		const part = isObject(u) ? text(u.part, 100) : "", fact = isObject(u) ? text(u.fact, 400) : "";
		return flat(part).trim() && flat(fact).trim() ? [{ part, fact }] : [];
	});
	if (parts.length < 2) return fault('it needs "unpack": at least two parts, each with the fact of the passage it stands for.');
	const whole = `${by.title}. ${by.body}`, said = flat(whole), clauses = whole.split(/[.,;:!?…\n]+/), taught = numbers(by.passage);
	const seen = new Set<string>(), found: { part: string; place: Place }[] = [];
	for (const { part, fact } of parts) {
		const words = wordsOf(part), has = (t: string) => t.includes(flat(part)) || (words.length > 0 && words.every((w) => holds(t, w)));
		const letter = /^\p{L}{1,2}$/u.test(part) && whole.includes(part); // of an abbreviation
		if (!letter && !has(said)) return fault(`the part "${part}" is not in the title or the body.`);
		if (seen.has(flat(part))) return fault(`"${part}" stands for two different things; name the detail that carries each.`);
		seen.add(flat(part));
		const place = locate(fact, by.passage, 1);
		if (!place) return fault(`"${fact}" is not a sentence of the passage: copy the fact letter for letter.`);
		const own = [...numbers(part)].filter((n) => taught.has(n)), theirs = numbers(place.many || place.sentence.length > LINE ? place.quote : place.sentence);
		if (own.length && theirs.size && !own.some((n) => theirs.has(n))) return fault(`"${part}" stands for a fact about ${[...theirs].join(", ")}: "${place.quote}".`);
		const against = opposed([part, ...clauses.filter((c) => has(flat(c)))].join(" . "), place.quote);
		if (against) return fault(`"${part}" goes against its fact: ${against}. Change the picture, not the fact.`);
		found.push({ part, place });
	}
	const covered = numbers(found.map((f) => `${f.part} ${f.place.quote} ${f.place.sentence}`).join(" "));
	const loose = [...numbers(whole)].find((n) => taught.has(n) && !covered.has(n));
	if (loose) return fault(`${loose} is in the item, but no part under "unpack" says what is true of it.`);
	if (by.kind === "mnemonic") {
		if (text(raw.alone, 400).length < 10) return fault('say under "alone" what the phrase claims when read by itself; if that is not true, drop the item.');
		if (new Set(found.map((f) => flat(f.place.quote))).size < 2) return fault("all its parts stand for one fact: that is a summary, not a mnemonic.");
		// "It moves, it does not decide": one claim and its denial. Nothing to recall by it.
		if (found.filter((f) => !/^(?:nie|not|never|nigdy|no) \S/i.test(f.part)).length < 2) return fault("it repeats a conclusion and denies its opposite: that is a summary, not a mnemonic.");
	}
	// The whole sentence keeps the "when" and "only if" a model likes to cut off; not when several parts share it.
	const lines = new Map<string, string[]>();
	for (const { part, place } of found) {
		const shared = found.some((f) => f.part !== part && f.place.at === place.at && flat(f.place.quote) !== flat(place.quote));
		const fact = shared || place.many || place.sentence.length > LINE ? place.quote : place.sentence;
		lines.set(fact, [...(lines.get(fact) ?? []), part]);
	}
	return { legend: [...lines].map(([fact, names]) => `${names.join(", ")} → ${fact}`).join("\n") };
}
