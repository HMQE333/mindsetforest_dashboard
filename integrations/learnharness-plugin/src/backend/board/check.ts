import type { FactRow, FactSpec, FactValue, Lang, Manifest, Param, Params, Plan, PlanStep } from "../../shared/types.ts";
import { isObject } from "../input.ts";
import { jsonIn } from "../services/models.ts";

/** Reading a picture's words against what it shows. The program knows the numbers of every picture; the planner
 * wrote its sentences before anybody had computed them. So each plan is read once more, beside the drawing, with
 * the numbers next to the words: `found` is what the program sees by itself, the rest takes a reader. The prompt
 * is short, because a small model has to follow it. */

const NAMES: Record<Lang, string> = { pl: "Polish", en: "English" };
const brief = (value: unknown) => JSON.stringify(value);
const same = (a: unknown, b: unknown) => brief(a) === brief(b);
/** Text of others between three quotes cannot close them (a lesson about Python holds docstrings). */
export const quoted = (text: string): string => `"""${text.replace(/"{3,}/g, "'''").replace(/"$/, "' ")}"""`;

export const CHECK_SYSTEM = `You are the last reader before a learner trusts a picture. A program has drawn it and computed what it shows. Those numbers are true of the picture. The words were written before anybody knew the numbers, so the words may be wrong.

Answer with one JSON object and nothing else, keys in this order:
{"asked": "what they want to see, and every thing or case they name",
"seen": "what the numbers say happens in the picture, from the first moment to the last: up or down, what comes first, what ends higher",
"wrong": "",
"fix": {"title": "", "say": "", "steps": [{"caption": "", "params": {}}]}}

"wrong" is "" when the picture can be trusted; leave "fix" out then. Otherwise "wrong" names in one sentence the first of these that you find:
1. The title, "say", a caption or a name tells something else than "seen": another direction, order, winner or amount. Take them one at a time, each against the numbers.
2. The picture answers another question than the one they asked.
3. A thing they named is missing, or a blank, a bare number or a thing nobody asked about stands in a list in its place.
4. A word belongs to another subject, or is in another language than the one given.
5. A share or percentage does not say of what.
6. Something under THE PROGRAM FOUND is still so.
Style, rounding, and what they did not ask for are not wrong. A picture that is true and answers them needs no change.

"fix" holds only what must change. Change words when the picture is right and a sentence is not. Change "params" when the picture must be another one to answer them: a number inside its range, a list with their things in it (write the whole list). "compare" is written whole, or null to drop it. "steps" has one entry for each picture, in order, {} where nothing changes. New sentences say only what "seen" says: a title of at most 8 words, "say" of one or two short sentences, a caption of at most 14 words, in the language given.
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
	if (r.contrast && !r.plan.steps.some((step) => step.compare)) look.push('They seem to set one side against another, and nothing is compared. Are both sides seen in the picture? If not, give one picture a "compare": {"params": {what differs on the other side}, "name": "this side", "other": "the other side"}.');
	const strange = strangeNumbers(r);
	if (strange.length) look.push(`Numbers in the words that the picture does not show: ${strange.join("; ")}. Wrong where the picture shows another value for the same thing; fine where it is known from elsewhere.`);
	return { found: out, look };
}

// ---------------------------------------------------------------- the prompt
const show = (value: FactValue): string => (value === null ? "never" : value === true ? "yes" : value === false ? "no" : typeof value === "number" ? String(Number(value.toPrecision(4))) : brief(value));
const unitOf = (spec: FactSpec | undefined) => (spec?.unit ? ` ${spec.unit}` : "");
function stepText(r: Reading, i: number, { here, there }: { here?: FactRow; there?: FactRow }): string {
	const step = r.plan.steps[i]!, manifest = r.manifests[i]!, kept = r.kept?.[i] ?? [], compare = step.compare;
	const words = Object.entries(manifest.params).filter(([name, spec]) => (spec.type === "text" || (spec.type === "list" && spec.item === "text")) && String(step.params[name] ?? "") && isUsed(spec, step.params, manifest)).map(([name]) => `${name} = ${brief(step.params[name])}${kept.includes(name) ? " (stayed from the picture before)" : ""}`);
	const numbers = Object.entries(manifest.params).filter(([, spec]) => !(spec.type === "text" || (spec.type === "list" && spec.item === "text"))).map(([name]) => `${name} = ${brief(step.params[name])}`);
	const out = [`PICTURE ${i + 1}${r.plan.steps.length > 1 ? ` of ${r.plan.steps.length}` : ""}: ${r.line(manifest)}`, `WORDS IN IT: ${words.join("; ") || "none"}`, `SET: ${numbers.join(", ")}`];
	if (compare) out.push(`COMPARED: this side "${compare.name}"; the other side "${compare.other}" has ${Object.entries(compare.params).map(([name, value]) => `${name} = ${brief(value)}`).join(", ")}`);
	if (here) {
		const rows = Object.entries(here.facts).map(([name, value]) => {
			const spec = manifest.facts?.[name], other = there?.facts[name];
			return `- ${spec?.label.en ?? name}: ${show(value)}${unitOf(spec)}${there ? (same(value, other) ? " on both sides" : ` for "${compare!.name}", ${show(other ?? null)}${unitOf(spec)} for "${compare!.other}"`) : ""}`;
		});
		if (rows.length) out.push(`COMPUTED FROM IT:\n${rows.join("\n")}`);
		for (const [row, side] of [[here, compare?.name], [there, compare?.other]] as const) if (row?.course?.length) out.push(`FROM FIRST TO LAST${there ? `, "${side}"` : ""}:\n${row.course.map((c) => `- ${c.name}: starts at ${show(c.first)}, in the middle ${show(c.middle)}, ends at ${show(c.last)}; highest ${show(c.highest)} at ${c.x ? `${c.x} ` : ""}${show(c.highest_at)}, lowest ${show(c.lowest)} at ${c.x ? `${c.x} ` : ""}${show(c.lowest_at)}`).join("\n")}`);
	}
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
		...(r.plan.missing ? ["No ready picture shows all of it, and they are told so. What is only left out is not wrong; what is claimed and not shown is."] : []),
		...(certain.length ? [`THE PROGRAM FOUND:\n${list(certain)}`] : []),
		...(look.length ? [`LOOK AT THIS, it may be right:\n${list(look)}`] : []),
		`LANGUAGE of the words: ${r.lang ? NAMES[r.lang] : "the one they asked in"}.`,
	].join("\n\n");
}

// ---------------------------------------------------------------- the answer
export type Verdict = { ok: true } | { ok: false; why: string; /** Laid over the planner's answer. */ fix?: Record<string, unknown>; other?: string };
/** Undefined: no answer that can be read. */
export function verdictOf(answer: string): Verdict | undefined {
	const said = jsonIn(answer, "wrong");
	if (!isObject(said)) return /^\W*ok\b/i.test(answer) ? { ok: true } : undefined;
	const why = typeof said.wrong === "string" ? said.wrong.trim() : said.wrong ? brief(said.wrong) : "";
	// Small models write the word for "nothing" instead of nothing.
	if (!why || /^\W*(?:none|nothing|no|ok|n\/a|null|nic|brak|-)\W*$/i.test(why)) return { ok: true };
	const other = typeof said.other === "string" ? said.other.trim() : "";
	return { ok: false, why: why.slice(0, 600), ...(other ? { other: other.slice(0, 600) } : isObject(said.fix) ? { fix: said.fix } : {}) };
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
