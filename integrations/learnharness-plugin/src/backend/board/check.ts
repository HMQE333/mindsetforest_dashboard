import type { Course, FactRow, FactSpec, FactValue, Lang, Manifest, Param, Params, Plan, PlanStep } from "../../shared/types.ts";
import { isObject } from "../input.ts";
import { compareMode } from "../../shared/picture.ts";
import { jsonIn } from "../services/models.ts";
import { readParam } from "./params.ts";
import { isAside } from "./plan-checks.ts";
import { numbersSaid } from "./spoken-numbers.ts";
import { subject, wrongLanguage } from "./words.ts";
import { alike, disclaims, flat, hedged, leavesIt, pointsAtPicture, proportions, saysNothing, sentences, wholeSentences } from "./wording.ts";

/** Reading a picture's words against what it shows. The program knows the numbers of every picture; the planner
 * wrote its sentences before anybody had computed them. So each plan is read once more, beside the drawing, with
 * the numbers next to the words: `found` is what the program sees by itself, the rest takes a reader. The prompt
 * is short, because a small model has to follow it. */

const NAMES: Record<Lang, string> = { pl: "Polish", en: "English" };
const brief = (value: unknown) => JSON.stringify(value);
const same = (a: unknown, b: unknown) => brief(a) === brief(b);
/** Text of others between three quotes cannot close them (a lesson about Python holds docstrings). */
export const quoted = (text: string): string => `"""${text.replace(/"{3,}/g, "'''").replace(/"$/, "' ")}"""`;

export const CHECK_SYSTEM = `You are the last reader before a learner trusts a picture. A program has drawn it and computed what it shows. The numbers are true of the picture; the words were written before anybody knew them.

Answer with one JSON object and nothing else, keys in this order:
{"asked": "what they want to know or see",
"told": {"each thing they name, saw or felt, in their words": "the words of SAY or of the picture that deal with it; or LEFT OUT; or DENIED"},
"seen": "what the numbers say happens in the picture, from first to last: up or down, what comes first, what ends higher",
"ends": "for each line under WHERE ITS LINES END: where the real thing ends, then SAME or OTHER; also OTHER when another picture here has it end elsewhere; or NONE",
"where": "for each thing ITS CAPTION names, the word, line or number of the picture that is it, or NOWHERE",
"reason": "the reason SAY gives, and whether it SUPPORTS the claim of SAY or proves the OPPOSITE; or NONE",
"wrong": "", "kind": "",
"fix": {"title": "", "say": "", "steps": [{"caption": "", "params": {}, "compare": {"params": {}, "name": "", "other": ""}}]}}

"wrong" is "" when none of these is so; then leave "kind" and "fix" out. Otherwise it names in one sentence the first that you find, "kind" is the word before it:
- "opposite": the title, "say", a caption or a name says something that the numbers deny: another direction, order, winner or amount, at any moment; an analogy says of the known thing what it does not do; or "ends" says OTHER.
- "not there": the words tell them to look at something that the picture does not have.
- "question": the picture is about something else than they asked.
- "lost": a thing they named is missing, or a blank, a bare number or a thing nobody asked about stands in a list in its place.
- "language": a word belongs to another subject, or is in another language than the one given.
- "no answer": the first sentence of "say" does not answer what they asked.
- "denies them": what they saw or felt is LEFT OUT or DENIED in "told". It is true, and "say" tells how it comes about. A wrong belief is answered too.
- "found": something under THE PROGRAM FOUND is still so; or bars or shares do not say what is measured, of what, per how many: put it in the unit, and what sets the things apart in their names.
- "wording": broken grammar, a word cut short, or a caption that says nothing, or only which bar is longer: say what it means. Mend that and nothing else.
NOT wrong: a reason, an explanation or a known fact that the picture does not draw, as long as no number denies it. It stays. Nor are style and rounding.

"fix" holds only what must change: words when the picture is right, "params" when it must be another one to answer them, a number inside its range, a whole list with their things in it. "compare" stands beside "params", whole: a list that you change here and that the other side shows too gets its own value there; null drops it; leave it out when it stays. "steps" has one entry for each picture, in order, {} where nothing changes. Never drop a thing they named: give it its own portion in the name instead ("1 cup of tea"). A word that is cut in the picture gives way to a shorter whole word that means the same, never to a letter, a number or an abbreviation; if there is none, leave it. In "say", at most three short sentences, the first answers their question; what is said about the picture is what "seen" says; never write that something is not shown. A title has at most 8 words, a caption at most 14, in the language given.
When neither words nor params can make it true, write "other": "what should be shown instead, and why" in place of "fix".`;

/** For the second look: one question about one thing. A small model that is asked for the whole form again writes the same form again. */
export const LOOK_SYSTEM = `You are the last reader before a learner trusts a picture. You have read it once, and one thing is open. Answer that question and nothing else, with one JSON object: {"sentence": "what is asked for"}, or {"sentence": "NO"}. What you write is short, plain, true, in the language given, contradicts none of the numbers, and never says that something is not shown.`;

/** Whether a word is drawn at all with these parameters (`used_when`). */
export const isUsed = (spec: Param, given: Record<string, unknown>, manifest: Manifest) => Object.entries(spec.used_when ?? {}).every(([name, values]) => values.some((value) => same(value, given[name] ?? manifest.params[name]?.default)));

/** Where the program tells a sketch which numbers are the learner's own (common.py GIVEN). Nobody writes it, and it is no word of the picture. */
export const isGiven = (name: string, spec: Param | undefined): boolean => name === "given" && spec?.type === "text" && !!spec.used_when?.sketch;

export interface Reading {
	text: string; about: string; /** What the picture before was asked for with, oldest first. */ earlier?: readonly string[]; /** Undefined when the request does not show its language. */ lang: Lang | undefined; plan: Plan;
	manifests: readonly Manifest[];
	/** One per step and one more for the other side of a comparison; empty when the engine has not answered. */
	rows: readonly FactRow[];
	/** One line per box: its parameters with their ranges. */
	line(manifest: Manifest): string;
	/** In a change: per step, the names of the words that were on the board before. */
	kept?: readonly (readonly string[])[];
	/** The request seems to set one side against another. */
	contrast: boolean;
	/** Per step whose picture is one try of many: how the others come out. */
	chance?: readonly string[];
	/** Steps whose two sides are drawn alike, when somebody has looked at the drawings; else the numbers and the words tell (sameSides). */
	same?: readonly number[];
	/** What the reading of the answer noticed (checkPlan). */
	remarks: readonly string[];
	doubts: readonly string[];
}

/** The rows of each step: its own and, in a comparison, that of the other side. */
export function sides(steps: readonly PlanStep[], rows: readonly FactRow[]): { here?: FactRow; there?: FactRow }[] {
	if (rows.length !== steps.reduce((n, step) => n + (step.compare ? 2 : 1), 0)) return steps.map(() => ({}));
	let at = 0;
	return steps.map((step) => ({ here: rows[at++]!, ...(step.compare ? { there: rows[at++]! } : {}) }));
}

/** What misleads whatever the words are, by the box's own bounds: per step. */
export function misleading(steps: readonly PlanStep[], rows: readonly FactRow[]): string[][] {
	return sides(steps, rows).map(({ here, there }, i) => {
		const step = steps[i]!, at = `steps[${i}] (${step.box})`;
		return [
			...(here?.warnings ?? []).map((warning) => `${at}: ${warning}`),
			...(there?.warnings ?? []).map((warning) => `${at}, the side "${step.compare!.other}": ${warning}`),
		];
	});
}
/** Whether the two sides differ in something that is drawn as it is written: a text, a list, a choice. Facts only count such things
 * ("4 stages"), so they are no witness of what is seen. A formula is not drawn as it is written; its curve is. */
function writtenApart(step: PlanStep, manifest: Manifest | undefined): boolean {
	const plain = (value: unknown) => brief(value ?? null).toLowerCase().replace(/\s+/g, " "), there = { ...step.params, ...step.compare?.params };
	return Object.entries(step.compare?.params ?? {}).some(([name, value]) => {
		const spec = manifest?.params[name];
		return !!spec && !isAside(name) && spec.type !== "number" && spec.type !== "int" && !(spec.type === "text" && isFormula(spec.default)) && plain(value) !== plain(step.params[name]) && (isUsed(spec, step.params, manifest!) || isUsed(spec, there, manifest!));
	});
}
/** Steps whose comparison shows the same thing twice, as far as the numbers and the words tell. A last look at the two drawings may still find a difference. */
export function sameSides(steps: readonly PlanStep[], rows: readonly FactRow[], manifests: readonly Manifest[]): number[] {
	return sides(steps, rows).flatMap(({ here, there }, i) => (here && there && Object.keys(here.facts).length && same(here.facts, there.facts) && same(here.course ?? [], there.course ?? []) && !writtenApart(steps[i]!, manifests[i]) ? [i] : []));
}

// ---------------------------------------------------------------- numbers in words
/** Numbers written in a sentence, with half a unit of their last digit. */
export function numbersIn(text: string): { n: number; off: number }[] {
	return [...text.replace(/\d{1,2}:\d{2}/g, " ").matchAll(/(?<![\p{L}\d.,])\d{1,3}(?:[  ]\d{3})+(?![\d])|(?<![\p{L}\d.,])\d+(?:[.,]\d+)?/gu)].map(([raw]) => {
		const plain = raw.replace(/[  ]/g, "").replace(",", "."), n = Number(plain), decimals = plain.split(".")[1]?.length ?? 0;
		const zeros = decimals ? 0 : /0*$/.exec(plain)![0].length;
		// "about 200" may stand for 195, "37" for 36.6.
		return { n, off: Math.max(0.5 * 10 ** -decimals, zeros && n ? 0.05 * 10 ** zeros : 0) };
	});
}
/** The same number as a reader would say it: rounded in the last digit written, or within two hundredths. */
const reads = ({ n, off }: { n: number; off: number }, is: number) => Math.abs(n - is) <= Math.max(off, Math.abs(is) * 0.02) + 1e-9;
interface Known { value: number; what: string; /** Stands in a text, so it may be a date or a name. */ written?: boolean }
function numbersOf(step: PlanStep, manifest: Manifest, { here, there }: { here?: FactRow; there?: FactRow }): Known[] {
	const out: Known[] = [];
	const add = (value: unknown, what: string, written = false) => { if (typeof value === "number" && Number.isFinite(value)) out.push({ value: Math.abs(value), what, ...(written ? { written } : {}) }); };
	const params = (all: Params, side: string) => { for (const [name, value] of Object.entries(all)) for (const item of Array.isArray(value) ? value : [value]) { add(item, `${name}${side}`); if (typeof item === "string") for (const { n } of numbersIn(item)) add(n, `${name}${side}`, true); } };
	params(step.params, "");
	if (step.compare) params(step.compare.params, `, ${step.compare.other}`);
	for (const [row, side] of [[here, ""], [there, step.compare ? `, ${step.compare.other}` : ""]] as const) {
		for (const [name, value] of Object.entries(row?.facts ?? {})) { add(value, `${manifest.facts?.[name]?.label.en ?? name}${side}`); if (typeof value === "number" && manifest.facts?.[name]?.unit?.startsWith("%")) add(100 - value, `the rest of ${manifest.facts[name].label.en}${side}`); }
		for (const c of row?.course ?? []) for (const [what, value] of [["at the start", c.first], ["in the middle", c.middle], ["at the end", c.last], ["at most", c.highest], ["at least", c.lowest], ["where it is highest", c.highest_at], ["where it is lowest", c.lowest_at]] as const) add(value, `${c.name} ${what}${side}`);
		// "It loses 67" and "2.3 times slower" are read off two places at once.
		const ends = (row?.course ?? []).filter((c): c is typeof c & { first: number; last: number } => typeof c.first === "number" && typeof c.last === "number");
		for (const c of ends) add(c.last - c.first, `change of ${c.name}${side}`, true);
		if (ends.length === 2 && ends[0]!.last && ends[1]!.last) { const q = Math.abs(ends[0]!.last / ends[1]!.last); add(Math.max(q, 1 / q), `${ends[0]!.name} against ${ends[1]!.name} at the end${side}`, true); add(ends[0]!.last - ends[1]!.last, `gap at the end${side}`, true); }
	}
	for (const [name, value] of Object.entries(here?.facts ?? {})) { const other = there?.facts[name]; if (typeof value === "number" && typeof other === "number" && value && other) { add(Math.abs(value - other), `difference of ${name}`); add(Math.max(value / other, other / value), `ratio of ${name}`); } }
	return out;
}
/** Numbers in the sentences that the picture does not hold, with the one they may stand for. A number of the request is
 * told only when the picture has a slightly different one in its place. */
export function strangeNumbers(r: Reading): string[] {
	const known = sides(r.plan.steps, r.rows).flatMap((row, i) => (row.here ? numbersOf(r.plan.steps[i]!, r.manifests[i]!, row) : []));
	if (!known.length) return [];
	const theirs = [r.text, r.about, ...(r.earlier ?? [])].flatMap((text) => [...numbersIn(text).map(({ n }) => n), ...numbersSaid(text)]), out = new Map<number, string>();
	for (const text of [r.plan.title, r.plan.say, ...r.plan.steps.map((step) => step.caption)])
		for (const number of numbersIn(text)) {
			if (out.has(number.n) || known.some(({ value }) => reads(number, value))) continue;
			const off = (k: Known) => Math.abs(k.value - number.n), near = known.filter((k) => !k.written && off(k) <= 0.15 * number.n).sort((a, b) => off(a) - off(b))[0];
			if (near || !theirs.includes(number.n)) out.set(number.n, `${number.n}${near ? ` (the picture has ${show(near.value)}: ${near.what})` : ""}`);
		}
	return [...out.values()].slice(0, 6);
}

/** Numbers that came into the sentences and that the picture does not hold. */
export const invented = (before: Reading, after: Reading): string[] => { const had = strangeNumbers(before); return strangeNumbers(after).filter((note) => !had.includes(note)); };

// ---------------------------------------------------------------- what the program sees
/** A text that only counts, such as "10 mln km" or "1."; a name before the number makes it a thing. */
const ONLY_NUMBER = /^[~<>≈±]?\s*(?:\d[\d.,\s–-]*)?\s*(?:tys\.?|mln|mld|bln|tysi\p{L}*|milion\p{L}*|miliard\p{L}*|bilion\p{L}*|thousand|million|billion|trillion)?\s*[\p{L}%°€$£²³/·×]{0,4}\.?$/iu;
/** Three numbers in a row are one thing: a ticket, a phone number, a code. */
const isRow = (text: string) => (text.match(/\d+/g) ?? []).length > 2 && !/\d[.,]\d|\d{3}/.test(text);
const onlyNumber = (text: string) => !isRow(text) && /\d|mln|mld|bilion|miliard|milion|billion|million|trillion/i.test(text) && ONLY_NUMBER.test(text.trim());
/** Lists of things. Dates, codes and formulas are numbers by right. */
const THINGS = /^(?:names|things|events|stages|steps|items|images|left|right|both|only_left|only_right|known_parts|new_parts)$/;
/** "per 10 000 houses", "na sto tysięcy osób": the amounts are per so many. */
const PER = /(?<!\p{L})(?:na|po|per|out of|for every|in every)\s+((?:każd\p{L}+\s+)?(?:\d{1,3}(?:[  .,]\d{3})+|10{2,}|sto|tysiąc|(?:dziesięć|sto|\d+)\s+tys\p{L}*\.?|(?:one |ten |a |hundred )*(?:hundred|thousand|million)|milion)\s+\p{L}{3,})/iu;
/** Words that only say which of two amounts is larger. */
const LARGER = /^(?:slup\w*|bars?|razy|times|wiele|wielokrotnie|kilka\w*|duzo|znacznie|much|many|far|wiek\w+|mniej\w*|najwiek\w+|najmniej\w*|dluz\w+|krot\w+|najdluz\w+|najkrot\w+|wyz\w+|niz\w*|najwyz\w+|najniz\w+|wiecej|najwiecej|longe\w+|shorte\w+|highe\w+|lowe\w+|large\w+|bigge\w+|smalle\w+|taller|tallest|more|most|less|least)$/;
/** A caption of bars that says nothing but which one is longer: everybody sees that. */
export function onlyLonger(step: Pick<PlanStep, "params" | "caption" | "compare">): boolean {
	const { names, values } = step.params;
	if (!Array.isArray(names) || !Array.isArray(values)) return false;
	const things = subject([...names, step.compare?.name, step.compare?.other].filter(Boolean).join(" ")), words = (step.caption.match(/\p{L}{3,}/gu) ?? []).filter((word) => !/^(?:jest|oraz|the|and|has|than|ma)$/i.test(word));
	const larger = words.filter((word) => LARGER.test(flat(word)));
	return larger.length > 0 && words.every((word) => larger.includes(word) || !subject(word).length || subject(word).every((one) => things.some((thing) => alike(thing, one))));
}
/** What a picture of amounts leaves for the learner to guess: what is measured, per how many, what sets the things apart. */
function unmeasured(r: Reading, step: PlanStep, at: string): string[] {
	const { names, values, unit, title } = step.params, out: string[] = [];
	if (!Array.isArray(names) || !Array.isArray(values)) return out;
	const measure = typeof unit === "string" ? unit.trim() : "", heading = typeof title === "string" ? title.trim() : "";
	if (!measure && !heading) out.push(`${at}: nothing in the picture says what the bars measure. Write it in params.unit.`);
	else if (/^\W*(?:%|proc\p{L}*\.?|percent)\W*$/iu.test(measure) && !heading && (values as number[]).reduce((a, b) => a + b, 0) <= 101) out.push(`${at}.params.unit is ${brief(measure)}: % of what? The unit says it, or the caption.`);
	const per = PER.exec(r.text) ?? PER.exec(r.plan.say);
	if (per && !/[/%]|(?<!\p{L})(?:na|per|po)(?!\p{L})/iu.test(measure) && !heading) out.push(`${at}: the amounts are per ${brief(per[1])}, and no word in the picture says so. It belongs in params.unit.`);
	const own = names.filter((name): name is string => typeof name === "string" && !!name.trim()), given = (name: string) => { const [first] = name.match(/\p{Lu}\p{Ll}{2,}/u) ?? []; return !!first && new RegExp(`(?<=[\\p{Ll}\\d,] )${first}(?!\\p{L})`, "u").test(r.text); };
	if (own.length > 1 && own.length < 5 && own.every((name) => !/\p{L}{3}/u.test(name.replace(/\p{Lu}\p{L}*/gu, ""))) && own.some(given)) out.push(`${at}.params.names are proper names only: ${own.map(brief).join(", ")}. If they are compared by something (where it comes from, how it is made), that belongs in the names.`);
	if (onlyLonger(step)) out.push(`${at}.caption only says which bar is longer (they lie flat, so none is higher), and everybody sees that. Say what sets them apart, or what it means.`);
	return out;
}
/** What a drawing cuts, on either side. */
const cutsIn = (...rows: (FactRow | undefined)[]): string[] => [...new Set(rows.flatMap((row) => row?.cuts ?? []))];
/** Parameters of a step whose words only the narrow picture cuts: a shorter word belongs there, and the wide one keeps the clear one. */
export function cutWhenNarrow(r: Pick<Reading, "plan" | "rows">): Set<string>[] {
	return sides(r.plan.steps, r.rows).map(({ here, there }) => {
		const named = (as: RegExp) => new Set(cutsIn(here, there).flatMap((cut) => { const [, view, name] = /\(([a-z ]+?) views?\):? ([a-z][a-z0-9_]*)/.exec(cut) ?? []; return name && as.test(view!) ? [name] : []; }));
		const wide = named(/wide|both/);
		return new Set([...named(/compact/)].filter((name) => !wide.has(name)));
	});
}
/** Two letters that stand for themselves also when nothing else is there: small words, units, places. */
const TELLS_ITSELF = new Set("ze we na do od po za to co in on of or by at up no nr ok kg mg ml dl mm cm km ha ms kw kv mv ma kj mj hz db pa ph kb mb gb tb zl gr eu ue uk us un vs np st tv pc".split(" "));
/** A single letter is a word ("w zimie", "I see") or a unit behind a number; anything else stands for something that is not said. */
const loneLetters = (text: string): string[] => [...text.matchAll(/(?<![\p{L}\d])\p{L}(?![\p{L}\d])/gu)].filter((m) => !/[\d/·]\s?$/.test(text.slice(0, m.index)) && !(/[aiouwz]/i.test(m[0]) && /^\s+\p{L}{2}/u.test(text.slice(m.index + 1)))).map((m) => flat(m[0]));
/** A clear word that gave way to a letter, a cut-off word or a sign: nobody can read that in the picture, also when a sentence beside it gives the key. Letters
 * that they use themselves, and those whose word still stands in the same picture, are fine. Undefined: nothing of the kind. */
export function shrunkToSign(asked: string, was: unknown, now: unknown): string | undefined {
	const texts = (value: unknown) => (Array.isArray(value) ? value : [value]).filter((item): item is string => typeof item === "string"), words = (text: string): string[] => flat(text).match(/[\p{L}\d]+/gu) ?? [];
	const [had, has] = [texts(was), texts(now)], theirs = new Set(words(asked)), before = new Set(had.flatMap(words));
	// "1: smooth > 2: smooth": the same place in the same item, since the word may still stand in another one.
	const pieces = (all: string[]) => all.map((item) => item.split(/\s*(?:[>→;]|:\s)\s*/)), [old, next] = [pieces(had), pieces(has)];
	const pairs = old.length === next.length && old.every((parts, k) => parts.length === next[k]!.length) ? old.flatMap((parts, k) => parts.map((part, n) => [part, next[k]![n]!] as const)) : [[had.join(" "), has.join(" ")] as const];
	const missing = (one: string, other: string) => words(one).filter((word) => /\p{L}{4}/u.test(word) && !words(other).some((left) => left.length > 2 && alike(left, word)));
	/** "G = smooth" or "smooth (G)" somewhere in the picture. */
	const lost = pairs.flatMap(([one, other]) => missing(one, other)), keyed = (sign: string) => has.some((text) => [...flat(text).matchAll(/([\p{L}\d]+)\s*[:=(–-]\s*([\p{L}\d]+)/gu)].some(([, a, b]) => (a === sign && lost.some((word) => alike(b!, word))) || (b === sign && lost.some((word) => alike(a!, word)))));
	for (const [one, other] of pairs) {
		const gone = missing(one, other);
		const sign = !gone.length ? undefined : [...loneLetters(other), ...words(other).filter((word) => (/\p{L}/u.test(word) && word.length === 2 && !TELLS_ITSELF.has(word) && !/\p{L}{3}/u.test(other)) || (/^\p{L}{3,}$/u.test(word) && gone.some((long) => long.startsWith(word) && long.length - word.length > 2)))].find((word) => !words(one).includes(word) && !theirs.has(word) && !(before.has(word) && word.length > 2) && !keyed(word));
		if (sign) return sign;
	}
	return undefined;
}
/** A comparison that was one chart twice. */
export const ONCE = "is drawn once";
export function found(r: Reading): { /** Certain. */ found: string[]; /** Needs a reader. */ look: string[] } {
	const look = [...r.doubts], rows = sides(r.plan.steps, r.rows);
	const out = [...misleading(r.plan.steps, r.rows).flat(), ...(r.same ?? sameSides(r.plan.steps, r.rows, r.manifests)).map((i) => `steps[${i}] (${r.plan.steps[i]!.box}): both sides of the comparison come out the same (${brief(rows[i]?.here?.facts)}) and look the same, so there is nothing to see. Choose values with a visible difference, or drop "compare".`), ...r.remarks];
	if (!r.plan.say.trim()) out.push('"say" is empty: write the answer to what they asked.');
	r.plan.steps.forEach((step, i) => { if (!step.caption.trim()) out.push(`steps[${i}].caption is empty: write what to watch for.`); });
	sides(r.plan.steps, r.rows).forEach(({ here, there }) => out.push(...cutsIn(here, there).map((cut) => `${cut}. A shorter whole word that means the same, or leave it: no letters, no abbreviation.`)));
	sides(r.plan.steps, r.rows).forEach(({ here, there }, i) => {
		if (!here || !there) return;
		const names = Object.keys(here.facts), differ = names.filter((name) => !same(here.facts[name], there.facts[name]));
		if (names.length > 1 && differ.length === 1) look.push(`steps[${i}]: the two sides differ only in "${r.manifests[i]!.facts?.[differ[0]!]?.label.en ?? differ[0]}". Do the words tell them to look at that?`);
	});
	r.plan.steps.forEach((step, i) => {
		const manifest = r.manifests[i]!;
		for (const [name, spec] of Object.entries(manifest.params)) {
			const value = step.params[name];
			if (spec.type !== "list" || !Array.isArray(value) || !value.length) continue;
			if (spec.item === "text" && THINGS.test(name) && value.every((item) => onlyNumber(String(item))) && !out.some((note) => note.includes(`${name} says only numbers`))) look.push(`steps[${i}].params.${name} holds only numbers (${brief(value).slice(0, 120)}): what are they? Things have names, first of all the things they named.`);
			if (spec.item === "number" && Object.entries(step.params).some(([key, unit]) => /unit/.test(key) && typeof unit === "string" && /^\W*(?:%|proc\p{L}*\.?|percent)\W*$/iu.test(unit))) {
				const total = (value as number[]).reduce((a, b) => a + b, 0);
				if (total > 101) look.push(`steps[${i}].params.${name} are in % and make ${show(total)} together, so they are not parts of one whole. Do the unit or the caption say % of what?`);
			}
		}
	});
	r.plan.steps.forEach((step, i) => {
		const at = `steps[${i}]`, { names, values, unit } = step.params;
		if (step.box === "analogy_bridge") {
			const { known_parts: known, new_parts: fresh, links, break_at: pair, breaks } = step.params as Record<string, string[] & number & string>, k = Number(pair) - 1;
			if (Array.isArray(known) && Array.isArray(fresh) && known[k] && fresh[k]) look.push(`${at}: greyed as the pair that does NOT match: "${known[k]}" and "${fresh[k]}"${Array.isArray(links) && links[k] ? ` (${links[k]})` : ""}. The text of the break: ${brief(breaks)}. Is it this pair of which the text says that it does not hold? If it is another one, set break_at to its number; if none, to 0.`);
		}
		look.push(...unmeasured(r, step, at));
		// What the words claim of the amounts, beside what the amounts are to each other.
		if (Array.isArray(names) && Array.isArray(values)) for (const side of [values, step.compare?.params.values]) if (Array.isArray(side) && !step.compare?.params.names)
			for (const { sentence, pairs } of proportions([r.plan.title, ...sentences(r.plan.say).flatMap((part) => part.split(/[;,]\s+(?=(?:a|ale|while|but|and)\s)/)), step.caption], names.map(String), side.map(Number)))
				look.push(`${brief(sentence)} speaks of a part or a multiple. In the picture ${pairs.join(", ")}. Is that what it says?`);
		if (Array.isArray(names) && names.length > 2 && typeof unit === "string" && /\/|\bna \p{L}+|\bper\b/u.test(unit)) look.push(`${at}.params.unit ${brief(unit)} is written at every bar. Is it true of each one: ${names.join(", ")}?`);
		for (const [name, value] of Object.entries(step.params)) {
			if (name !== "stages" || !Array.isArray(value)) continue;
			const first = value.map((item) => subject(String(item))[0] ?? ""), twice = first.findIndex((word, k) => /\p{L}{3}/u.test(word) && first.findIndex((other) => alike(other, word)) < k - 1);
			if (twice > 0) look.push(`${at}.params.${name}: ${brief(value[first.findIndex((other) => alike(other, first[twice]!))])} and ${brief(value[twice])}. If there are two such things that take turns, does each say which one it is?`);
		}
	});
	if (r.contrast && !r.plan.steps.some((step) => step.compare) && !r.doubts.some((doubt) => doubt.includes(ONCE))) look.push('They seem to set one side against another, and nothing is compared. Are both sides seen in the picture? If not, give one picture a "compare": {"params": {what differs on the other side}, "name": "this side", "other": "the other side"}.');
	if (disclaims(sentences(r.plan.say)[0] ?? "")) out.push('The first sentence of "say" tells what the picture does not show. It has to answer what they asked, in plain words, also when the picture does not draw the answer.');
	const hidden = hardlySeen(r);
	out.push(...lostCrossing(r), ...hidden.found);
	look.push(...hidden.look);
	r.plan.steps.forEach((step, i) => { const gone = notInPicture(r.text, step, r.plan.title); if (gone.length) look.push(`steps[${i}].caption speaks of ${gone.map((word) => brief(word)).join(", ")}, and no word in the picture says so. Is it drawn there without a name?`); });
	const strange = strangeNumbers(r);
	if (strange.length) look.push(`Numbers in the words that the picture does not show: ${strange.join("; ")}. Wrong where the picture shows another value for the same thing; fine where it is known from elsewhere.`);
	return { found: out, look };
}

const MEETS = /\b(?:przeci(?:ec|n)\w*|krzyzuj\w*|skrzyzowan\w*|zrownuj\w*|zrowna\w*|cross(?:es|ing|ings)?|intersect\w*)\b/, NOT = /\b(?:nie|nigdy|bez|poza|not|never|no|beyond|outside|without)\b/;
/** Two lines that do not meet in this picture, and words that send the eye to the place where they do. */
function lostCrossing(r: Reading): string[] {
	const rows = sides(r.plan.steps, r.rows);
	return r.plan.steps.flatMap((step, i) => {
		if (![rows[i]!.here, rows[i]!.there].some((row) => row?.facts.crossings === 0) || [rows[i]!.here, rows[i]!.there].some((row) => Number(row?.facts.crossings) > 0)) return [];
		const said = [step.caption, ...sentences(r.plan.say)].filter((part) => MEETS.test(flat(part)) && !NOT.test(flat(part)));
		return said.length ? [`steps[${i}]: the two lines meet nowhere in this picture, and these words send the eye there: ${said.map(brief).join(", ")}.`] : [];
	});
}
/** Words that stand in a picture: its texts, the names of its sides and sliders. */
const drawnWords = (step: Pick<PlanStep, "params" | "controls" | "compare">): string[] => [...wordsIn([step]), ...wordsIn([{ params: step.compare?.params }]), ...subject([step.compare?.name, step.compare?.other, ...(step.controls ?? []).map(({ label }) => label)].filter(Boolean).join(" "))];
/** Things of the request that a caption speaks of and no word of the picture says. */
function notInPicture(asked: string, step: Pick<PlanStep, "params" | "controls" | "compare" | "caption">, title = ""): string[] {
	const theirs = subject(asked).filter((word) => /\p{L}{3}/u.test(word)), drawn = [...drawnWords(step), ...subject(title)];
	return (step.caption.match(/\p{L}{3,}/gu) ?? []).filter((word) => { const [stem] = subject(word); return !!stem && theirs.some((one) => alike(one, stem)) && !drawn.some((one) => alike(one, stem)); });
}

// ---------------------------------------------------------------- the prompt
/** Lists that are drawn side by side, item by item. */
const PAIRED = [["stages", "changes"], ["known_parts", "new_parts"], ["calls", "results"]] as const;
/** The default of a formula parameter looks like one. */
const isFormula = (text: string) => /[*^()/]/.test(text);
const plainly = (text: string) => text.toLowerCase().replace(/\s+/g, "");
const show = (value: FactValue): string => (value === null ? "not within the picture" : value === true ? "yes" : value === false ? "no" : typeof value === "number" ? String(Number(value.toPrecision(4))) : brief(value));
const unitOf = (spec: FactSpec | undefined) => (spec?.unit ? ` ${spec.unit}` : "");
function stepText(r: Reading, i: number, { here, there }: { here?: FactRow; there?: FactRow }): string {
	const step = r.plan.steps[i]!, manifest = r.manifests[i]!, kept = r.kept?.[i] ?? [], compare = step.compare;
	const words = Object.entries(manifest.params).filter(([name, spec]) => (spec.type === "text" || (spec.type === "list" && spec.item === "text")) && !isGiven(name, spec) && String(step.params[name] ?? "") && isUsed(spec, step.params, manifest)).map(([name]) => `${name} = ${brief(step.params[name])}${kept.includes(name) ? " (stayed from the picture before)" : ""}`);
	// What stands together in the picture is read together: a note under the wrong stage is not seen in two separate lists.
	const [heads, notes] = PAIRED.find(([a, b]) => { const [x, y] = [step.params[a], step.params[b]]; return Array.isArray(x) && Array.isArray(y) && x.length > 1 && y.length > 1; }) ?? [];
	const numbers = Object.entries(manifest.params).filter(([, spec]) => !(spec.type === "text" || (spec.type === "list" && spec.item === "text"))).map(([name]) => `${name} = ${brief(step.params[name])}`);
	const out = [`PICTURE ${i + 1}${r.plan.steps.length > 1 ? ` of ${r.plan.steps.length}` : ""}: ${r.line(manifest)}`, `WORDS IN IT: ${words.join("; ") || "none"}`, `SET: ${numbers.join(", ")}`];
	if (heads && notes) out.push(`STAND TOGETHER, so the second must be true of the first: ${(step.params[heads] as unknown[]).map((head, k) => `${head} - ${(step.params[notes] as unknown[])[k] ?? "(nothing)"}`).join("; ")}`);
	if (step.params.sketch === true) out.push("DRAWN AS A SKETCH: the amounts are made up and are not written in the picture. The words say longer and shorter, more and less, and none of these amounts.");
	if (compare) {
		const [left, right] = compare.first ? [compare.name, compare.other] : [compare.other, compare.name];
		out.push(`COMPARED: this side "${compare.name}"; the other side "${compare.other}" has ${Object.entries(compare.params).map(([name, value]) => `${name} = ${brief(value)}`).join(", ")}${compareMode(manifest, compare) === "halves" ? `. "${left}" stands first (left or on top), "${right}" second: words such as gains, loses, more, less must hold read in that order` : ""}`);
	}
	const formulas = Object.entries(manifest.params).filter(([name, spec]) => spec.type === "text" && isFormula(spec.default) && /x/.test(String(step.params[name] ?? "")) && !plainly(`${r.text} ${r.about}`).includes(plainly(String(step.params[name])))).map(([name]) => name);
	if (formulas.length) out.push(`${formulas.join(" and ")}: written by whoever wrote the words, so the numbers prove only that it was drawn. Does the real thing run this way at the start, in the middle and at the end? If the shape is made up, the caption or the axis says that it is a sketch.`);
	if (here) {
		const rows = Object.entries(here.facts).map(([name, value]) => {
			const spec = manifest.facts?.[name], other = there?.facts[name];
			return `- ${spec?.label.en ?? name}: ${show(value)}${unitOf(spec)}${there ? (same(value, other) ? " on both sides" : ` for "${compare!.name}", ${show(other ?? null)}${unitOf(spec)} for "${compare!.other}"`) : ""}`;
		});
		if (rows.length) out.push(`COMPUTED FROM IT:\n${rows.join("\n")}`);
		for (const [row, side] of [[here, compare?.name], [there, compare?.other]] as const) if (row?.course?.length) out.push(`FROM FIRST TO LAST${there ? `, "${side}"` : ""}:\n${row.course.map((c) => `- ${c.name}: starts at ${show(c.first)}, in the middle ${show(c.middle)}, ends at ${show(c.last)}; highest ${show(c.highest)} at ${c.x ? `${c.x} ` : ""}${show(c.highest_at)}, lowest ${show(c.lowest)} at ${c.x ? `${c.x} ` : ""}${show(c.lowest_at)}`).join("\n")}`);
	}
	for (const [row, side] of [[here, compare?.name], [there, compare?.other]] as const) { const ends = (row?.course ?? []).flatMap(endOf); if (ends.length) out.push(`WHERE ITS LINES END${there ? `, "${side}"` : ""}: ${ends.join("; ")}. Does the real thing end there too, or does it stay, or go on?${r.plan.steps.length > 1 ? " Does another picture here say otherwise?" : ""}`); }
	if (here?.drawn?.length) out.push(`DRAWN IN IT besides the words, in % of the picture (under 5 is hardly seen): ${here.drawn.map((one) => `${one.n > 1 ? `${one.n} x ` : ""}${one.color}, ${one.w} wide, ${one.h} high, ${one.at}`).join("; ")}`);
	if (r.chance?.[i]) out.push(r.chance[i]!);
	out.push(`ITS CAPTION: ${brief(step.caption)}`);
	return out.join("\n");
}
/** Where a line ends, when that says something of the real thing: back where it began, at nothing, at its highest. The box draws it so whatever the words are. */
function endOf({ name, first, last, highest, lowest, highest_at, lowest_at }: Course): string[] {
	const span = highest - lowest;
	if (!(span > 0)) return [];
	const near = (a: number, b: number) => Math.abs(a - b) <= 0.05 * span, far = Math.abs(highest - first) >= Math.abs(first - lowest) ? `up to ${show(highest)} at ${show(highest_at)}` : `down to ${show(lowest)} at ${show(lowest_at)}`;
	const where = near(last, first) ? `goes ${far} and ends where it began, at ${show(last)}` : near(last, 0) && lowest >= 0 ? "ends at nothing" : near(last, highest) ? "ends at its highest" : near(last, lowest) ? "ends at its lowest" : "";
	return where ? [`${brief(name)} ${where}`] : [];
}
/** What words for a color stand for, by the names that the engine gives them. */
const COLORS: readonly (readonly [string, RegExp])[] = [["grey", /\b(?:szar(?:y|a|e|ego|ej|ym|a|ych|ymi)|gr[ae]y)\b/], ["red", /\b(?:czerwon\w+|red)\b/], ["green", /\b(?:zielon\w+|green)\b/], ["blue", /\b(?:niebiesk\w+|blekitn\w+|blue)\b/], ["yellow", /\b(?:zolt\w+|yellow)\b/], ["orange", /\b(?:pomaranczow\w+|orange)\b/], ["purple", /\b(?:fioletow\w+|purple|violet)\b/], ["pink", /\b(?:rozow\w+|pink)\b/], ["white", /\b(?:bial(?:y|a|e|ego|ej|ym|ych|ymi)|white)\b/]];
/** Words that send the eye to something of a color of which the picture has only a trace, or nothing. A box that a model wrote was seen by nobody. */
function hardlySeen(r: Reading): { found: string[]; look: string[] } {
	const rows = sides(r.plan.steps, r.rows), drawn = rows.flatMap(({ here, there }) => [...(here?.drawn ?? []), ...(there?.drawn ?? [])]);
	if (!drawn.length || r.plan.steps.some((_, i) => !rows[i]?.here?.drawn)) return { found: [], look: [] };
	const out = { found: [] as string[], look: [] as string[] };
	for (const text of [...sentences(r.plan.say).filter(pointsAtPicture), ...r.plan.steps.map((step) => step.caption)]) for (const [color, as] of COLORS) {
		if (!as.test(flat(text))) continue;
		const sizes = drawn.filter((one) => one.color === color).map((one) => Math.max(one.w, one.h)), most = Math.max(0, ...sizes);
		if (most < 5) out.found.push(`${brief(text)} sends them to something ${color}, and ${sizes.length ? `the largest ${color} thing takes ${most}% of the picture: hardly anybody sees it` : `nothing ${color} is drawn`}. Point at something that is large in DRAWN IN IT.`);
		else if (sizes.some((size) => size < 5)) out.look.push(`${brief(text)} speaks of something ${color}. There are several of that color, and the smallest takes ${Math.min(...sizes)}% of the picture. Do the words mean one that can be seen?`);
	}
	return out;
}
export function checkPrompt(r: Reading): string {
	const rows = sides(r.plan.steps, r.rows), { found: certain, look } = found(r), list = (notes: string[]) => notes.slice(0, 10).map((note) => `- ${note}`).join("\n");
	return [
		`THEY ASKED:\n${quoted(r.text)}`,
		...(r.earlier?.length ? [`IT GOES ON FROM A PICTURE THAT WAS MADE FOR THESE WORDS; their numbers still hold where nothing new is said:\n${r.earlier.map((text) => quoted(text.slice(0, 600))).join("\n")}`] : []),
		...(r.about ? [`ABOUT THIS PART OF THE LESSON:\n${quoted(r.about.slice(0, 1500))}`] : []),
		...r.plan.steps.map((_, i) => stepText(r, i, rows[i]!)),
		`TITLE: ${brief(r.plan.title)}\nSAY: ${brief(r.plan.say)}`,
		...(r.plan.missing ? [`No ready picture shows all of it, and they are told so elsewhere. An explanation that goes beyond the picture is allowed; do not remove it. What a full picture would show, for the answer: ${quoted(r.plan.missing.slice(0, 400))}`] : []),
		...(certain.length ? [`THE PROGRAM FOUND:\n${list(certain)}`] : []),
		...(look.length ? [`LOOK AT THIS, it may be right:\n${list(look)}`] : []),
		`LANGUAGE of the words: ${r.lang ? NAMES[r.lang] : "the one they asked in"}.`,
	].join("\n\n");
}

// ---------------------------------------------------------------- a reading that makes things worse
/** The reader's complaint is only that the picture does not draw it. A complaint with a direction in it ("says it falls,
 * and the picture shows only a rise") is about a contradiction, whatever else it says. */
const UNDRAWN = /\bnie (?:pokazuje|widac|rysuje|ma)\b|\bpokazuj\w+ (?:tylko|jedynie)\b|\b(?:does not|doesn't) (?:show|draw|depict)\b|\bnot (?:shown|drawn|visible|there)\b|\bonly (?:shows|draws)\b|\bshows only\b/;
const DENIES = /\b(?:odwrot\w*|przeciw\w*|sprzecz\w*|zaprzecz\w*|rosni\w*|wzrost\w*|spad\w*|male\w*|wyzej|nizej|wyzsz\w*|nizsz\w*|najpierw|zamiast|opposite|contradict\w*|den(?:y|ies)|instead|ris\w+|fall\w*|grow\w*|drop\w*|high\w*|low\w*|larg\w+|small\w+|first|before|after|settles?|never)\b/;
const OPPOSES = /\b(?:odwrot\w*|przeciw\w*|sprzecz\w*|zaprzecz\w*|opposite|contradict\w*|den(?:y|ies))\b/;
const undrawn = (v: { why: string; kind: string }): boolean => (v.kind === "not there" && !OPPOSES.test(flat(v.why))) || ((v.kind === "" || v.kind === "opposite") && UNDRAWN.test(flat(v.why)) && !DENIES.test(flat(v.why)));
/** A step and, as another one, what its other side shows, with the names of both. */
const bothSides = (steps: readonly unknown[]): { params?: unknown }[] => steps.filter(isObject).flatMap((step) => [step, ...(isObject(step.compare) ? [{ params: step.compare.params }, { params: { name: step.compare.name, other: step.compare.other } }] : [])]);
const wordsIn = (steps: readonly { params?: unknown }[]): Set<string> => new Set(steps.flatMap(({ params }) => (isObject(params) ? Object.values(params) : [])).flat().filter((value): value is string => typeof value === "string").flatMap(subject));
/** Things of the request that stood in the picture and are gone from it, whatever the sentences beside it say. */
export function lostNames(asked: string, before: readonly { params?: unknown }[], after: readonly { params?: unknown }[]): string[] {
	const had = [...wordsIn(before)], has = [...wordsIn(after)];
	return [...new Set(subject(asked))].filter((word) => /\p{L}{3}/u.test(word) && had.some((one) => alike(one, word)) && !has.some((one) => alike(one, word)));
}
/** The same sentence in better grammar: its numbers and most of its words are still there. */
function sameSaid(old: string, now: string): boolean {
	const had = subject(old), has = subject(now), numbers = (text: string) => brief(numbersIn(text).map(({ n }) => n).sort((a, b) => a - b));
	return numbers(old) === numbers(now) && had.filter((word) => has.some((one) => alike(one, word))).length * 2 >= had.length;
}
/** Of these, the ones that do something in the caption ("the train moves", "until the yellow comes out"): that is told to be watched. A thing
 * that something is only said to mean ("its length tells of the distance") is knowledge, and needs no drawing. */
function actsUnseen(asked: string, step: Parameters<typeof notInPicture>[1]): string[] {
	const heads = step.caption.split(/[,;:.!?–—]\s*|\s(?:a|i|aż|gdy|kiedy|więc|and|until|when|while|so|as)\s/iu).flatMap((clause) => subject(clause).slice(0, 2));
	return notInPicture(asked, step).filter((word) => heads.some((head) => alike(head, subject(word)[0]!)));
}
/** "Not drawn" about a caption without a word for looking. A caption is about the picture, so the complaint counts when a thing they named
 * acts in the caption and the picture does not have it. Its place is taken only by one that speaks of what is there and says no less, and what they named
 * still stands beside the picture. A true caption about things that are drawn stays: that a relation between them is not drawn is no fault. */
function mended(asked: string, old: string, now: string, step: Pick<PlanStep, "params" | "controls" | "compare">, beside: string): boolean {
	const gone = actsUnseen(asked, { ...step, caption: old }), drawn = drawnWords(step), has = subject(now), stays = [...has, ...subject(beside)];
	return gone.length > 0 && !disclaims(now) && has.some((word) => drawn.some((one) => alike(one, word))) && has.length >= subject(old).length * 0.6
		&& subject(gone.join(" ")).every((word) => stays.some((one) => alike(one, word)));
}
/** A name that stands for one case: a row of numbers, a date they said, a proper name. Under the same amount a class in its place says something else
 * ("scattered numbers" win more often, "3 9 14" do not). More words may come to it. */
function renamed(asked: string, old: unknown, now: unknown, siblings: readonly unknown[], translated: boolean): boolean {
	if (typeof old !== "string" || typeof now !== "string" || !old.trim() || !now.trim()) return false;
	const digits = (text: string): string[] => text.match(/\d+/g) ?? [], had = digits(old);
	if (had.length && !digits(now).length && (!onlyNumber(old) || had.every((n) => digits(asked).includes(n) || numbersSaid(asked).includes(Number(n))))) return true;
	const first = /^\p{Lu}\p{Ll}{2,}/u.exec(old.trim())?.[0];
	const proper = !!first && (new RegExp(`(?<=[\\p{L}\\d,] )${first}(?!\\p{L})`, "u").test(asked) || siblings.some((one) => typeof one === "string" && /^\p{Ll}/u.test(one)));
	return proper && !translated && /^\p{Ll}/u.test(now.trim()) && !subject(old).some((word) => subject(now).some((one) => alike(one, word)));
}
/** Whether words that change nothing the program computes would still make another picture: a name at another thing, the two sides with each other's
 * names, an arrow the other way round, another choice or formula, another number in a label. Somebody has to read it again, as with new numbers. */
export function replaced(before: readonly PlanStep[], after: readonly PlanStep[], manifests: readonly Manifest[]): boolean {
	const plain = (text: string) => flat(text).replace(/\s+/g, " "), digits = (text: string) => brief(text.match(/\d+(?:[.,]\d+)?/g) ?? []);
	return before.length !== after.length || before.some((step, i) => {
		const next = after[i]!, manifest = manifests[i];
		if (!step.compare !== !next.compare) return true;
		const slots = ({ params, compare }: PlanStep): Map<string, string> => new Map([["", params], ["other ", compare?.params ?? {}], ["side ", compare ? { name: compare.name, other: compare.other } : {}]].flatMap(([side, all]) => Object.entries(all as Params).flatMap(([name, value]) => (Array.isArray(value) ? value : [value]).flatMap((item, k): [string, string][] => (typeof item === "string" ? [[`${side as string}${name} ${k}`, item]] : [])))));
		const old = slots(step), now = slots(next), group = (slot: string) => slot.replace(/ \d+$/, "").replace(/^side .*/, "side").replace(/^other /, "");
		return [...now].some(([slot, text]) => {
			const was = old.get(slot);
			if (was === undefined || plain(was) === plain(text)) return false;
			const spec = manifest?.params[group(slot)], drawn = !slot.startsWith("side ") && spec;
			if (drawn && (spec.type === "choice" || (spec.type === "text" && isFormula(spec.default)))) return true;
			if (digits(was) !== digits(text) || /\S\s*[>→]\s*\S/.test(text) || /\S\s+-\s+\S[^:]*(?::|$)/.test(was)) return true;
			return [...old].some(([place, one]) => place !== slot && group(place) === group(slot) && plain(one) === plain(text));
		});
	});
}
// ---------------------------------------------------------------- a repair is whole or none
/** The empty form, copied. */
export const isBlank = (value: unknown): boolean => value === "" || (Array.isArray(value) && !value.length) || (isObject(value) && Object.values(value).every(isBlank));
/** Keys of a step that were written one level too deep, among the parameters, in their own place. */
export function lifted(step: Record<string, unknown>, manifest?: Manifest): Record<string, unknown> {
	if (!isObject(step.params)) return step;
	const params = { ...step.params }, out: Record<string, unknown> = { ...step, params };
	for (const key of ["compare", "caption", "controls"]) {
		if (!Object.hasOwn(params, key) || (manifest && Object.hasOwn(manifest.params, key))) continue;
		if (out[key] === undefined || (out[key] !== null && isBlank(out[key]))) out[key] = params[key];
		delete params[key];
	}
	return out;
}
const STEP_KEYS = new Set(["box", "params", "compare", "caption", "controls"]);
/** The change of one step with every key in its place, or why it cannot be made as it is written. Half of a repair is a picture nobody meant:
 * new numbers on one side and the old ones on the other. `old`: the step whole. */
export function fitted(change: Record<string, unknown>, old: Pick<PlanStep, "params"> & Partial<PlanStep>, manifest: Manifest | undefined, may: { numbers: boolean; dropCompare: boolean } = { numbers: true, dropCompare: true }): { change: Record<string, unknown> } | { wrong: string } {
	const own = (name: string) => !!manifest && Object.hasOwn(manifest.params, name);
	// Parameters beside "params" instead of in it.
	const loose = Object.entries(change).filter(([name]) => !STEP_KEYS.has(name) && own(name)), next = lifted(loose.length ? { ...Object.fromEntries(Object.entries(change).filter(([name]) => !loose.some(([one]) => one === name))), params: { ...Object.fromEntries(loose), ...(isObject(change.params) ? change.params : {}) } } : change, manifest);
	const unknown = Object.entries(next).find(([name, value]) => !STEP_KEYS.has(name) && !isBlank(value) && value !== null);
	if (unknown) return { wrong: `"${unknown[0]}" is no part of a picture` };
	if (typeof next.box === "string" && next.box.trim() && next.box.trim() !== (old.box ?? next.box.trim())) return { wrong: `another box, ${next.box}` };
	if (next.params !== undefined && next.params !== null && !isObject(next.params) && !isBlank(next.params)) return { wrong: '"params" is no object' };
	const params = Object.fromEntries(Object.entries(isObject(next.params) ? next.params : {}).filter(([, value]) => value !== "" && value !== null));
	const unread = (all: Record<string, unknown>, where: string): string => {
		if (!manifest) return "";
		for (const [name, value] of Object.entries(all)) {
			const spec = own(name) ? manifest.params[name]! : undefined, read = spec && readParam(spec, value);
			if (!spec || !read) return `${where}${name}: there is no such parameter`;
			if ("wrong" in read) return `${where}${name} ${read.wrong}`;
			if (typeof read.value === "number" && Math.abs(Number(String(value).replace(",", ".").replace(/%$/, "")) - read.value) > Math.max(0.5, Math.abs(read.value) * 0.02)) return `${where}${name}: ${brief(value)} is out of range`;
			if (Array.isArray(value) && Array.isArray(read.value) && read.value.length !== value.length) return `${where}${name}: not every item can be shown`;
		}
		return "";
	};
	const bad = unread(params, "params.");
	if (bad) return { wrong: bad };
	if (next.compare !== null && isBlank(next.compare)) delete next.compare;
	const had = old.compare;
	let compare: Record<string, unknown> | null | undefined;
	if (next.compare === null) compare = had ? null : undefined;
	else if (next.compare !== undefined) {
		if (!isObject(next.compare) || (next.compare.params !== undefined && !isObject(next.compare.params))) return { wrong: '"compare" is no object with "params"' };
		const said = next.compare, given = Object.fromEntries(Object.entries(isObject(said.params) ? said.params : {}).filter(([, value]) => value !== "" && value !== null)), extra = Object.entries(said).find(([name, value]) => !["params", "name", "other", "first"].includes(name) && !isBlank(value));
		const wrong = extra ? `compare.${extra[0]}: there is no such key` : unread(given, "compare.params.");
		if (wrong) return { wrong };
		// Words of the other side that were not written again are still its words.
		const words = Object.fromEntries(Object.entries(had?.params ?? {}).filter(([name, value]) => !Object.hasOwn(given, name) && (typeof value === "string" || (Array.isArray(value) && typeof value[0] === "string"))));
		const text = (value: unknown, before: string | undefined) => (typeof value === "string" && value.trim() ? value : before);
		compare = { params: { ...(isObject(said.params) && !isBlank(said.params) ? words : had?.params ?? {}), ...given }, name: text(said.name, had?.name), other: text(said.other, had?.other) };
		if (!Object.keys(compare.params as object).length || !compare.name || !compare.other || compare.name === compare.other) return { wrong: '"compare" is not whole' };
		if (Object.entries(compare.params as object).every(([name, value]) => same(value, params[name] ?? old.params[name]))) return { wrong: '"compare" has the same values on both sides' };
	}
	if (compare === null && !may.dropCompare) return { wrong: "the comparison they asked for would be gone" };
	const there = compare === undefined ? had?.params : (compare?.params as Params | undefined), isNumbers = (name: string, value: unknown) => { const spec = manifest?.params[name]; return spec ? spec.type !== "text" && !(spec.type === "list" && spec.item === "text") : !/string/.test(typeof (Array.isArray(value) ? value[0] : value)); };
	if (!may.numbers) {
		const changed = (after: Record<string, unknown>, before: Record<string, unknown>) => Object.entries(after).some(([name, value]) => isNumbers(name, value) && !isAside(name) && !same(value, before[name]));
		if (changed(params, old.params) || compare === null || (compare && (!had || changed(compare.params as Params, { ...old.params, ...had.params })))) return { wrong: "nothing was found that asks for other numbers" };
	}
	if (there) for (const [name, value] of Object.entries(params)) {
		const before = old.params[name];
		if (!Array.isArray(value) || Object.hasOwn(there, name) || same(value, before)) continue;
		const others = Array.isArray(before) ? value.filter((item, k) => !same(item, before[k])).length : value.length;
		if (isNumbers(name, value) || (compare === undefined && (!Array.isArray(before) || before.length !== value.length || others * 2 > value.length))) return { wrong: `${name} is drawn on both sides, and the other one has no value of its own` };
	}
	// Lists that stood item by item beside each other still do, on both sides.
	for (const [before, after] of [[old.params, { ...old.params, ...params }], ...(there ? [[{ ...old.params, ...had?.params }, { ...old.params, ...params, ...there }]] : [])] as [Params, Params][]) {
		const lists = Object.keys(after).filter((name) => Array.isArray(after[name]) && (after[name] as unknown[]).length > 1 && Array.isArray(before[name])), long = (all: Params, name: string) => (all[name] as unknown[]).length;
		for (const a of lists) for (const b of lists) if (a < b && long(before, a) === long(before, b) && long(after, a) !== long(after, b)) return { wrong: `${a} and ${b} would no longer stand item by item beside each other` };
	}
	const { box: _box, params: _params, compare: _compare, ...rest } = next;
	return { change: { ...rest, ...(Object.keys(params).length ? { params } : {}), ...(compare === undefined ? {} : { compare }) } };
}
/** What `guarded` needs to know to tell whether a repair can be made, and was called for. */
export interface Ground { manifests?: readonly Manifest[]; /** False: the program found nothing of which a "found" could speak. */ found?: boolean; /** They set one side against another. */ contrast?: boolean; /** Per step: what only the narrow picture cuts (cutWhenNarrow). */ narrow?: readonly ReadonlySet<string>[] }
/** The corrections without those that would take something true away: an explanation because it is not drawn, the answer for
 * "this is not shown here", a thing the learner named, one case for a whole class. In "say", "not there" can be said only of words that send the eye to the
 * picture, or that give another number than it does (`strange`, from strangeNumbers): anything else is known from elsewhere, and stays. For a caption see `mended`.
 * `steps`: the pictures whole, because in a change the answer holds only what is new. */
export function guarded(asked: string, answer: Record<string, unknown>, verdict: { why: string; kind: string }, fix: Record<string, unknown>, strange: readonly string[] = [], whole: readonly PlanStep[] = [], ground: Ground = {}): Record<string, unknown> & { /** Per step: why its repair was not made. */ refused?: Record<number, string> } {
	const only = undrawn(verdict), another = (old: string) => numbersIn(old).some(({ n }) => strange.some((note) => note.startsWith(`${n} (the picture has`)));
	const kept = (value: unknown, old: unknown, isTitle = false, accept?: (old: string, now: string) => boolean): string => {
		if (typeof value !== "string" || !value.trim()) return "";
		if (only && typeof old === "string" && old.trim() && !accept?.(old, value)) {
			if (isTitle || !(pointsAtPicture(old) || another(old))) return "";
			// Only the sentences that look at the picture are mended; the answer beside them is not theirs.
			const stays = sentences(old).filter((part) => !pointsAtPicture(part) && !disclaims(part) && !another(part));
			if (stays.length) value = [...stays, ...sentences(value).filter((part) => pointsAtPicture(part) && !disclaims(part))].slice(0, 3).join(" ");
		}
		// Mending grammar is no licence to write something else.
		const now = value as string;
		if (verdict.kind === "wording" && typeof old === "string" && !sameSaid(old, now)) return "";
		if (!disclaims(now) || (typeof old === "string" && disclaims(old))) return now;
		const rest = sentences(now).filter((part) => !disclaims(part)).join(" ");
		// A sentence the numbers deny goes in any case.
		return verdict.kind === "opposite" || DENIES.test(flat(verdict.why)) ? rest || now : "";
	};
	const steps = Array.isArray(answer.steps) ? answer.steps as unknown[] : [], refused: Record<number, string> = {};
	const oldOf = (i: number): Pick<PlanStep, "params"> & Partial<PlanStep> => { const step = isObject(steps[i]) ? steps[i] : {}; return whole[i] ?? { ...(step as Partial<PlanStep>), params: (isObject(step.params) ? step.params : {}) as Params, ...(isObject(step.compare) ? { compare: step.compare as unknown as PlanStep["compare"] } : { compare: undefined }) } as PlanStep; };
	const may = { numbers: !/^(?:wording|language)$/.test(verdict.kind) && !(verdict.kind === "found" && ground.found === false), dropCompare: !ground.contrast || /^(?:opposite|question|not there)$/.test(verdict.kind) };
	// With one picture, its keys may stand beside "steps" instead of in it.
	const beside1 = Object.entries(fix).filter(([key]) => key !== "steps" && STEP_KEYS.has(key)), given = Array.isArray(fix.steps) ? fix.steps as unknown[] : [];
	const changes = (beside1.length && steps.length === 1 && isBlank(given[0] ?? "") ? [Object.fromEntries(beside1)] : given).map((change, i) => {
		if (!isObject(change) || !isObject(steps[i])) return change;
		const made = fitted(change, oldOf(i), ground.manifests?.[i], may);
		if ("change" in made) return made.change;
		refused[i] = made.wrong;
		return {};
	});
	fix = { ...Object.fromEntries(Object.entries(fix).filter(([key]) => !STEP_KEYS.has(key))), steps: changes };
	const next = corrected(answer, fix), lost = verdict.kind === "language" ? [] : lostNames(asked, bothSides(steps), bothSides(next.steps as unknown[]));
	const beside = `${String(answer.title ?? "")} ${String(answer.say ?? "")}`, translated = verdict.kind === "language";
	const made = changes.map((change: unknown, i) => {
		const step = steps[i];
		if (!isObject(change) || !isObject(step)) return change;
		const old = { ...oldOf(i).params } as Record<string, unknown>, holds = (all: unknown) => lost.some((word) => [...wordsIn([{ params: all }])].some((one) => alike(one, word)));
		const params: Record<string, unknown> = isObject(change.params) ? { ...change.params } : {};
		// Numbers belong to the list of names beside them, and the other side to this one: all of it or nothing.
		if (Object.keys(params).some((name) => holds({ [name]: old[name] })) || (change.compare !== undefined && holds(oldOf(i).compare?.params))) { refused[i] = `it would lose ${lost.join(", ")}`; return {}; }
		for (const [name, value] of Object.entries(params)) {
			const was = old[name];
			if (Array.isArray(value) && Array.isArray(was) && value.length === was.length) params[name] = value.map((item, k) => (renamed(asked, was[k], item, was, translated) ? was[k] : item));
			else if (renamed(asked, was, value, [], translated)) delete params[name];
		}
		const picture = whole[i] ?? { params: old as PlanStep["params"] }, there = oldOf(i).compare, side = isObject(change.compare) ? change.compare : {};
		const sign = Object.entries(params).map(([name, value]) => shrunkToSign(asked, old[name], value)).find(Boolean) ?? Object.entries(isObject(side.params) ? side.params : {}).map(([name, value]) => shrunkToSign(asked, there?.params[name] ?? old[name], value)).find(Boolean) ?? shrunkToSign(asked, [there?.name, there?.other], [side.name, side.other].filter(Boolean).length === 2 ? [side.name, side.other] : [there?.name, there?.other]);
		if (sign) { refused[i] = `"${sign}" in place of a word says nothing in the picture`; return {}; }
		// Only the narrow picture cuts it: the wide one keeps the word that was there.
		const short: Record<string, unknown> = {};
		if (verdict.kind === "found") for (const [name, value] of Object.entries(params)) if (ground.narrow?.[i]?.has(name) && !Object.hasOwn(there?.params ?? {}, name) && !same(value, old[name])) { short[name] = { of: old[name], as: value }; delete params[name]; }
		return { ...change, caption: verdict.kind === "wording" && typeof change.caption === "string" ? change.caption : kept(change.caption, step.caption, false, (was, now) => mended(asked, was, now, picture, beside)), params, ...(Object.keys(short).length ? { short } : {}) };
	});
	// Words written for a picture that does not come are not said beside the one that stays; nor beside the wide one, which keeps its words.
	const onlyNarrow = made.some((step) => isObject(step) && step.short) && made.every((step) => !isObject(step) || isBlank(step.params ?? {}) && step.compare === undefined);
	const without = Object.keys(refused).length > 0 || onlyNarrow;
	return { ...fix, title: without ? "" : kept(fix.title, answer.title, true), say: without ? "" : kept(fix.say, answer.say), steps: made, ...(Object.keys(refused).length ? { refused } : {}) };
}
const boxesOf = (plan: Plan) => plan.steps.map((step) => step.box).join();
/** Whether another plan is worse than the one it would replace: the answer is gone, or a named thing out of the same kind of picture. */
export const worse = (asked: string, before: Plan, after: Plan): boolean => (!!before.say.trim() && !after.say.trim()) || (disclaims(after.say) && !disclaims(before.say)) || boxesOf(before) === boxesOf(after) && lostNames(asked, bothSides(before.steps), bothSides(after.steps)).length > 0;
/** The complaint leaves what the words say about the picture standing: when nothing better comes, they stay too. */
export const harmless = (verdict: { why: string; kind: string; other?: string }): boolean => /^(?:question|lost|language|no answer|denies them|wording|found)$/.test(verdict.kind) || undrawn(verdict) || (!verdict.kind && !!verdict.other && !DENIES.test(flat(verdict.why)));
export interface Denied { title: boolean; /** Sentences of "say". */ say: string[]; captions: number[] }
const NOT_DENIED: Denied = { title: false, say: [], captions: [] };
const isDenied = (denied: Denied): boolean => denied.title || denied.say.length > 0 || denied.captions.length > 0;
/** Which sentences the complaint is about: those that the reader wrote anew or spoke of, those with another number than the picture. Undefined when
 * something is denied and it cannot be told what. Everything else that was said stays. */
export function deniedIn(r: Reading, verdict: Verdict & { ok: false }, only?: readonly number[]): Denied | undefined {
	const { plan } = r, all = sentences(plan.say), why = flat(verdict.why), fix = verdict.fix ?? {}, steps = Array.isArray(fix.steps) ? fix.steps as unknown[] : [];
	const crossing = lostCrossing(r).join(" "), meets = (text: string) => !!text.trim() && crossing.includes(brief(text));
	if (verdict.kind === "found" && crossing) return { title: false, say: all.filter(meets), captions: plan.steps.flatMap((step, i) => (meets(step.caption) ? [i] : [])) };
	if (harmless(verdict)) return NOT_DENIED;
	const strange = strangeNumbers(r).filter((note) => note.includes("the picture has")).map((note) => Number.parseFloat(note)), off = (text: string) => meets(text) || numbersIn(text).some(({ n }) => strange.includes(n));
	const about = subject(verdict.why).filter((word) => /\p{L}{3}/u.test(word)), hits = (text: string) => subject(text).filter((word) => about.some((one) => alike(one, word))).length;
	const nearest = (texts: readonly string[]) => { const best = Math.max(0, ...texts.map(hits)); return best >= 2 ? texts.filter((text) => hits(text) === best) : []; };
	const anew = (old: string, now: unknown) => typeof now === "string" && !!now.trim() && !sentences(now).some((part) => sameSaid(old, part));
	const captions = plan.steps.map((step) => step.caption), rewritten = captions.flatMap((caption, i) => (isObject(steps[i]) && anew(caption, steps[i].caption) ? [i] : []));
	const place = /\b(?:picture|obraz\w*|obrazk\w*) (\d)/.exec(why)?.[1], at = place ? Number(place) - 1 : /\b(?:first|pierwsz\w+) (?:caption|podpis)/.test(why) ? 0 : /\b(?:second|drug\w+) (?:caption|podpis)/.test(why) ? 1 : -1;
	const spoken = /\b(?:captions?|podpis\w*)\b/.test(why) ? (captions.length === 1 ? [0] : captions[at] !== undefined ? [at] : nearest(captions).map((text) => captions.indexOf(text))) : [];
	const saying = /\b(?:say|sentences?|zdani\w*)\b/.test(why) ? (all.length === 1 ? all : nearest(all)) : [];
	const denied: Denied = {
		title: anew(plan.title, fix.title) || /\b(?:title|tytul\w*)\b/.test(why) || off(plan.title),
		say: all.filter((part) => (typeof fix.say === "string" && anew(part, fix.say)) || saying.includes(part) || off(part)),
		captions: [...new Set([...rewritten, ...spoken, ...captions.flatMap((caption, i) => (off(caption) ? [i] : []))])].filter((i) => !only || only.includes(i)),
	};
	return isDenied(denied) ? denied : undefined;
}
/** Something is denied, and nobody can say which sentence: the ones that claim a direction, an order or an amount, else those about the picture. */
export function suspects(r: Reading, kind: string): Denied {
	const all = sentences(r.plan.say), captions = r.plan.steps.map((step) => step.caption), claims = (text: string) => DENIES.test(flat(text)) || numbersIn(text).length > 0;
	const of = (as: (text: string) => boolean): Denied => ({ title: as(r.plan.title), say: all.filter(as), captions: captions.flatMap((caption, i) => (as(caption) ? [i] : [])) });
	const claimed = kind === "opposite" ? of(claims) : NOT_DENIED;
	return isDenied(claimed) ? claimed : { ...of(pointsAtPicture), title: false, captions: captions.map((_, i) => i) };
}
/** The sentence that the reader copied, in its place. */
export function deniedBy(plan: Plan, sentence: string): Denied | undefined {
	const is = (text: string) => !!text.trim() && (text.trim() === sentence.trim() || (subject(text).length > 0 && sameSaid(text, sentence) && sameSaid(sentence, text)));
	const denied: Denied = { title: is(plan.title), say: sentences(plan.say).filter((part) => is(part)), captions: plan.steps.flatMap((step, i) => (is(step.caption) ? [i] : [])) };
	return isDenied(denied) ? denied : undefined;
}
/** The reader wants another picture although this one only leaves something out, which is known already. */
export const knownGap = (verdict: { why: string; kind: string }, plan: Plan): boolean => !!plan.missing && undrawn(verdict);

// ---------------------------------------------------------------- the answer
export type Verdict = ({ ok: true } | { ok: false; why: string; kind: string; /** Laid over the planner's answer. */ fix?: Record<string, unknown>; other?: string }) & { /** What they saw or felt and "say" leaves out, as the reader itself wrote down. */ open?: string[]; /** And what it denies. */ denied?: string[]; /** What it found nowhere in the picture. */ nowhere?: string; /** A line that the real thing ends elsewhere. */ ends?: string; /** A reason that proves the opposite of what it is given for. */ against?: string; /** A new "say" from the second look; it takes nothing away, so nothing guards it. */ say?: string };
/** Undefined: no answer that can be read. */
export function verdictOf(answer: string): Verdict | undefined {
	const said = jsonIn(answer, "wrong");
	if (!isObject(said)) return /^\W*ok\b/i.test(answer) ? { ok: true } : undefined;
	const noted = (as: RegExp) => (isObject(said.told) ? Object.entries(said.told).filter(([, value]) => typeof value === "string" && as.test(value)).map(([thing]) => thing.slice(0, 120)).slice(0, 4) : []);
	const open = noted(/^\W*(?:left out|pomini\w*)/i), denied = noted(/^\W*(?:denied|zaprzecz\w*)/i), more = { ...(open.length ? { open } : {}), ...(denied.length ? { denied } : {}), ...note("nowhere", said.where, /\b(?:nowhere|nigdzie)\b/i), ...note("ends", said.ends, /\bOTHER\b/), ...note("against", said.reason, /\bopposite\b(?![^.]*\bsupports?\b)|\bprzeciwn\w+/i, /\bsupports?\b|\b(?:not|nie) (?:the )?(?:opposite|przeciwn\w+)/i) };
	function note(name: "nowhere" | "against" | "ends", value: unknown, as: RegExp, unless?: RegExp) { const text = typeof value === "string" ? value : value ? brief(value) : ""; return as.test(text) && !unless?.test(text) ? { [name]: text.slice(0, 300) } : {}; }
	const why = typeof said.wrong === "string" ? said.wrong.trim() : said.wrong ? brief(said.wrong) : "";
	// Small models write the word for "nothing" instead of nothing.
	if (!why || /^\W*(?:none|nothing|no|ok|n\/a|null|nic|brak|-)\W*$/i.test(why)) return { ok: true, ...more };
	const other = typeof said.other === "string" ? said.other.trim() : "";
	return { ok: false, ...more, why: why.slice(0, 600), kind: typeof said.kind === "string" ? said.kind.trim().toLowerCase() : "", ...(other ? { other: other.slice(0, 600) } : isObject(said.fix) ? { fix: said.fix } : {}) };
}
/** The verdict as it was meant: a word for "leave it" is no new text, and a repair in another language than theirs is none. */
export function sound(verdict: Verdict | undefined, r: Reading): Verdict | undefined {
	if (!verdict || verdict.ok || !verdict.fix) return verdict;
	const { plan, lang } = r, none = (value: unknown, old = "") => typeof value === "string" && !!value.trim() && saysNothing(value, old);
	const texts = (value: unknown): string[] => (typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap(texts) : isObject(value) ? Object.values(value).flatMap(texts) : []);
	const { title, say, steps } = verdict.fix;
	// The words of a formula or a choice are English by right.
	const spoken = texts([title, say, ...(Array.isArray(steps) ? steps.map((step) => (isObject(step) ? step.caption : "")) : [])]);
	if (lang && [...spoken, spoken.join(" "), texts(steps).filter((text) => !isFormula(text)).join(" ")].some((text) => wrongLanguage(text, lang))) return { ...verdict, fix: {} };
	const bare = (all: unknown): unknown => (isObject(all) ? Object.fromEntries(Object.entries(all).filter(([, value]) => !(typeof value === "string" && leavesIt(value)))) : all);
	return { ...verdict, fix: { ...verdict.fix, title: none(title, plan.title) ? "" : title, say: none(say, plan.say) ? "" : say, ...(Array.isArray(steps) ? { steps: steps.map((step, i) => (!isObject(step) ? step : { ...step, ...(none(step.caption, plan.steps[i]?.caption) ? { caption: "" } : {}), ...(isObject(step.params) ? { params: bare(step.params) } : {}), ...(isObject(step.compare) ? { compare: { ...bare(step.compare) as object, ...(isObject(step.compare.params) ? { params: bare(step.compare.params) } : {}) } } : {}) })) } : {}) } };
}
/** Most of its words stand in the picture or beside it: the topic, or a thing that is dealt with. */
function stands(thing: string, plan: Plan): boolean {
	const words = subject(thing).filter((word) => /\p{L}{3}/u.test(word)), has = [...subject([plan.title, plan.say, ...plan.steps.map((step) => step.caption)].join(" ")), ...wordsIn(plan.steps)];
	return words.length > 0 && words.filter((word) => has.some((one) => alike(one, word))).length * 2 >= words.length;
}
export interface Question { id: "ends" | "denied" | "against" | "rule" | "nowhere" | "left" | "longer"; ask: string; /** The verdict with the answer in it, or as it was. */ put(answer: string): Verdict }
/** The next thing that the reader has to look at once more, if there is any: it wrote down that the words deny or leave out something they saw, that a reason
 * proves the opposite or that the caption speaks of nothing in the picture, and called all well; or it made a rule out of one try. */
export function question(verdict: Verdict, r: Reading, asked: ReadonlySet<string> = new Set()): Question | undefined {
	const fix = verdict.ok ? {} : verdict.fix;
	if (!fix) return undefined;
	const written = (answer: string, most: number): string => {
		const said = jsonIn(answer, "sentence"), text = isObject(said) && typeof said.sentence === "string" ? said.sentence.trim() : "";
		return /^\W*(?:no|nie|none)\W*$/i.test(text) || text.length > most || disclaims(text) || saysNothing(text, r.plan.say) || (r.lang && wrongLanguage(text, r.lang)) ? "" : text;
	};
	const says = (say: string, why: string): Verdict => (!say ? verdict : verdict.ok ? { ...verdict, ok: false, why, kind: "denies them", fix: {}, say } : { ...verdict, say });
	const now = verdict.say ?? r.plan.say, plan = { ...r.plan, say: now };
	const spoken = typeof fix.say === "string" && !!fix.say.trim(), denied = spoken ? undefined : verdict.denied?.[0], left = spoken ? undefined : verdict.open?.find((thing) => !stands(thing, plan));
	const steps = Array.isArray(fix.steps) ? fix.steps as unknown[] : [], chance = !!r.chance?.some(Boolean);
	const fields = [
		{ old: r.plan.title, now: fix.title, one: chance, put: (text: string) => ({ ...fix, title: text }) }, { old: r.plan.say, now: fix.say, one: chance, put: (text: string) => ({ ...fix, say: text }) },
		...r.plan.steps.map((step, i) => ({ old: step.caption, now: isObject(steps[i]) ? steps[i].caption : "", one: !!r.chance?.[i], put: (text: string) => ({ ...fix, steps: steps.map((one, k) => (k === i && isObject(one) ? { ...one, caption: text } : one)) }) })),
	];
	const rule = fields.find(({ old, now, one }) => one && typeof now === "string" && now.trim() && hedged(old) && !hedged(now));
	const lost = verdict.nowhere ? r.plan.steps.findIndex((step) => step.caption && actsUnseen(r.text, step).length) : -1, recaptioned = steps.some((step) => isObject(step) && typeof step.caption === "string" && !!step.caption.trim());
	const longer = r.plan.steps.findIndex(onlyLonger);
	const all: (Question | false | undefined | "")[] = [
		// No other words help here, the box draws this end by itself: the picture has to be another one.
		!!verdict.ends && verdict.ok && {
			id: "ends", ask: `You noted about where the lines end: ${brief(verdict.ends)}. Would a learner take something untrue from that end? Write in one sentence what the picture shows and what the real thing does instead. Answer NO if it only ends earlier, if the words say so, or if the difference is one of size.`,
			// Said to the planner, not to the learner: in whatever language.
			put: (answer) => { const said = jsonIn(answer, "sentence"), why = isObject(said) && typeof said.sentence === "string" && !/^\W*(?:no|nie|none)?\W*$/i.test(said.sentence) ? said.sentence.trim().slice(0, 400) : ""; return why ? { ok: false, kind: "opposite", why, other: "The box draws this end by itself, whatever the words are: take a box whose line ends as the real thing does, or leave this picture out if the others answer without it." } : verdict; },
		},
		!!denied && {
			id: "denied", ask: `SAY denies what they saw or felt: ${brief(denied)}. It is true. Write the whole SAY anew, in at most three short sentences: first the answer to what they asked, and how it comes about that they see this. Answer NO if it is only something they believe, and wrong.`,
			put: (answer) => says(written(answer, 500), `the words deny what they saw: ${denied}`),
		},
		!!verdict.against && !spoken && {
			id: "against", ask: `You noted that the reason in SAY proves the opposite of what it is given for: ${brief(verdict.against)}. Write the whole SAY anew, in at most three short sentences: first the answer to what they asked, then a true reason that leads to it. Answer NO if the reason does support it.`,
			put: (answer) => says(written(answer, 500), `the reason proves the opposite: ${verdict.against}`),
		},
		rule && !verdict.ok && {
			id: "rule", ask: `${brief(rule.now)} makes a rule out of one try; ${brief(rule.old)} said "usually". Write it again, so that it tells what usually happens, with that word in it.`,
			put: (answer) => { const text = written(answer, 500); return text && hedged(text) ? { ...verdict, fix: rule.put(text) } : verdict; },
		},
		lost >= 0 && !recaptioned && {
			id: "nowhere", ask: `You noted that ITS CAPTION${r.plan.steps.length > 1 ? ` of picture ${lost + 1}` : ""}, ${brief(r.plan.steps[lost]!.caption)}, names what the picture has nowhere: ${brief(verdict.nowhere)}. Write a caption of at most 14 words that tells what can be watched in the picture and what it means for them. Answer NO if all of it is drawn there.`,
			put: (answer) => {
				const caption = written(answer, 160), change = r.plan.steps.map((_, k) => ({ ...(isObject(steps[k]) ? steps[k] : {}), ...(k === lost ? { caption } : {}) }));
				if (!caption || !mended(r.text, r.plan.steps[lost]!.caption, caption, r.plan.steps[lost]!, `${r.plan.title} ${now}`)) return verdict;
				return verdict.ok ? { ...verdict, ok: false, why: `the caption names what the picture does not have: ${verdict.nowhere}`, kind: "not there", fix: { steps: change } } : { ...verdict, fix: { ...fix, steps: change } };
			},
		},
		longer >= 0 && !recaptioned && {
			id: "longer", ask: `ITS CAPTION${r.plan.steps.length > 1 ? ` of picture ${longer + 1}` : ""}, ${brief(r.plan.steps[longer]!.caption)}, only says which bar is longer, and everybody sees that. Write a caption of at most 14 words that says what sets these things apart, or what it means for them, in words of THEY ASKED or SAY.`,
			put: (answer) => {
				const caption = written(answer, 160), change = r.plan.steps.map((_, k) => ({ ...(isObject(steps[k]) ? steps[k] : {}), ...(k === longer ? { caption } : {}) })), told = { ...plan, steps: r.plan.steps.map((step, k) => (k === longer ? { ...step, caption } : step)) };
				if (!caption || onlyLonger(told.steps[longer]!) || strangeNumbers({ ...r, plan: told }).length > strangeNumbers({ ...r, plan }).length) return verdict;
				return verdict.ok ? { ...verdict, ok: false, why: "the caption only says which bar is longer", kind: "wording", fix: { steps: change } } : { ...verdict, fix: { ...fix, steps: change } };
			},
		},
		!!left && {
			id: "left", ask: `They told this, and SAY leaves it out: ${brief(left)}. Write one short sentence for SAY about it. What they saw or felt: how it comes about. What they believe, and it is wrong, although it would explain what they saw: how much of it is true, in a kind way. Answer NO only if it is the topic itself, or if SAY answers it already.`,
			put: (answer) => {
				const text = wholeSentences(written(answer, 240), 160), all = sentences(now), at = all.findIndex((part, i) => i > 0 && pointsAtPicture(part));
				// After the answer, before what sends the eye to the picture.
				return says(text && all.splice(at === -1 ? all.length : at, 0, text) && all.join(" "), `the words leave out: ${left}`);
			},
		},
	];
	return all.find((one): one is Question => !!one && !asked.has(one.id));
}
/** The planner's answer with the corrections in it. Blank texts are the empty form, copied. */
export function corrected(answer: Record<string, unknown>, fix: Record<string, unknown>): Record<string, unknown> {
	const text = (value: unknown, old: unknown) => (typeof value === "string" && value.trim() ? value : old);
	const changes = Array.isArray(fix.steps) ? fix.steps : [];
	return {
		...answer, title: text(fix.title, answer.title), say: text(fix.say, answer.say),
		steps: (Array.isArray(answer.steps) ? answer.steps : []).map((step: unknown, i) => {
			const change = changes[i];
			if (!isObject(step) || !isObject(change)) return step;
			const params = isObject(change.params) ? Object.fromEntries(Object.entries(change.params).filter(([, value]) => value !== "" && value !== null)) : {};
			return { ...step, caption: text(change.caption, step.caption), params: { ...(isObject(step.params) ? step.params : {}), ...params }, ...("compare" in change && (change.compare === null || !isBlank(change.compare)) ? { compare: change.compare } : {}), ...(isObject(change.short) ? { short: change.short } : {}), ...(Array.isArray(change.controls) && change.controls.length ? { controls: change.controls } : {}) };
		}),
	};
}
