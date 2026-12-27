import { wordsOnly } from "../../shared/picture.ts";
import { MAX_STEPS, type Lang, type PlanStep } from "../../shared/types.ts";
import { isObject } from "../input.ts";
import { jsonIn, NO_IMAGE } from "../services/models.ts";
import { copied, found, pictureText, quoted, type Reading } from "./check.ts";
import { wrongLanguage } from "./words.ts";
import { disclaims, pointsAtPicture, saysNothing, sentences } from "./wording.ts";

/** A picture drawn for one question comes to a board that has an answer already. The words there were read beside a picture and stand; the new box is made
 * to fit them, not they to fit the box. So its order is held against them before it is written (`ORDER_SYSTEM`), and before it takes a place
 * somebody looks at both boards (`SWAP_SYSTEM`): what is now denied, which sentence speaks of a picture that goes, and which old picture still tells something. */

/** Where everything that was said of a picture is untrue, and nothing better was written. */
export const GONE: Record<Lang, string> = { en: "What was written about this picture was not right, so it is gone. Ask again in other words, or ask for another picture.", pl: "To, co było napisane o tym obrazie, nie zgadzało się z nim, więc zniknęło. Zapytaj innymi słowami albo poproś o inny obraz." };
export const GONE_WORDS: ReadonlySet<string> = new Set(Object.values(GONE));
/** What stands on the board that the box is made for. */
export interface Standing { title: string; say: string; steps: PlanStep[] }
const brief = (value: unknown) => JSON.stringify(value);
const EMPTY = /^\W*(?:none|nothing|no|ok|n\/a|null|nic|brak|-)?\W*$/i;
const noted = (all: unknown, as: RegExp): [string, string][] => (isObject(all) ? Object.entries(all).filter((entry): entry is [string, string] => typeof entry[1] === "string" && as.test(entry[1])) : []);

// ---------------------------------------------------------------- the order
export const ORDER_SYSTEM = `You are the last reader before a learner trusts a picture. This one is not drawn yet: an ORDER says what it has to show. The WORDS that will stand beside it were checked already, and they stay. Hold the order against them, and against what is known.

Answer with one JSON object and nothing else, keys in this order:
{"claims": {"each thing that the order says happens, where it happens and how it comes about": "SAME as the words; or MORE: true, and the words leave it open; or OTHER: what the words say instead; or SIMPLER: a story often told, and what is really so"},
"order": ""}

"order" is "" when every claim is SAME or MORE. Otherwise it is the whole order again, in its own language and as full as it was (what is on screen, what moves, what to drag, the rule), with only what is OTHER or SIMPLER put right. What is known of one part is not said of another one, unless it is so there too.`;
export const orderPrompt = (missing: string, asked: string, words: Standing): string => `THEY ASKED:\n${quoted(asked)}\n\nTHE WORDS:\n${quoted(`${words.title}. ${words.say}`)}\n\nTHE ORDER:\n${quoted(missing)}`;
/** The order as it is written after that, and what was found against it. */
export function orderIn(answer: string, missing: string): { missing: string; against: string[] } {
	const said = jsonIn(answer, "order"), order = isObject(said) && typeof said.order === "string" ? said.order.trim() : "", against = isObject(said) ? noted(said.claims, /\b(?:OTHER|SIMPLER)\b/).map(([claim, why]) => `${claim}: ${why}`.slice(0, 300)).slice(0, 6) : [];
	// Half an order loses more than it puts right.
	return { missing: order.length >= missing.length * 0.4 && !saysNothing(order, missing) ? order.slice(0, 2000) : missing, against };
}

// ---------------------------------------------------------------- words that stay
/** The words of the board beside another picture. Every sentence stays, but one that only sends the eye to the old picture; `anew` holds those that were written again,
 * `holds` those that somebody read beside the new one. `point`: what to look at now. */
export function wordsStay(say: string, point = "", anew: ReadonlyMap<string, string> = new Map(), holds: ReadonlySet<string> = new Set(), goes: ReadonlySet<string> = new Set()): string {
	const kept = sentences(say).flatMap((part) => (anew.has(part) ? [anew.get(part)!] : holds.has(part) ? [part] : goes.has(part) || pointsAtPicture(part) || disclaims(part) ? [] : [part])).filter(Boolean);
	return [...kept, ...(point.trim() && !kept.some((part) => pointsAtPicture(part)) ? [point.trim()] : [])].join(" ");
}
/** Which pictures of the board the new one stands in for. None at all when each still answers something: then it comes first, as long as there is room. Unsaid: the first,
 * which came nearest, and words in frames, which are no picture. */
export function goesFrom(steps: readonly Pick<PlanStep, "box" | "params">[], instead?: readonly number[]): number[] {
	const said = [...new Set(instead ?? [])].filter((i) => Number.isInteger(i) && i >= 0 && i < steps.length).sort((a, b) => a - b);
	return said.length || (instead && !instead.length && steps.length < MAX_STEPS) ? said : steps.flatMap((step, i) => (i === 0 || wordsOnly([step]) ? [i] : []));
}

// ---------------------------------------------------------------- both boards
export const SWAP_SYSTEM = `You are the last reader before a learner trusts a picture. A NEW picture was drawn for their question and is about to take a place on the board. The WORDS there were checked before and stay. LOOK: the first image is the new picture, the others are the OLD ones; each shows moments of a film from left to right, the largest is how it ends.

Answer with one JSON object and nothing else, keys in this order:
{"sees": "one line, from the first image alone: what happens, from first to last. If no image reached you: ${NO_IMAGE}",
"words": {"each sentence of THE WORDS, copied": "HOLDS beside the new picture, also when it is not drawn; or POINTS: speaks of something that only an old picture has; or DENIED: what the new picture shows instead"},
"adds": {"each thing that the new CAPTION and POINT say and THE WORDS do not": "TRUE of all that it is said of; or FALSE: what is so"},
"old": {"1": "for each old picture by its number: what of their question, or of a comparison they made, only it still answers; or NOTHING, also when it is untrue"},
"wrong": "",
"fix": {"words": {"a sentence that POINTS, copied": "the same statement without the old picture"}, "caption": "", "point": ""},
"differs": ""}

"wrong" is "" unless the drawing or a name in it is untrue: then it says what, in which moment, and how it has to be. Look for a thing that moves the other way or hangs in the air, a story simpler than the words tell it, and what is known of one part drawn at another where it is not so. Not wrong: taste, a simple drawing, a statement that is only not drawn.
"fix" holds only what must change. A statement never goes with the picture that it pointed at. "caption" has at most 14 words, "point" is one sentence that says what to look at in the new picture; both are true of every setting that is shown, and name a side by its name, never by its place.
"differs" is "" unless a sentence is DENIED: then one plain sentence to the learner, in the language given, on what the new picture shows otherwise than the words.`;

export function swapPrompt(r: Reading, before: Reading): string {
	const { found: certain, look } = found(r), notes = [...certain, ...look].filter((note) => !note.startsWith('"say" is empty') && !note.startsWith("Numbers in the words"));
	return [
		`THEY ASKED:\n${quoted(r.text)}`,
		`THE WORDS that stay:\n${sentences(before.plan.say).map((part) => `- ${part}`).join("\n")}\nTITLE: ${brief(before.plan.title)}`,
		`THE NEW PICTURE\n${pictureText(r, 0)}\nPOINT: ${brief(r.plan.say)}`,
		...before.plan.steps.map((_, i) => `OLD PICTURE ${i + 1}\n${pictureText(before, i)}`),
		...(notes.length ? [`THE PROGRAM FOUND, of the new one:\n${notes.slice(0, 8).map((note) => `- ${note}`).join("\n")}`] : []),
		`LANGUAGE of the words: ${r.lang === "pl" ? "Polish" : "English"}.`,
	].join("\n\n");
}
export interface Swap {
	/** What is drawn untruly. */
	wrong: string;
	/** Sentences of the words that the new picture denies, each with what it shows. */
	denied: string[];
	/** Told to the learner. */
	differs: string;
	say: string;
	caption?: string;
	/** Old pictures whose place it takes. */
	instead: number[];
}
/** Undefined: no answer that can be read. `strange`: a text brings a number that the picture does not have. */
export function swapIn(answer: string, before: Standing, point: string, lang: Lang, strange: (text: string) => boolean): Swap | undefined {
	const said = jsonIn(answer, "wrong");
	if (!isObject(said)) return undefined;
	const text = (value: unknown) => (typeof value === "string" && !EMPTY.test(value) ? value.trim() : ""), fix = isObject(said.fix) ? said.fix : {};
	const sayable = (value: unknown) => { const now = text(value); return now && !saysNothing(now) && !disclaims(now) && !wrongLanguage(now, lang) && !strange(now) ? now : ""; };
	const parts = sentences(before.say), marked = (as: RegExp) => new Set(parts.filter((part) => noted(said.words, as).some(([one]) => copied(part, one)))), denied = noted(said.words, /^\W*DENIED\b/).filter(([one]) => parts.some((part) => copied(part, one)));
	const goes = marked(/^\W*POINTS\b/), anew = new Map<string, string>();
	// Only a sentence that speaks of the old picture is written again: the others were checked, and nobody checks these.
	for (const [old, now] of Object.entries(isObject(fix.words) ? fix.words : {})) { const part = parts.find((one) => copied(one, old)); if (part && (goes.has(part) || pointsAtPicture(part)) && sayable(now)) anew.set(part, sayable(now)); }
	const caption = sayable(fix.caption), better = sayable(fix.point), untrue = noted(said.adds, /^\W*FALSE\b/).map(([claim, why]) => `${claim}: ${why}`);
	// "NOTHING" that only it answers: its place is free. An old one that nobody spoke of stays, unless not all of them were spoken of and none is free.
	const nothing = noted(said.old, /^\W*NOTHING\b/).map(([n]) => Number(/\d+/.exec(n)?.[0]) - 1);
	return {
		wrong: [text(said.wrong), ...(untrue.length && !caption && !better ? untrue : [])].filter(Boolean).join(" ").slice(0, 900), denied: denied.map(([one, why]) => `${brief(one)}: ${why}`.slice(0, 400)), differs: denied.length ? sayable(said.differs) : "",
		say: wordsStay(before.say, better || (untrue.length ? "" : point), anew, marked(/^\W*HOLDS\b/), goes), ...(caption || untrue.length ? { caption } : {}), instead: goesFrom(before.steps, nothing.length || before.steps.every((_, i) => noted(said.old, /[\p{L}\d]/u).some(([n]) => Number(/\d+/.exec(n)?.[0]) === i + 1)) ? nothing : undefined),
	};
}
