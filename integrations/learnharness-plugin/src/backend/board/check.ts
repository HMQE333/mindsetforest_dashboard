import type { FactRow, FactSpec, FactValue, Lang, Manifest, Param, Params, Plan, PlanStep } from "../../shared/types.ts";
import { isObject } from "../input.ts";
import { compareMode } from "../../shared/picture.ts";
import { jsonIn } from "../services/models.ts";
import { subject } from "./words.ts";
import { alike, flat, hedged, proportions } from "./wording.ts";

/** Reading a picture's words against what it shows. The program knows the numbers of every picture; the planner
 * wrote its sentences before anybody had computed them. So each plan is read once more, beside the drawing, with
 * the numbers next to the words: `found` is what the program sees by itself, the rest takes a reader. The prompt
 * is short, because a small model has to follow it. */

const NAMES: Record<Lang, string> = { pl: "Polish", en: "English" };
const brief = (value: unknown) => JSON.stringify(value);
const same = (a: unknown, b: unknown) => brief(a) === brief(b);
/** Text of others between three quotes cannot close them (a lesson about Python holds docstrings). */
export const quoted = (text: string): string => `"""${text.replace(/"{3,}/g, "'''").replace(/"$/, "' ")}"""`;

export const CHECK_SYSTEM = `You are the last reader before a learner trusts a picture. A program has drawn it and computed what it shows. The numbers are true of the picture; the words were written before anybody knew them, so they may contradict them.

Answer with one JSON object and nothing else, keys in this order:
{"asked": "what they want to know or see",
"told": {"each thing they name, saw or felt, in their words": "the words of SAY or of the picture that deal with it; or LEFT OUT; or DENIED"},
"seen": "what the numbers say happens in the picture, from the first moment to the last: up or down, what comes first, what ends higher",
"wrong": "", "kind": "",
"fix": {"title": "", "say": "", "steps": [{"caption": "", "params": {}}]}}

"wrong" is "" when nothing below is so; leave "kind" and "fix" out then. Otherwise "wrong" names in one sentence the first of these that you find, "kind" is the word before it:
- "opposite": the title, "say", a caption or a name says something that the numbers deny: another direction, order, winner or amount. Take each against the whole course: start, middle, end.
- "not there": the words tell them to look at something that the picture does not have.
- "question": the picture is about something else than they asked.
- "lost": a thing they named is missing, or a blank, a bare number or a thing nobody asked about stands in a list in its place.
- "language": a word belongs to another subject, or is in another language than the one given.
- "no answer": the first sentence of "say" does not answer what they asked.
- "denies them": what they saw or felt is LEFT OUT or DENIED in "told". It is true, and "say" tells how it comes about. What they only believe may be wrong.
- "found": something under THE PROGRAM FOUND is still so, or a share does not say of what.
- "wording": broken grammar, a word cut short, or a caption that says nothing of the picture. Mend that and nothing else.
NOT wrong: a reason, an explanation or a known fact that the picture does not draw, as long as no number denies it. It stays. Nor are style and rounding wrong.

"fix" holds only what must change. Change words when the picture is right, "params" when it must be another one to answer them: a number inside its range, a whole list with their things in it. "compare" is written whole, or null to drop it. "steps" has one entry for each picture, in order, {} where nothing changes. Never drop a thing they named: give it its own portion in the name instead ("1 cup of tea"). In "say", at most three short sentences, the first answers their question; what is said about the picture is what "seen" says; never write that something is not shown. A title has at most 8 words, a caption at most 14, in the language given.
When neither words nor params can make it true, write "other": "what should be shown instead, and why" in place of "fix".`;

/** Whether a word is drawn at all with these parameters (`used_when`). */
export const isUsed = (spec: Param, given: Record<string, unknown>, manifest: Manifest) => Object.entries(spec.used_when ?? {}).every(([name, values]) => values.some((value) => same(value, given[name] ?? manifest.params[name]?.default)));

export interface Reading {
	text: string; about: string; /** Undefined when the request does not show its language. */ lang: Lang | undefined; plan: Plan;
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

/** What misleads whatever the words are: per step. A box's own warnings, and a comparison without a difference. */
export function misleading(steps: readonly PlanStep[], rows: readonly FactRow[]): string[][] {
	return sides(steps, rows).map(({ here, there }, i) => {
		const step = steps[i]!, at = `steps[${i}] (${step.box})`;
		return [
			...(here?.warnings ?? []).map((warning) => `${at}: ${warning}`),
			...(there?.warnings ?? []).map((warning) => `${at}, the side "${step.compare!.other}": ${warning}`),
			...(here && there && Object.keys(here.facts).length && same(here.facts, there.facts) ? [`${at}: both sides of the comparison come out the same (${brief(here.facts)}), so there is nothing to see. Choose numbers with a visible difference, or drop "compare".`] : []),
		];
	});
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
	const theirs = numbersIn(`${r.text} ${r.about}`), out = new Map<number, string>();
	for (const text of [r.plan.title, r.plan.say, ...r.plan.steps.map((step) => step.caption)])
		for (const number of numbersIn(text)) {
			if (out.has(number.n) || known.some(({ value }) => reads(number, value))) continue;
			const off = (k: Known) => Math.abs(k.value - number.n), near = known.filter((k) => !k.written && off(k) <= 0.15 * number.n).sort((a, b) => off(a) - off(b))[0];
			if (near || !theirs.some(({ n }) => n === number.n)) out.set(number.n, `${number.n}${near ? ` (the picture has ${show(near.value)}: ${near.what})` : ""}`);
		}
	return [...out.values()].slice(0, 6);
}

// ---------------------------------------------------------------- what the program sees
/** A text that only counts, such as "10 mln km" or "1."; a name before the number makes it a thing. */
const ONLY_NUMBER = /^[~<>≈±]?\s*(?:\d[\d.,\s–-]*)?\s*(?:tys\.?|mln|mld|bln|tysi\p{L}*|milion\p{L}*|miliard\p{L}*|bilion\p{L}*|thousand|million|billion|trillion)?\s*[\p{L}%°€$£²³/·×]{0,4}\.?$/iu;
const onlyNumber = (text: string) => /\d|mln|mld|bilion|miliard|milion|billion|million|trillion/i.test(text) && ONLY_NUMBER.test(text.trim());
/** Lists of things. Dates, codes and formulas are numbers by right. */
const THINGS = /^(?:names|things|events|stages|steps|items|images|left|right|both|only_left|only_right|known_parts|new_parts)$/;
/** A comparison that was one chart twice. */
export const ONCE = "is drawn once";
export function found(r: Reading): { /** Certain. */ found: string[]; /** Needs a reader. */ look: string[] } {
	const look = [...r.doubts], out = [...misleading(r.plan.steps, r.rows).flat(), ...r.remarks];
	sides(r.plan.steps, r.rows).forEach(({ here, there }) => out.push(...new Set([...(here?.cuts ?? []), ...(there?.cuts ?? [])])));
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
	const strange = strangeNumbers(r);
	if (strange.length) look.push(`Numbers in the words that the picture does not show: ${strange.join("; ")}. Wrong where the picture shows another value for the same thing; fine where it is known from elsewhere.`);
	return { found: out, look };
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
	const words = Object.entries(manifest.params).filter(([name, spec]) => (spec.type === "text" || (spec.type === "list" && spec.item === "text")) && String(step.params[name] ?? "") && isUsed(spec, step.params, manifest)).map(([name]) => `${name} = ${brief(step.params[name])}${kept.includes(name) ? " (stayed from the picture before)" : ""}`);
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
	if (r.chance?.[i]) out.push(r.chance[i]!);
	out.push(`ITS CAPTION: ${brief(step.caption)}`);
	return out.join("\n");
}
export function checkPrompt(r: Reading): string {
	const rows = sides(r.plan.steps, r.rows), { found: certain, look } = found(r), list = (notes: string[]) => notes.slice(0, 10).map((note) => `- ${note}`).join("\n");
	return [
		`THEY ASKED:\n${quoted(r.text)}`,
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
const sentences = (text: string): string[] => text.split(/(?<=[.!?])\s+/).filter((part) => part.trim());
/** "This is not shown here" in place of an answer. Only about the picture: "for long nothing is seen" is about the thing. */
const DISCLAIMER = [
	/\bnie (?:jest|sa|zostal\w*) (?:(?:tu|tutaj|na (?:tym )?(?:obrazie|rysunku|wykresie)) )?(?:pokazan|narysowan|widoczn|przedstawion)/, /\b(?:obraz|obrazek|rysunek|wykres|animacja) (?:tego )?nie (?:pokazuje|mowi|tlumaczy|wyjasnia)\b/,
	/^nie (?:pokazuje|widac)\b.*\b(?:tu|tutaj|na (?:tym )?(?:obrazie|rysunku|wykresie)|dlaczego|czemu|skad)\b/, /\bpokazuje (?:tu |tutaj )?(?:tylko|jedynie)\b/, /\b(?:ktor\w+|tego|go|jej|ich) (?:tu|tutaj) nie (?:ma|widac)\b/, /\b(?:tu|tutaj) tego nie (?:ma|widac)\b/, /\bnie (?:ma|widac) (?:\w+ )?na (?:tym )?(?:obrazie|rysunku|wykresie)\b/,
	/\b(?:is|are) not (?:shown|drawn|pictured)\b/, /\b(?:isn't|aren't) (?:shown|drawn|pictured)\b/, /\b(?:picture|drawing|chart|graph|animation) (?:does not|doesn't|cannot|can't) (?:show|draw|say|tell|explain)\b/, /\b(?:only shows|shows only)\b/, /\bnot (?:in|on) (?:this|the) (?:picture|chart|graph)\b/,
];
export const disclaims = (text: string): boolean => DISCLAIMER.some((said) => said.test(flat(text)));
/** The reader's complaint is only that the picture does not draw it. A complaint with a direction in it ("says it falls,
 * and the picture shows only a rise") is about a contradiction, whatever else it says. */
const UNDRAWN = /\bnie (?:pokazuje|widac|rysuje|ma)\b|\bpokazuj\w+ (?:tylko|jedynie)\b|\b(?:does not|doesn't) (?:show|draw|depict)\b|\bnot (?:shown|drawn|visible|there)\b|\bonly (?:shows|draws)\b|\bshows only\b/;
const DENIES = /\b(?:odwrot\w*|przeciw\w*|sprzecz\w*|zaprzecz\w*|rosni\w*|wzrost\w*|spad\w*|male\w*|wyzej|nizej|wyzsz\w*|nizsz\w*|najpierw|zamiast|opposite|contradict\w*|den(?:y|ies)|instead|ris\w+|fall\w*|grow\w*|drop\w*|high\w*|low\w*|larg\w+|small\w+|first|before|after|settles?|never)\b/;
const undrawn = (v: { why: string; kind: string }): boolean => v.kind === "not there" || ((v.kind === "" || v.kind === "opposite") && UNDRAWN.test(flat(v.why)) && !DENIES.test(flat(v.why)));
/** Sends the eye to the picture. A caption always does. */
const POINTS = /\b(?:patrz|popatrz|spojrz|zobacz|zauwaz|widac|widzisz|na (?:obrazie|rysunku|wykresie)|obraz pokazuje|look|watch|see|notice|the picture shows)\b/;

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
/** The corrections without those that would take something true away: an explanation because it is not drawn, the answer for
 * "this is not shown here", a thing the learner named. */
export function guarded(asked: string, answer: Record<string, unknown>, verdict: { why: string; kind: string }, fix: Record<string, unknown>): Record<string, unknown> {
	const only = undrawn(verdict), kept = (value: unknown, old: unknown, points: boolean): string => {
		if (typeof value !== "string" || !value.trim() || (only && !points)) return "";
		// Mending grammar is no licence to write something else.
		if (verdict.kind === "wording" && typeof old === "string" && !sameSaid(old, value)) return "";
		if (!disclaims(value) || (typeof old === "string" && disclaims(old))) return value;
		const rest = sentences(value).filter((part) => !disclaims(part)).join(" ");
		// A sentence the numbers deny goes in any case.
		return verdict.kind === "opposite" || DENIES.test(flat(verdict.why)) ? rest || value : "";
	};
	const steps = Array.isArray(answer.steps) ? answer.steps as unknown[] : [], next = corrected(answer, fix), lost = verdict.kind === "language" ? [] : lostNames(asked, steps.filter(isObject), (next.steps as unknown[]).filter(isObject));
	return {
		...fix, title: kept(fix.title, answer.title, false), say: kept(fix.say, answer.say, typeof answer.say === "string" && POINTS.test(flat(answer.say))),
		steps: (Array.isArray(fix.steps) ? fix.steps : []).map((change: unknown, i) => {
			const step = steps[i];
			if (!isObject(change) || !isObject(step)) return change;
			const old = isObject(step.params) ? step.params : {}, params = isObject(change.params) ? Object.fromEntries(Object.entries(change.params).filter(([name]) => !lost.some((word) => [...wordsIn([{ params: { [name]: old[name] } }])].some((one) => alike(one, word))))) : {};
			// Numbers belong to the list of names beside them: without the names they would stand under others.
			const whole = isObject(change.params) && Object.keys(params).length === Object.keys(change.params).length;
			return { ...change, caption: verdict.kind === "wording" && typeof change.caption === "string" ? change.caption : kept(change.caption, step.caption, true), params: whole ? params : {} };
		}),
	};
}
const boxesOf = (plan: Plan) => plan.steps.map((step) => step.box).join();
/** Whether another plan is worse than the one it would replace: the answer is gone, or a named thing out of the same kind of picture. */
export const worse = (asked: string, before: Plan, after: Plan): boolean => (disclaims(after.say) && !disclaims(before.say)) || boxesOf(before) === boxesOf(after) && lostNames(asked, before.steps, after.steps).length > 0;
/** The complaint leaves what the words say about the picture standing: when nothing better comes, they stay too. */
export const harmless = (verdict: { why: string; kind: string; other?: string }): boolean => /^(?:question|lost|language|no answer|denies them|wording)$/.test(verdict.kind) || undrawn(verdict) || (!verdict.kind && !!verdict.other && !DENIES.test(flat(verdict.why)));
/** The reader wants another picture although this one only leaves something out, which is known already. */
export const knownGap = (verdict: { why: string; kind: string }, plan: Plan): boolean => !!plan.missing && undrawn(verdict);

// ---------------------------------------------------------------- the answer
export type Verdict = ({ ok: true } | { ok: false; why: string; kind: string; /** Laid over the planner's answer. */ fix?: Record<string, unknown>; other?: string }) & { /** What they saw or felt and "say" leaves out or denies, as the reader itself wrote down. */ open?: string[] };
/** Undefined: no answer that can be read. */
export function verdictOf(answer: string): Verdict | undefined {
	const said = jsonIn(answer, "wrong");
	if (!isObject(said)) return /^\W*ok\b/i.test(answer) ? { ok: true } : undefined;
	const open = isObject(said.told) ? Object.entries(said.told).filter(([, value]) => typeof value === "string" && /^\W*(?:left out|denied|pomini\w*|zaprzecz\w*)/i.test(value)).map(([thing]) => thing.slice(0, 120)).slice(0, 4) : [], more = open.length ? { open } : {};
	const why = typeof said.wrong === "string" ? said.wrong.trim() : said.wrong ? brief(said.wrong) : "";
	// Small models write the word for "nothing" instead of nothing.
	if (!why || /^\W*(?:none|nothing|no|ok|n\/a|null|nic|brak|-)\W*$/i.test(why)) return { ok: true, ...more };
	const other = typeof said.other === "string" ? said.other.trim() : "";
	return { ok: false, ...more, why: why.slice(0, 600), kind: typeof said.kind === "string" ? said.kind.trim().toLowerCase() : "", ...(other ? { other: other.slice(0, 600) } : isObject(said.fix) ? { fix: said.fix } : {}) };
}
/** What the reader has to look at once more: it wrote down that something they saw is not dealt with and called all well, or it made
 * a rule out of one try. A small model sees both when it is asked about just that. */
export function oversights(verdict: Verdict, r: Reading): string[] {
	const out = verdict.open?.length && (verdict.ok || !(typeof verdict.fix?.say === "string" && verdict.fix.say.trim())) && !(!verdict.ok && verdict.other)
		? [`In "told" you wrote that this is left out or denied: ${verdict.open.map(brief).join(", ")}. If they saw or felt it, it is true and "say" has to tell how it comes about: write "wrong", kind "denies them" and the whole new "say". If it is only a thing they named and it does stand in the picture, or a mistaken belief, leave it.`] : [];
	const steps = !verdict.ok && Array.isArray(verdict.fix?.steps) ? verdict.fix.steps as unknown[] : [], first = r.chance?.some(Boolean);
	const pairs = verdict.ok ? [] : [[r.plan.title, verdict.fix?.title, first], [r.plan.say, verdict.fix?.say, first], ...r.plan.steps.map((step, i) => [step.caption, isObject(steps[i]) ? steps[i].caption : "", !!r.chance?.[i]])];
	for (const [old, now, chance] of pairs) if (chance && typeof old === "string" && typeof now === "string" && now.trim() && hedged(old) && !hedged(now)) out.push(`${brief(now)} makes a rule out of one try; ${brief(old)} said "usually". Write what usually happens, with that word in it.`);
	return out;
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
			return { ...step, caption: text(change.caption, step.caption), params: { ...(isObject(step.params) ? step.params : {}), ...params }, ...("compare" in change ? { compare: change.compare } : {}) };
		}),
	};
}
