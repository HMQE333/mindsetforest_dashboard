import type { Course, FactRow, FactSpec, FactValue, Lang, Manifest, Param, Params, Plan, PlanStep } from "../../shared/types.ts";
import { isObject } from "../input.ts";
import { compareMode } from "../../shared/picture.ts";
import { jsonIn, NO_IMAGE } from "../services/models.ts";
import { readParam } from "./params.ts";
import { isAside } from "./plan-checks.ts";
import { numbersSaid } from "./spoken-numbers.ts";
import { subject, wrongLanguage } from "./words.ts";
import { alike, disclaims, flat, leavesIt, namesGone, pointsAtPicture, proportions, saysNothing, sentences, wholeSentences, wrongColour } from "./wording.ts";

/** Reading a picture before a learner trusts it. The planner wrote its words before anybody had drawn or computed it. So each plan is
 * read once more, beside the drawing, by a model that is shown the finished film as one sheet of pictures, with the numbers and the words. A model
 * that takes no pictures reads the words against the numbers.
 * The program tells what it can compute; what is seen, and whether a sentence is good, is the reader's to say. Of an answer the program refuses only what
 * cannot be drawn, says nothing, or loses what the learner named, each part by itself. */

const NAMES: Record<Lang, string> = { pl: "Polish", en: "English" };
const brief = (value: unknown) => JSON.stringify(value);
const same = (a: unknown, b: unknown) => brief(a) === brief(b);
/** Text of others between three quotes cannot close them (a lesson about Python holds docstrings). */
export const quoted = (text: string): string => `"""${text.replace(/"{3,}/g, "'''").replace(/"$/, "' ")}"""`;

const TOLD = `"told": {"each thing they name, saw or felt, in their words": "the words of SAY or of the picture that deal with it; or LEFT OUT; or DENIED"}`;
/** A borrowed box brings parts and endings along; a chart stands for a thing without showing it. Written down for each, both are seen. */
const LIFE = `"halves": {"each picture, and each side of a comparison, by its name": "what happens there to their own thing, to its last place and word; then REAL when that is so in life, a sketch too, or FALSE and what is so"},
"thing": "what they want to see, or whose working they ask about; then DRAWN when it stands there as itself, NAMED when only words, points, bars or curves stand for it, NONE when they ask about amounts, dates, an order or a choice",
"order": "only for NAMED: a drawing of it, in English: what is on screen, what moves, what to drag, by which rule; true as the words are",`;
/** Closed questions about one list. Asked at large, "does anything contradict?", a reader goes over the picture and the sentences and never lays two of them side by side. */
const PAIRS = `"clash": "of EVERY WORD, two that cannot both be true, by their numbers, and which one is true; or NONE",
"short": "a short one that says something else than the longer one about the same thing (another time, end, cause, amount or owner, or what only one of two sides has), by their numbers; or NONE",
"color": "one that names a color and is drawn in another, or names what is gone or empty and is drawn as if it were there; or NONE",
"aloud": {"each line of SAID ALOUD, by its number": "TRUE; or FALSE: what is so"},`;
/** Three closed questions about each of four moments of a film that nobody has seen. Asked at large ("is anything wrong?"), readers looked at the last picture: five of six untruths of new
 * boxes stood in the first or the middle one. What is SEEN is written before the word that judges it, so a thing that hangs above another is noted although the end looks right. */
export const FRAMES = `"frames": {"first": {"touch": "", "where": "", "numbers": ""}, "middle": {the same three}, "last": {the same three}, "narrow": {the same three, of the narrow view}}`;
export const HOW_TO_LOOK = `"frames" is filled for the first moment, one in the middle of the motion, the last one, and the narrow view. Each answer says first what you SEE there, then one word in capitals:
- "touch": of each thing that presses, strikes, heats, feeds, holds or enters another: the space between the two now, and what the other one does already. FITS; EARLY when the other one bends, moves, lights up or changes while there is still space; APART when they ought to meet by now and do not; NONE when nothing acts on anything.
- "where": where each single thing is, what it is joined to or passes through, and its color. FITS; TWICE when one thing is in two places; JOINED when it is fastened to, or grows out of, another thing than the words name, or a link that they name is passed by; SOLID when it goes through what is closed; COLOR when a thing has another color than it had or has in life, and nothing says why.
- "numbers": each number and state that is written now, and what the thing it speaks of does in this moment. FITS; DENIED when the motion, or another one written now, says something else; NONE when none is written.`;
const ASKED_OF_FRAMES = ["touch", "where", "numbers"] as const, ODD = /\b(?:EARLY|APART|TWICE|JOINED|SOLID|COLOR|DENIED)\b/;
/** What was noted there. `whole`: every moment was answered, with something seen and not with the bare word. */
export function framesIn(said: unknown): { odd: string[]; whole: boolean } {
	const moments = isObject(said) ? Object.entries(said).filter((entry): entry is [string, Record<string, unknown>] => isObject(entry[1])) : [];
	const answers = moments.map(([moment, all]) => ({ moment, all: ASKED_OF_FRAMES.map((what) => [what, typeof all[what] === "string" ? (all[what] as string).trim() : ""] as const) }));
	return { odd: answers.flatMap(({ moment, all }) => all.filter(([, text]) => ODD.test(text)).map(([, text]) => `${moment}: ${text}`)), whole: answers.length >= 4 && answers.every(({ all }) => all.every(([, text]) => /\bNONE\b/.test(text) || (text.match(/\p{Ll}{2,}/gu)?.length ?? 0) >= 2)) };
}
const FORM = `"wrong": "", "kind": "", "denied": [],
"fix": {"title": "", "say": "", "steps": [{"caption": "", "look": "", "params": {}, "compare": {"params": {}, "name": "", "other": ""}}]}}`;
const RULES = `"wrong" is "" when none of these is so; then leave the rest out. Otherwise it names in one sentence the gravest that you find, "kind" is the word before it:
- "picture": a half or a line aloud is FALSE; the drawing shows something untrue, or something else than the words, and new numbers or another picture would show it right; or two pictures here contradict each other.
- "clash": what you noted under "clash", "short" or "color". Mend the one that is untrue, where it stands: in SAY, a caption, or a name in "params". A name that denies the color it stands in needs another picture: "other".
- "opposite": the title, "say", a caption or a name says something that the picture or its numbers deny: another direction, order, winner or amount, at any moment; an analogy says of the known thing what it does not do.
- "not there": a LOOK or a caption sends them to something that its own picture does not have.
- "question": the picture is about something else than they asked.
- "lost": a thing they named is missing.
- "language": a word belongs to another subject, or is in another language than the one given.
- "no answer": the first sentence of "say" does not answer what they asked.
- "denies them": what they saw or felt is LEFT OUT or DENIED in "told". It is true, and "say" tells how it comes about. A wrong belief is answered too. What is added for one LEFT OUT rests only on their words and SAY, or stays out.
- "found": something under THE PROGRAM FOUND is still so.
- "wording": broken grammar, a word cut short, or a caption that says nothing. Mend that and nothing else.
NOT wrong: a reason, an explanation or a known fact that the picture does not draw, as long as nothing denies it. It stays. Nor are style and rounding. When in doubt, it stays as it is.

"denied" holds each sentence of the title, SAY, a LOOK or a caption that is false, copied word for word; it is empty when none is false.
"fix" holds only what must change: words when the picture is right, "params" when it must be another one, a number inside its range, a whole list with their things in it. "compare" stands beside "params", whole: a list that you change here and that the other side shows too gets its own value there; null drops it; leave it out when it stays. "steps" has one entry for each picture, in order, {} where nothing changes. Never drop a thing they named: give it its own portion in the name instead ("1 cup of tea"). What holds for the whole picture (for the same distance, for whom, per how many) goes into the title or the caption, never into a unit. In a sketch the words give no amount that neither they nor the lesson gave, and it stays a sketch. A word that is cut gives way to a shorter whole word that means the same, never to a letter or an abbreviation; if there is none, leave it. In "say", at most three short sentences, the first answers their question; never write that something is not shown. What tells them to look at a picture is no part of "say": it is the "look" of that picture, one sentence. A title has at most 8 words, a caption at most 14, in the language given.
When neither words nor params can make it true, write "other": "what should be shown instead, and why" in place of "fix".`;

/** For a model that is shown the picture. */
export const SIGHT_SYSTEM = `You are the last reader before a learner trusts a picture. LOOK at it first. Each image is one picture of the board: moments of its film from left to right, each with its time above it; the largest is how it ends, and that is what stays on the screen. Under it stand the numbers that the program computed, and the words, which were written before anybody had seen the picture.

Answer with one JSON object and nothing else, keys in this order:
{"sees": "one line, from the images alone: what happens, from first to last. If no image reached you: ${NO_IMAGE}",
"words": "YES if that is what the title, SAY, each caption and each name say; else what differs",
"asked": "YES if it is what they wanted to see or know; else what is missing",
${TOLD},
${LIFE}
${PAIRS}
${FORM}

How to look: what moves, where does it come from and where does it go? What holds, pushes, catches or carries something touches it. A level, a bar or a line stands as high as the words say: what "hardly recovers" is not nearly full. What the words send the eye to can be found. Where two pictures have the same quantity, they agree at the marked places and at their ends. Where a line ends, the real thing ends there too, or goes on in the same way.

${RULES}`;
/** For one that takes no pictures. */
export const CHECK_SYSTEM = `You are the last reader before a learner trusts a picture. A program has drawn it and computed what it shows. The numbers are true of the picture; the words were written before anybody knew them.

Answer with one JSON object and nothing else, keys in this order:
{"asked": "what they want to know or see",
${TOLD},
"seen": "what the numbers say happens in the picture, from first to last: up or down, what comes first, what ends higher",
"ends": "for each line under WHERE ITS LINES END: where the real thing ends, then SAME or OTHER; or NONE",
"where": "for each thing ITS CAPTION names, the word, line or number of the picture that is it, or NOWHERE",
"halves": {"each picture, and each side of a comparison, by its name": "what its line and numbers say happens there to their own thing, to its end; then REAL when that is so in life, a sketch too, or FALSE and what is so"},
"reason": "the reason SAY gives, and whether it SUPPORTS the claim of SAY or proves the OPPOSITE; or NONE",
${PAIRS}
${FORM}

${RULES}`;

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
	/** What the program worked out with the rule of the picture before (what-if.ts), and what was said beside that picture. */
	rule?: string | undefined;
	/** The question with which the passage of the lesson leaves the learner. */
	lessonAsks?: string | undefined;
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
/** Steps whose comparison shows the same thing twice, as far as the numbers and the words tell. Whoever sees the two drawings may still find a difference. */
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
export function strangeNumbers(r: Reading, computed = true): string[] {
	const known = sides(r.plan.steps, r.rows).flatMap((row, i) => (row.here || !computed ? numbersOf(r.plan.steps[i]!, r.manifests[i]!, row) : []));
	if (!known.length) return [];
	const theirs = [r.text, r.about, ...(r.earlier ?? [])].flatMap((text) => [...numbersIn(text).map(({ n }) => n), ...numbersSaid(text)]), out = new Map<number, string>();
	for (const text of [r.plan.title, r.plan.say, ...r.plan.steps.flatMap((step) => [step.caption, step.look ?? ""])])
		for (const number of numbersIn(text)) {
			if (out.has(number.n) || known.some(({ value }) => reads(number, value))) continue;
			const off = (k: Known) => Math.abs(k.value - number.n), near = known.filter((k) => !k.written && off(k) <= 0.15 * number.n).sort((a, b) => off(a) - off(b))[0];
			if (near || !theirs.includes(number.n)) out.set(number.n, `${number.n}${near ? ` (the picture has ${show(near.value)}: ${near.what})` : ""}`);
		}
	return [...out.values()].slice(0, 6);
}

/** Numbers that came into the sentences and that the picture does not hold, also when the engine has not told what it computes. */
export const invented = (before: Reading, after: Reading): string[] => { const had = strangeNumbers(before, false); return strangeNumbers(after, false).filter((note) => !had.includes(note)); };

// ---------------------------------------------------------------- what the program sees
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
/** A comparison that was one chart twice. */
export const ONCE = "is drawn once";
/** What can be computed, and nothing else: whether a word is well chosen or a thing can be seen is for the one who looks. */
export function found(r: Reading): { /** Certain. */ found: string[]; /** Needs a reader. */ look: string[] } {
	const { plan } = r, rows = sides(plan.steps, r.rows), out = [...misleading(plan.steps, r.rows).flat(), ...r.remarks], look = [...r.doubts];
	if (!plan.say.trim()) out.push('"say" is empty: write the answer to what they asked.');
	else if (disclaims(sentences(plan.say)[0]!)) out.push('The first sentence of "say" tells what the picture does not show. It has to answer what they asked, in plain words, also when the picture does not draw the answer.');
	for (const i of sameSides(plan.steps, r.rows, r.manifests)) look.push(`steps[${i}] (${plan.steps[i]!.box}): both sides of the comparison come out the same (${brief(rows[i]!.here!.facts)}). If they look the same too, there is nothing to see: choose values with a visible difference, or drop "compare".`);
	plan.steps.forEach((step, i) => {
		const at = `steps[${i}]`, { here, there } = rows[i]!, { names, values, unit, title } = step.params, amounts = Array.isArray(names) && Array.isArray(values);
		if (!step.caption.trim()) out.push(`${at}.caption is empty: write what to watch for.`);
		out.push(...cutsIn(here, there).map((cut) => `${cut}. A shorter whole word that means the same, or leave it: no letters, no abbreviation.`));
		if (!amounts) return;
		if (typeof unit === "string" && !`${unit}${String(title ?? "")}`.trim()) look.push(`${at}: nothing in the picture says what the bars measure. Write it in params.unit.`);
		if (typeof unit === "string" && /^\W*(?:%|proc\p{L}*\.?|percent)\W*$/iu.test(unit)) { const total = (values as number[]).reduce((a, b) => a + b, 0); if (total > 101) look.push(`${at}.params.values are in % and make ${show(total)} together, so they are not parts of one whole. Do the unit or the caption say % of what?`); }
		// What the words claim of the amounts, beside what the amounts are to each other.
		for (const side of [values, step.compare?.params.values]) if (Array.isArray(side) && !step.compare?.params.names)
			for (const { sentence, pairs } of proportions([plan.title, ...sentences(plan.say).flatMap((part) => part.split(/[;,]\s+(?=(?:a|ale|while|but|and)\s)/)), step.caption], names.map(String), side.map(Number)))
				look.push(`${brief(sentence)} speaks of a part or a multiple. In the picture ${pairs.join(", ")}. Is that what it says?`);
	});
	if (r.contrast && !plan.steps.some((step) => step.compare) && !r.doubts.some((doubt) => doubt.includes(ONCE))) look.push('They seem to set one side against another, and nothing is compared. Are both sides seen in the picture? If not, give one picture a "compare": {"params": {what differs on the other side}, "name": "this side", "other": "the other side"}.');
	out.push(...lostCrossing(r));
	plan.steps.forEach((step, i) => {
		for (const { text, color, beside, gone } of [...(rows[i]!.here?.texts ?? []), ...(rows[i]!.there?.texts ?? [])]) {
			const at = beside ?? color, note = wrongColour(text, at) ? `steps[${i}] (${step.box}): ${brief(text)} stands at something ${at}. A learner takes the color for the thing.` : "";
			if (note && !out.includes(note)) out.push(note);
			const solid = !gone && beside && namesGone(text) && !["black", "grey"].includes(beside) ? `steps[${i}] (${step.box}): ${brief(text)} names what is not there. Is it drawn as something that is?` : "";
			if (solid && !look.includes(solid)) look.push(solid);
		}
		// Read along the arrows, the last one too.
		const ring = step.box === "cycle" ? step.params.stages : step.box === "feedback_loop" ? step.params.steps : undefined;
		if (Array.isArray(ring) && ring.length > 1 && [ring[0], ring.at(-1)].some((name) => DIRECTED.test(flat(String(name))))) look.push(`steps[${i}] (${step.box}): the last arrow leads from ${brief(ring.at(-1))} back to ${brief(ring[0])}. Is that so, as the two are named?`);
	});
	// Two halves, and the parts of many a new box, stand beside each other in one view and one below the other in the other.
	if (plan.steps.some((step, i) => compareMode(r.manifests[i]!, step.compare) === "halves" || (rows[i]!.here?.turned ?? r.manifests[i]!.origin === "user"))) for (const part of [...sentences(plan.say), ...plan.steps.flatMap((step) => [step.caption, step.look ?? ""])]) if (BY_PLACE.test(flat(part))) look.push(`${brief(part)} names a side by its place. In the narrow view the two stand one above the other: say its name instead.`);
	const strange = strangeNumbers(r);
	if (strange.length) look.push(`Numbers in the words that the picture does not show: ${strange.join("; ")}. Wrong where the picture shows another value for the same thing; fine where it is known from elsewhere.`);
	return { found: out, look };
}

/** A stage that is not a thing or an amount but an amount going one way: "less hot water". Two of these in a row claim something. */
const DIRECTED = /\b(?:mniej|wiecej|wyz\w+|niz\w+|rosni\w+|spad\w+|malej\w+|ubyw\w+|przybyw\w+|(?:za)?grzej[ea]|stygni\w+|less|more|fewer|higher|lower|rises?|rising|falls?|falling|grows?|shrinks?|warms?|cools?)\b/;
const BY_PLACE = /\b(?:po|z) (?:lewej|prawej)\b|\b(?:on|at|to) the (?:left|right)\b/;
const MEETS = /\b(?:przeci(?:ec|n)\w*|krzyzuj\w*|skrzyzowan\w*|zrownuj\w*|zrowna\w*|cross(?:es|ing|ings)?|intersect\w*)\b/, NOT = /\b(?:nie|nigdy|bez|poza|not|never|no|beyond|outside|without)\b/;
/** Two lines that do not meet in this picture, and words that send the eye to the place where they do. */
function lostCrossing(r: Reading): string[] {
	const rows = sides(r.plan.steps, r.rows);
	return r.plan.steps.flatMap((step, i) => {
		if (![rows[i]!.here, rows[i]!.there].some((row) => row?.facts.crossings === 0) || [rows[i]!.here, rows[i]!.there].some((row) => Number(row?.facts.crossings) > 0)) return [];
		const said = [step.caption, ...(step.look ? [step.look] : []), ...sentences(r.plan.say)].filter((part) => MEETS.test(flat(part)) && !NOT.test(flat(part)));
		return said.length ? [`steps[${i}]: the two lines meet nowhere in this picture, and these words send the eye there: ${said.map(brief).join(", ")}.`] : [];
	});
}
// ---------------------------------------------------------------- the prompt
/** Lists that are drawn side by side, item by item. */
const PAIRED = [["stages", "changes"], ["known_parts", "new_parts"], ["calls", "results"]] as const;
/** The default of a formula parameter looks like one. */
const isFormula = (text: string) => /[*^()/]/.test(text);
const plainly = (text: string) => text.toLowerCase().replace(/\s+/g, "");
const show = (value: FactValue): string => (value === null ? "not within the picture" : value === true ? "yes" : value === false ? "no" : typeof value === "number" ? String(Number(value.toPrecision(4))) : brief(value));
const unitOf = (spec: FactSpec | undefined) => (spec?.unit ? ` ${spec.unit}` : "");
export function pictureText(r: Reading, i: number, { here, there }: { here?: FactRow; there?: FactRow } = sides(r.plan.steps, r.rows)[i]!): string {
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
	if (r.chance?.[i]) out.push(r.chance[i]!);
	out.push(`ITS CAPTION: ${brief(step.caption)}${step.look ? `\nITS LOOK, what they are told to look at in it: ${brief(step.look)}` : ""}`);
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
/** A bare number of a scale is no word. */
const isWord = (text: string) => /\p{L}|%|°/u.test(text);
/** The words of a picture as they are drawn, from the top down, each with its color, that of the thing it stands at, and its place. */
export function drawnWords(rows: readonly FactRow[]): string[] {
	const seen = new Set<string>();
	return rows.flatMap((row) => [...(row.texts ?? [])].filter(({ text }) => isWord(text)).sort((a, b) => (b.at?.[1] ?? 0) - (a.at?.[1] ?? 0)).map(({ text, color, beside, at, gone }) => `${brief(text)}${beside && !["black", "white", "grey"].includes(beside) ? ` at something ${beside}` : !["white", "grey", "black"].includes(color) ? ` in ${color}` : ""}${gone ? ", an empty outline" : ""}${at ? ` (${at.map(Math.round).join("/")})` : ""}`)).filter((line) => !seen.has(line) && seen.add(line)).slice(0, 40);
}
/** The name of a drawn thing with the color that the thing has. */
const tinted = (row: FactRow | undefined) => (word: string): string => { const color = row?.tints?.find(({ name }) => brief(name) === word)?.color; return color ? `${word} ${color === "empty outline" ? "at an empty outline" : `at something ${color}`}` : word; };
/** Pictures whose lines say that one thing comes from, belongs to or lies in another. Such a line is a claim, and nobody hears it: a root was called "common ancestor", and the tree under it made two words
 * into relatives that are none. Each line is written out as the sentence that a learner reads off it, brothers together, for it is what they share that is claimed. */
export function aloud({ box, params }: Pick<PlanStep, "box" | "params">): string[] {
	const list = (name: string) => (Array.isArray(params[name]) ? (params[name] as unknown[]).map(String).filter((item) => item.trim()) : []), and = (all: string[]) => all.map(brief).join(" and ");
	if (box === "tree") {
		const under = new Map<string, { of: string; all: Set<string> }>();
		for (const path of list("paths")) { const names = path.split(/\s*(?:>|→|\/)\s*/).map((name) => name.trim()).filter(Boolean).slice(0, 4); for (let k = 1; k < names.length; k++) { const at = names.slice(0, k).join(" > "); if (!under.has(at)) under.set(at, { of: names[k - 1]!, all: new Set() }); under.get(at)!.all.add(names[k]!); } }
		return [...under.values()].map(({ of, all }) => (all.size > 1 ? `${and([...all])} come from, or are parts or kinds of, one and the same thing: ${brief(of)}, so they are related through it` : `${and([...all])} comes from, or is a part or kind of, ${brief(of)}`));
	}
	if (box === "parts_of_whole") { const parts = list("parts"), values = list("values").map(Number); return list("wholes").flatMap((whole, i) => { const has = parts.filter((_, k) => values[i * parts.length + k]! > 0); return has.length ? [`${brief(whole)} is made up of ${and(has)} and of nothing else`] : []; }); }
	if (box === "cut_open") return list("layers").slice(1).map((layer, i) => `${brief(layer)} lies right under ${brief(list("layers")[i])}`);
	if (box === "sets_overlap") { const [left, right] = [params.left, params.right].map(brief); return [...list("both").map((item) => `${brief(item)} is true of ${left} and of ${right}, in the same sense`), ...list("only_left").map((item) => `${brief(item)} is true of ${left} and not of ${right}`), ...list("only_right").map((item) => `${brief(item)} is true of ${right} and not of ${left}`)]; }
	return [];
}
/** Every word of the board in one numbered list, so that any two of them can be held against each other. */
export function everyWord(r: Reading): string {
	const rows = sides(r.plan.steps, r.rows), out: string[] = [], many = r.plan.steps.length > 1;
	out.push(`title: ${r.plan.title}`, ...sentences(r.plan.say).map((part) => `say: ${part}`));
	r.plan.steps.forEach((step, i) => {
		const { here, there } = rows[i]!, at = many ? `picture ${i + 1}, ` : "", drawn = here?.texts?.length ? drawnWords([here]) : undefined;
		out.push(`${at}caption: ${step.caption}`, ...(step.look ? [`${at}look: ${step.look}`] : []));
		const named = (all: Params) => Object.entries(all).filter(([name]) => { const spec = r.manifests[i]!.params[name]; return !!spec && (spec.type === "text" ? !isGiven(name, spec) && !isFormula(spec.default) : spec.type === "list" && spec.item === "text") && isUsed(spec, all, r.manifests[i]!); }).flatMap(([, value]) => value as string | string[]).filter((text) => text && isWord(text)).map(brief);
		const mine = drawn ?? named(step.params).map(tinted(here)), theirs = step.compare ? (there?.texts?.length ? drawnWords([there]) : named({ ...step.params, ...step.compare.params }).map(tinted(there))).filter((word) => !mine.includes(word)) : [];
		out.push(...mine.map((word) => `${at}in the picture${step.compare ? `, "${step.compare.name}"` : ""}: ${word}`), ...theirs.map((word) => `${at}in the picture, "${step.compare!.other}": ${word}`));
	});
	return out.slice(0, 70).map((line, k) => `${k + 1} ${line}`).join("\n");
}
export function checkPrompt(r: Reading): string {
	const rows = sides(r.plan.steps, r.rows), { found: certain, look } = found(r), list = (notes: string[]) => notes.slice(0, 10).map((note) => `- ${note}`).join("\n");
	return [
		`THEY ASKED:\n${quoted(r.text)}`,
		...(r.earlier?.length ? [`IT GOES ON FROM A PICTURE THAT WAS MADE FOR THESE WORDS; their numbers still hold where nothing new is said:\n${r.earlier.map((text) => quoted(text.slice(0, 600))).join("\n")}`] : []),
		...(r.rule ? [`${r.rule}\nA picture that comes to another end has another rule. Then SAY tells openly that the rule before was too simple, or no longer holds, and why; if it does not, that is "opposite".`] : []),
		...(r.about ? [`ABOUT THIS PART OF THE LESSON:\n${quoted(r.about.slice(0, 1500))}`] : []),
		...(r.lessonAsks ? [`THE LESSON LEAVES THIS QUESTION TO THE LEARNER, and nobody answers it for them, neither in the words nor in a picture: ${quoted(r.lessonAsks)}`] : []),
		...r.plan.steps.map((_, i) => pictureText(r, i, rows[i]!)),
		...(r.plan.steps.length > 1 ? ["The pictures stand on one board: the same quantity has the same value in each, at every place that both show."] : []),
		`TITLE: ${brief(r.plan.title)}\nSAY: ${brief(r.plan.say)}`,
		...(r.plan.missing ? [`No ready picture shows all of it, and they are told so elsewhere. An explanation that goes beyond the picture is allowed; do not remove it. What a full picture would show, for the answer: ${quoted(r.plan.missing.slice(0, 400))}`] : []),
		`EVERY WORD, numbered${r.rows.some((row) => row.texts?.length || row.tints?.length) ? "; behind a word its color or that of the thing it stands at, and where known its place in % from the left and from below" : ""}:\n${everyWord(r)}`,
		...(r.plan.steps.some((step) => aloud(step).length) ? [`SAID ALOUD, what a learner reads off the lines, circles and layers, together with the title and the caption:\n${r.plan.steps.flatMap((step) => [...aloud(step), ...(step.compare ? aloud({ ...step, params: { ...step.params, ...step.compare.params } }).filter((one) => !aloud(step).includes(one)) : [])]).slice(0, 24).map((line, k) => `${k + 1} ${line}`).join("\n")}`] : []),
		...(certain.length ? [`THE PROGRAM FOUND:\n${list(certain)}`] : []),
		...(look.length ? [`LOOK AT THIS, it may be right:\n${list(look)}`] : []),
		`LANGUAGE of the words: ${r.lang ? NAMES[r.lang] : "the one they asked in"}.`,
	].join("\n\n");
}

/** The empty form, copied. */
export const isBlank = (value: unknown): boolean => value === "" || (Array.isArray(value) && !value.length) || (isObject(value) && Object.values(value).every(isBlank));
/** Keys of a step that were written one level too deep, among the parameters, in their own place. */
export function lifted(step: Record<string, unknown>, manifest?: Manifest): Record<string, unknown> {
	if (!isObject(step.params)) return step;
	const params = { ...step.params }, out: Record<string, unknown> = { ...step, params };
	for (const key of ["compare", "caption", "look", "controls"]) {
		if (!Object.hasOwn(params, key) || (manifest && Object.hasOwn(manifest.params, key))) continue;
		if (out[key] === undefined || (out[key] !== null && isBlank(out[key]))) out[key] = params[key];
		delete params[key];
	}
	return out;
}
const STEP_KEYS = new Set(["box", "params", "compare", "caption", "look", "controls"]);
/** The change of one step with every key in its place, or why it cannot be made as it is written. Half of a repair is a picture nobody meant:
 * new numbers on one side and the old ones on the other. `old`: the step whole. */
export function fitted(change: Record<string, unknown>, old: Pick<PlanStep, "params"> & Partial<PlanStep>, manifest: Manifest | undefined): { change: Record<string, unknown> } | { wrong: string } {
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
	const there = compare === undefined ? had?.params : (compare?.params as Params | undefined), isNumbers = (name: string, value: unknown) => { const spec = manifest?.params[name]; return spec ? spec.type !== "text" && !(spec.type === "list" && spec.item === "text") : !/string/.test(typeof (Array.isArray(value) ? value[0] : value)); };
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
// ---------------------------------------------------------------- what of a correction is made
/** A step and, as another one, what its other side shows, with the names of both. */
const bothSides = (steps: readonly unknown[]): { params?: unknown }[] => steps.filter(isObject).flatMap((step) => [step, ...(isObject(step.compare) ? [{ params: step.compare.params }, { params: { name: step.compare.name, other: step.compare.other } }] : [])]);
const wordsIn = (steps: readonly { params?: unknown }[]): string[] => [...new Set(steps.flatMap(({ params }) => (isObject(params) ? Object.values(params) : [])).flat().filter((value): value is string => typeof value === "string").flatMap(subject))];
/** The same word in another case, person or tense: "wpłaca" and "wpłaciła". */
function kin(a: string, b: string): boolean {
	let n = 0;
	while (n < a.length && a[n] === b[n]) n++;
	return alike(a, b) || (n >= 4 && n >= 0.6 * Math.max(a.length, b.length));
}
/** Things of the request that stood in the picture and are gone from every label of it, and from what is said `beside` it. */
export function lostNames(asked: string, before: readonly { params?: unknown }[], after: readonly { params?: unknown }[], beside: readonly string[] = []): string[] {
	const had = wordsIn(before), has = [...wordsIn(after), ...beside.flatMap(subject)];
	return [...new Set(subject(asked))].filter((word) => /\p{L}{3}/u.test(word) && had.some((one) => alike(one, word)) && !has.some((one) => kin(one, word)));
}
/** A letter, or the beginning of a word, where a word stood: nobody can read that in the picture. Those that they use themselves, and those that were there, are fine. */
export function shrunkToSign(asked: string, was: unknown, now: unknown): string | undefined {
	const texts = (value: unknown) => (Array.isArray(value) ? value : [value]).filter((item): item is string => typeof item === "string"), words = (text: string): string[] => flat(text).match(/[\p{L}\d]+/gu) ?? [];
	const had = texts(was).flatMap(words), known = new Set([...had, ...words(asked)]);
	if (!had.some((word) => /\p{L}{4}/u.test(word))) return undefined;
	return texts(now).flatMap((text) => [
		// A single letter is a word ("w zimie", "I see") or a unit behind a number.
		...[...text.matchAll(/(?<![\p{L}\d])\p{L}\d?(?![\p{L}\d])/gu)].filter((m) => !/[\d/·]\s?$/.test(text.slice(0, m.index)) && !(/^[aiouwz]$/i.test(m[0]) && /^\s+(?:\p{L}{2}|\d)/u.test(text.slice(m.index + 1)))).map((m) => flat(m[0])),
		...words(text).filter((word) => /^\p{L}{2,}$/u.test(word) && !/^(?:tys|min|godz|sek|mies|proc|zl|mln|mld)$/.test(word) && had.some((long) => long.startsWith(word) && long.length - word.length > 2)),
	]).find((word) => !known.has(word));
}
/** A unit stays a unit: no second quantity comes into it ("min/60 km"), and a shorter one still names the same thing ("arc minutes" are no "minutes"). */
export function spoilsUnit(was: unknown, now: unknown): boolean {
	if (typeof was !== "string" || typeof now !== "string" || !was.trim()) return false;
	const extra = (text: string) => (text.match(/[\d/]/g) ?? []).length, words = (text: string) => flat(text).match(/\p{L}{2,}/gu) ?? [];
	return extra(now) > extra(was) || words(was).length > words(now).length;
}
/** It only tells them to look: that answers nothing, so it cannot take the place of an answer. */
export const onlyPoints = (text: string): boolean => sentences(text).length > 0 && sentences(text).every((part) => /^\W*(?:popatrz|patrz|spojrz|zobacz|porownaj|zwroc uwage|look|watch|see|notice|compare)\b/.test(flat(part)));
/** The correction as far as it can be made, each part judged by itself, and why the rest is not. */
export function parts(r: Reading, fix: Record<string, unknown>, narrow: readonly ReadonlySet<string>[] = cutWhenNarrow(r)): { fix: { title: string; say: string; steps: Record<string, unknown>[] }; refused: string[]; /** The picture itself becomes another one. */ picture: boolean; /** Of `refused`: a name would be lost. Whoever wrote it can write it so that it is not. */ lost: string[] } {
	const { plan, lang, text: asked } = r, refused: string[] = [], gone: string[] = [];
	// With one picture, its keys may stand beside "steps" instead of in it.
	const beside = Object.fromEntries(Object.entries(fix).filter(([key]) => STEP_KEYS.has(key))), given = (Array.isArray(fix.steps) ? fix.steps as unknown[] : []).map((change) => (isObject(change) ? change : {}));
	const changes = plan.steps.map((_, i) => lifted(plan.steps.length === 1 && isBlank(given[0] ?? "") ? beside : given[i] ?? {}, r.manifests[i])), text = (value: unknown) => (typeof value === "string" ? value : "");
	const foreign = !!lang && wrongLanguage([fix.title, fix.say, ...changes.flatMap((change) => [change.caption, change.look])].map(text).join(" "), lang);
	const words = (value: unknown, old: string, what: string): string => {
		const now = text(value).trim();
		if (!now || saysNothing(now, old)) return "";
		if (foreign || (lang && wrongLanguage(now, lang))) { refused.push(`${what}: it is in another language`); return ""; }
		const rest = sentences(now).filter((part) => !disclaims(part)).join(" ");
		if (!rest) refused.push(`${what}: it only tells what is not shown`);
		return rest;
	};
	const title = words(fix.title, plan.title, "title");
	let say = words(fix.say, plan.say, "say");
	if (say && plan.say.trim() && onlyPoints(say) && !onlyPoints(plan.say)) { refused.push("say: it only tells where to look, and the answer would be gone"); say = ""; }
	let picture = false;
	const captions = changes.map((change, i) => words(change.caption, plan.steps[i]!.caption, `steps[${i}].caption`)), spoken = [title || plan.title, say || plan.say, ...captions.map((caption, i) => caption || plan.steps[i]!.caption)];
	const steps = changes.map((change, i): Record<string, unknown> => {
		const old = plan.steps[i]!, at = `steps[${i}]`, caption = captions[i]!, look = words(change.look, old.look ?? "", `${at}.look`), only = { ...(caption ? { caption } : {}), ...(look ? { look } : {}) };
		const bare = (all: unknown) => (isObject(all) ? Object.fromEntries(Object.entries(all).filter(([, value]) => !(typeof value === "string" && leavesIt(value)))) : all);
		const made = fitted({ ...change, ...(change.params === undefined ? {} : { params: bare(change.params) }), ...(isObject(change.compare) ? { compare: { ...bare(change.compare) as object, ...(isObject(change.compare.params) ? { params: bare(change.compare.params) } : {}) } } : {}) }, old, r.manifests[i]);
		if ("wrong" in made) { refused.push(`${at}: ${made.wrong}`); return only; }
		const params: Record<string, unknown> = isObject(made.change.params) ? { ...made.change.params } : {}, { compare } = made.change;
		// Another unit for other amounts is their business; beside the same amounts it has to mean the same.
		if (same(params.values ?? old.params.values, old.params.values) && spoilsUnit(old.params.unit, params.unit)) { refused.push(`${at}.unit: ${brief(params.unit)} is no longer the unit ${brief(old.params.unit)}`); delete params.unit; }
		const there = isObject(compare) && isObject(compare.params) ? compare.params : {};
		const sign = Object.entries(params).map(([name, value]) => shrunkToSign(asked, old.params[name], value)).find(Boolean) ?? Object.entries(there).map(([name, value]) => shrunkToSign(asked, [old.compare?.params[name], old.params[name]].flat(), value)).find(Boolean) ?? (isObject(compare) ? shrunkToSign(asked, [old.compare?.name, old.compare?.other], [compare.name, compare.other]) : undefined);
		if (sign) { refused.push(`${at}: "${sign}" in place of a word says nothing in the picture`); return only; }
		// A better word that does not fit would be cut, and then says something else again: whoever wrote it writes a shorter one.
		const long = [...Object.entries(params), ...Object.entries(there)].flatMap(([name, value]) => { const spec = r.manifests[i]!.params[name], most = (spec?.type === "text" || spec?.type === "list") && spec.max || 80; return spec?.type === "text" || spec?.type === "list" ? [value].flat().filter((one): one is string => typeof one === "string" && one.trim().length > most && !JSON.stringify([old.params[name], old.compare?.params[name]]).includes(brief(one))).map((one) => `${name} holds at most ${most} characters, and ${brief(one.trim())} has ${one.trim().length}`) : []; });
		if (long.length) { const why = `${at}: ${long.join("; ")}`; refused.push(why); gone.push(why); return only; }
		// Said beside it, a label may say more than the bare name; a thing taken off a list is gone, whatever is said of it.
		const fewer = Object.entries({ ...params, ...there }).some(([name, value]) => { const before = old.compare?.params[name] ?? old.params[name]; return Array.isArray(value) && Array.isArray(before) && value.length < before.length; });
		const after = { ...old, params: { ...old.params, ...params }, ...(compare === undefined ? {} : { compare }) }, lost = lostNames(asked, bothSides(plan.steps), bothSides(plan.steps.map((step, k) => (k === i ? after : step))), fewer ? [] : spoken);
		if (lost.length) { const why = `${at}: it would lose ${lost.join(", ")}`; refused.push(why); gone.push(why); return only; }
		// Only the narrow picture cuts it: the wide one keeps the word that was there.
		const short: Record<string, unknown> = {};
		for (const [name, value] of Object.entries(params)) if (narrow[i]?.has(name) && !Object.hasOwn(old.compare?.params ?? {}, name) && !same(value, old.params[name])) { short[name] = { of: old.params[name], as: value }; delete params[name]; }
		picture ||= Object.entries(params).some(([name, value]) => !same(value, old.params[name])) || (compare !== undefined && !same(compare ?? undefined, old.compare));
		return { ...only, ...(Object.keys(params).length ? { params } : {}), ...(compare === undefined ? {} : { compare }), ...(Object.keys(short).length ? { short } : {}), ...(Array.isArray(change.controls) ? { controls: change.controls } : {}) };
	});
	return { fix: { title, say, steps }, refused, picture, lost: gone };
}
const boxesOf = (plan: Plan) => plan.steps.map((step) => step.box).join();
/** Whether another plan is worse than the one it would replace: the answer is gone, or a named thing out of the same kind of picture. */
export const worse = (asked: string, before: Plan, after: Plan): boolean => (!!before.say.trim() && !after.say.trim()) || (disclaims(after.say) && !disclaims(before.say)) || boxesOf(before) === boxesOf(after) && lostNames(asked, bothSides(before.steps), bothSides(after.steps)).length > 0;

// ---------------------------------------------------------------- the answer
export interface Denied { title: boolean; /** Sentences of "say". */ say: string[]; captions: number[]; looks: number[] }
/** The same sentence, as somebody copies it: its numbers and most of its words are still there. */
export function copied(old: string, now: string): boolean {
	const had = subject(old), has = subject(now), numbers = (text: string) => brief(numbersIn(text).map(({ n }) => n).sort((a, b) => a - b));
	return old.trim() === now.trim() || (had.length > 0 && numbers(old) === numbers(now) && [[had, has], [has, had]].every(([one, other]) => one!.filter((word) => other!.some((it) => alike(it, word))).length >= 0.75 * one!.length));
}
/** The sentences that the reader copied as false, in their places; undefined when none of them is one of the plan. Nothing else ever goes. */
export function deniedIn(plan: Plan, said: readonly string[]): Denied | undefined {
	const is = (text: string) => !!text.trim() && said.some((all) => copied(text, all) || sentences(all).some((one) => copied(text, one)));
	const denied: Denied = { title: is(plan.title), say: sentences(plan.say).filter(is), captions: plan.steps.flatMap((step, i) => (is(step.caption) ? [i] : [])), looks: plan.steps.flatMap((step, i) => (step.look && is(step.look) ? [i] : [])) };
	return denied.title || denied.say.length || denied.captions.length || denied.looks.length ? denied : undefined;
}
/** Something the reader wrote down under its own notes, and then called all well. */
export interface Note { id: "denied" | "against" | "left" | "clash"; what: string }
export type Verdict = ({ ok: true } | { ok: false; why: string; kind: string; /** False sentences, copied. */ denied: string[]; /** Laid over the planner's answer. */ fix?: Record<string, unknown>; other?: string }) & { notes: Note[]; /** What they asked to see is only named: what a drawing of it would show, "" when that was not written. */ named?: string; /** They asked for amounts, dates, an order or a choice, and that is what stands there: nothing is left to be drawn. */ full?: true };
/** Asked for when what a picture does is not so in life, and no other one is proposed. */
const ANOTHER = "another box, each moving part, side and ending of which is true of their own thing. When there is none, leave this picture out, keep those that are true, and say by \"fit\" and \"missing\" what is not shown";
/** Undefined: no answer that can be read. */
export function verdictOf(answer: string): Verdict | undefined {
	const said = jsonIn(answer, "wrong");
	if (!isObject(said)) return /^\W*ok\b/i.test(answer) ? { ok: true, notes: [] } : undefined;
	const told = (as: RegExp) => (isObject(said.told) ? Object.entries(said.told).filter(([, value]) => typeof value === "string" && as.test(value)).map(([thing]) => thing.slice(0, 120)) : []), reason = typeof said.reason === "string" ? said.reason : "";
	const notes: Note[] = [
		...told(/^\W*(?:denied|zaprzecz\w*)/i).map((what): Note => ({ id: "denied", what })),
		...(/\bopposite\b|\bprzeciwn\w+/i.test(reason) && !/\bsupports?\b|\b(?:not|nie) (?:the )?(?:opposite|przeciwn\w+)/i.test(reason) ? [{ id: "against" as const, what: reason.slice(0, 300) }] : []),
		...told(/^\W*(?:left out|pomini\w*)/i).map((what): Note => ({ id: "left", what })),
	];
	for (const key of ["clash", "short", "color"]) { const what = typeof said[key] === "string" ? (said[key] as string).trim() : ""; if (what && !/^\W*(?:none|no|nothing|brak|null|n\/a|ok|-)\b/i.test(what) && /\p{L}{3}/u.test(what)) notes.push({ id: "clash", what: what.slice(0, 300) }); }
	let why = typeof said.wrong === "string" ? said.wrong.trim() : said.wrong ? brief(said.wrong) : "";
	const thing = typeof said.thing === "string" ? said.thing : "", named = /\bNAMED\b/.test(thing) && !/\b(?:DRAWN|NONE)\b/.test(thing) ? { named: typeof said.order === "string" ? said.order.trim().slice(0, 2000) : "" } : {};
	const falseIn = (all: unknown, but: RegExp, name = "") => (isObject(all) ? Object.entries(all).filter(([, value]) => typeof value === "string" && /\bFALSE\b/.test(value) && !but.test(value)).map(([one, value]) => `${name}${one}: ${value as string}`) : []);
	const untrue = [...falseIn(said.halves, /\bREAL\b/), ...falseIn(said.aloud, /\bTRUE\b/, "said aloud, line ")].join("; ").slice(0, 600);
	const full = { ...named, ...(/\bNONE\b/.test(thing) && !/\b(?:DRAWN|NAMED)\b/.test(thing) && typeof said.asked === "string" && /^\W*YES\b/.test(said.asked) ? { full: true as const } : {}) };
	// Small models write the word for "nothing" instead of nothing.
	if (!why || /^\W*(?:none|nothing|no|ok|n\/a|null|nic|brak|-)\W*$/i.test(why)) {
		if (!untrue) return { ok: true, notes, ...full };
		why = "";
	}
	const redrawn = isObject(said.fix) && Array.isArray(said.fix.steps) && said.fix.steps.some((step) => isObject(step) && !(isBlank(step.params ?? "") && isBlank(step.compare ?? "")));
	// Noted as untrue and then forgotten, or only its words mended: noted counts.
	const other = typeof said.other === "string" && said.other.trim() ? said.other.trim() : untrue && !redrawn ? ANOTHER : "", denied = (Array.isArray(said.denied) ? said.denied : [said.denied]).filter((one): one is string => typeof one === "string" && !!one.trim()).slice(0, 8);
	return { ok: false, notes, ...full, denied, why: [why, untrue && !redrawn ? untrue : ""].filter(Boolean).join(" ").slice(0, 900), kind: untrue && !redrawn ? "picture" : typeof said.kind === "string" ? said.kind.trim().toLowerCase() : "", ...(other ? { other: other.slice(0, 600) } : isObject(said.fix) ? { fix: said.fix } : {}) };
}
/** What it shows or says is untrue, or is about something else. The rest is only badly put, or incomplete. */
export const isGrave = (verdict: Verdict & { ok: false }): boolean => verdict.denied.length > 0 || /^(?:picture|opposite|clash|not there|question)$/.test(verdict.kind);

/** The answer to a narrow question: "NO", a sentence, or "" when there is none. */
export function sentenceIn(answer: string): string {
	const said = jsonIn(answer, "sentence"), text = isObject(said) ? (typeof said.sentence === "string" ? said.sentence.trim() : "") : answer.trim();
	return /^\W*(?:no|nie|none)\W*$/i.test(text) ? "NO" : isObject(said) ? text : "";
}
/** Whether every claim of a sentence that was added rests on words that are there: "from" copies them, and what was not said by them or by the answer is a claim that nobody checks. */
function rests(answer: string, r: Reading): boolean {
	const said = jsonIn(answer, "sentence"), from = isObject(said) && isObject(said.from) ? Object.values(said.from) : [], has = subject([r.text, r.about, r.plan.title, r.plan.say, ...r.plan.steps.flatMap((step) => [step.caption, step.look ?? ""])].join(" "));
	return from.length > 0 && from.every((one) => { const words = typeof one === "string" && !/\bNEW\b/.test(one) ? subject(one) : []; return words.length > 0 && words.filter((word) => has.some((it) => alike(it, word))).length >= 0.75 * words.length; });
}
/** Most of its words stand in the picture or beside it: the topic, or a thing that is dealt with. */
function stands(thing: string, plan: Plan): boolean {
	const words = subject(thing).filter((word) => /\p{L}{3}/u.test(word)), has = [...subject([plan.title, plan.say, ...plan.steps.flatMap((step) => [step.caption, step.look ?? ""])].join(" ")), ...wordsIn(plan.steps)];
	return words.length > 0 && words.filter((word) => has.some((one) => alike(one, word))).length * 2 >= words.length;
}
/** What the learner saw or felt and the words deny or leave out, or a reason that proves the opposite: asked about once more, for the reader
 * wrote it down itself. `say` puts the answer into a new "say", "" when there is none. */
export function openNote(verdict: Verdict, r: Reading): { ask: string; say(answer: string): string } | undefined {
	if (!verdict.ok && typeof verdict.fix?.say === "string" && verdict.fix.say.trim()) return undefined;
	const note = verdict.notes.find(({ id, what }) => id !== "clash" && (id !== "left" || !stands(what, r.plan))), say = r.plan.say;
	if (!note) return undefined;
	const written = (answer: string, most: number): string => { const text = sentenceIn(answer); return text === "NO" || text.length > most || disclaims(text) || saysNothing(text, say) || (r.lang && wrongLanguage(text, r.lang)) ? "" : text; };
	const anew = "Write the whole SAY anew, in at most three short sentences: first the answer to what they asked, then a true reason that leads to it.";
	if (note.id === "denied") return { ask: `SAY denies what they saw or felt: ${brief(note.what)}. It is true. ${anew} Answer NO if it is only something they believe, and wrong.`, say: (answer) => written(answer, 500) };
	if (note.id === "against") return { ask: `You noted that the reason in SAY proves the opposite of what it is given for: ${brief(note.what)}. ${anew} Answer NO if the reason does support it.`, say: (answer) => written(answer, 500) };
	return {
		ask: `They told this, and SAY leaves it out: ${brief(note.what)}. Write one short sentence for SAY about it. What they saw or felt: how it comes about. What they believe, and it is wrong, although it would explain what they saw: how much of it is true, in a kind way. Use only what they said and what SAY holds already; bring no fact of your own. Behind "sentence" write "from": {"each claim in it": "the words of THEY ASKED or SAY on which it rests, copied; or NEW"}. Answer NO if it cannot be said without something new, if it is the topic itself, or if SAY answers it already.`,
		say(answer) {
			if (!rests(answer, r)) return "";
			const text = wholeSentences(written(answer, 240), 160), all = sentences(say), at = all.findIndex((part, i) => i > 0 && pointsAtPicture(part));
			// After the answer, before what sends the eye to the picture.
			if (text) all.splice(at === -1 ? all.length : at, 0, text);
			return text && all.join(" ");
		},
	};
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
			return { ...step, caption: text(change.caption, step.caption), ...(text(change.look, step.look) ? { look: text(change.look, step.look) } : {}), params: { ...(isObject(step.params) ? step.params : {}), ...params }, ...("compare" in change && (change.compare === null || !isBlank(change.compare)) ? { compare: change.compare } : {}), ...(isObject(change.short) ? { short: change.short } : {}), ...(Array.isArray(change.controls) && change.controls.length ? { controls: change.controls } : {}) };
		}),
	};
}
