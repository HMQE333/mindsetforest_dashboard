import { wordsOnly } from "../../shared/picture.ts";
import { MAX_STEPS, type Lang, type PlanStep } from "../../shared/types.ts";
import { isObject } from "../input.ts";
import { jsonIn, NO_IMAGE } from "../services/models.ts";
import { copied, drawnWords, found, FRAMES, framesIn, HOW_TO_LOOK, pictureText, quoted, type Reading } from "./check.ts";
import { wrongLanguage } from "./words.ts";
import { disclaims, pointsAtPicture, saysNothing, sendsTheEye, sentences, withoutLook } from "./wording.ts";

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
export const orderPrompt = (missing: string, asked: string, words: Standing): string => `THEY ASKED:\n${quoted(asked)}\n\nTHE WORDS:\n${quoted(`${words.title}. ${wordsStay(words.say)}`)}\n\nTHE ORDER:\n${quoted(missing)}`;
/** The order as it is written after that, and what was found against it. */
export function orderIn(answer: string, missing: string): { missing: string; against: string[] } {
	const said = jsonIn(answer, "order"), order = isObject(said) && typeof said.order === "string" ? said.order.trim() : "", against = isObject(said) ? noted(said.claims, /\b(?:OTHER|SIMPLER)\b/).map(([claim, why]) => `${claim}: ${why}`.slice(0, 300)).slice(0, 6) : [];
	// Half an order loses more than it puts right.
	return { missing: order.length >= missing.length * 0.4 && !saysNothing(order, missing) ? order.slice(0, 2000) : missing, against };
}

// ---------------------------------------------------------------- words that stay
/** The words of the board beside another picture. A sentence that tells the learner to look goes with the picture it is about: "compare the two bars" holds beside every picture,
 * so three readers of three called it true, and it sent them to a drawing that was gone. What the new picture is to be looked at for stands with that picture (`look`), never here.
 * Every other sentence stays. One that may be about a drawing ("it runs down the curve", "it does not notice") goes only when somebody who read it beside the new picture said so
 * (`goes`) and the program sees it too: a true sentence that is lost costs more than one that sounds of a picture. `lives`: told to do in life. `anew`: sentences that were written again. */
export function wordsStay(say: string, { anew, goes, lives }: { anew?: ReadonlyMap<string, string>; goes?: ReadonlySet<string>; lives?: ReadonlySet<string> } = {}): string {
	return sentences(say).map((part) => {
		if (anew?.has(part)) return anew.get(part)!;
		if (lives?.has(part) || !(sendsTheEye(part) || (goes?.has(part) && (pointsAtPicture(part) || disclaims(part))))) return part;
		const left = withoutLook(part);
		return left === part ? "" : left;
	}).filter(Boolean).join(" ");
}
/** Nobody could read the last look at both boards: then no word changes. So that none is left without its picture, all of them stay, as long as there is room for the new one. */
export const unread = ({ say, steps }: Pick<Standing, "say" | "steps">): { say: string; instead?: number[] } => (steps.length < MAX_STEPS ? { say, instead: [] } : { say: wordsStay(say) });
/** Which pictures of the board the new one stands in for. None at all when each still answers something: then it comes first, as long as there is room. Unsaid: the first,
 * which came nearest, and words in frames, which are no picture. */
export function goesFrom(steps: readonly Pick<PlanStep, "box" | "params">[], instead?: readonly number[]): number[] {
	const said = [...new Set(instead ?? [])].filter((i) => Number.isInteger(i) && i >= 0 && i < steps.length).sort((a, b) => a - b);
	return said.length || (instead && !instead.length && steps.length < MAX_STEPS) ? said : steps.flatMap((step, i) => (i === 0 || wordsOnly([step]) ? [i] : []));
}

// ---------------------------------------------------------------- both boards
export const SWAP_SYSTEM = `You are the last reader before a learner trusts a picture. A NEW picture was drawn for their question and is about to take a place on the board. The WORDS there were checked before and stay. LOOK at the images; IMAGES says which is which. Each shows moments of a film from left to right, the largest is how it ends.

Answer with one JSON object and nothing else, keys in this order:
{"sees": "one line, from the images of the new picture alone: what happens, from first to last. If no image reached you: ${NO_IMAGE}",
${FRAMES},
"words": {"each of THE WORDS by its letter": "SHOWN: the thing in the new picture that shows it, and in which moment; or OPEN: true, and the new picture leaves it open; or POINTS: speaks of something that only an old picture has; or DENIED: what the new picture shows instead"},
"adds": {"each thing that the new CAPTION and LOOK say and THE WORDS do not": "TRUE of all that it is said of; or FALSE: what is so"},
"old": {"1": "for each old picture by its number: what of their question, or of a comparison they made, only it still answers; or NOTHING, also when it is untrue"},
"keep": "NEW or OLD, then why: the learner may keep one of the two boards for this very question. Which one shows them more of what they asked, and nothing that is not so?",
"wrong": "",
"fix": {"words": {"the letter of one that POINTS or GOES": "the statement in it, without any looking"}, "caption": "", "point": ""},
"differs": "", "doubt": ""}

${HOW_TO_LOOK}
"keep" is OLD when the old board answers in full already, or when the new one compares two halves that show the same film and differ only in a line of text.
"wrong" is "" unless the drawing or a name in it is untrue: then it says what, in which moment, and how it has to be. Look for a thing that moves the other way or hangs in the air, a story simpler than the words tell it, and what is known of one part drawn at another where it is not so. Not wrong: taste, a simple drawing, a statement that is only not drawn.
A sentence under GOES leaves with the old pictures. If it also holds a part of the answer, or advice, that no other sentence has, write that part in "fix"."words". One that tells them to do something in life, not on a picture, gets LIFE under "words" and stays.
"fix" holds only what must change. "caption" has at most 14 words, "point" is a better LOOK, one sentence that says what to look at in the new picture; both are true of every setting that is shown, and name a side by its name, never by its place.
What THE WORDS promise of a course or an end (it comes back, stops at, never reaches, stays the same) is SHOWN only when the new picture does just that.
"differs" is "" unless a sentence is DENIED: then one plain sentence to the learner, in the language given, on what the new picture shows otherwise than the words.
"doubt" is "" when all that the new picture shows is surely so. Otherwise it is one plain sentence to the learner, in the language given, on what in it may not be so.`;

/** The sentences beside the board, each by a letter: nobody has to copy them, and a copy is never missed. */
const lettered = ({ say, steps }: Pick<Standing, "say" | "steps">): { letter: string; part: string; goes: boolean; /** The picture whose `look` it is. */ of?: number }[] => [...sentences(say).map((part) => ({ part, goes: sendsTheEye(part) })), ...steps.flatMap((step, of) => sentences(step.look ?? "").map((part) => ({ part, goes: true, of })))].slice(0, 26).map((one, i) => ({ letter: String.fromCharCode(65 + i), ...one }));
export function swapPrompt(r: Reading, before: Reading): string {
	const { found: certain, look } = found(r), notes = [...certain, ...look].filter((note) => !note.startsWith('"say" is empty') && !note.startsWith("Numbers in the words"));
	return [
		`THEY ASKED:\n${quoted(r.text)}`,
		`THE WORDS that stay:\n${lettered(before.plan).filter(({ goes }) => !goes).map(({ letter, part }) => `${letter}: ${part}`).join("\n")}\nTITLE: ${brief(before.plan.title)}`,
		...(lettered(before.plan).some(({ goes }) => goes) ? [`GOES, for it tells them to look at an old picture:\n${lettered(before.plan).filter(({ goes }) => goes).map(({ letter, part }) => `${letter}: ${part}`).join("\n")}`] : []),
		...(lettered(before.plan).some(({ part, goes }) => !goes && pointsAtPicture(part)) ? [`SAY OF EACH OF THESE whether it is about the thing itself (SHOWN, OPEN) or about an old picture (POINTS): ${lettered(before.plan).filter(({ part, goes }) => !goes && pointsAtPicture(part)).map(({ letter }) => letter).join(", ")}`] : []),
		`THE NEW PICTURE\n${pictureText(r, 0)}${r.rows.some((row) => row.texts?.length) ? `\nEVERY WORD IN IT, from the top down, with its color or that of the thing it stands at, and its place in % from the left and from below: ${drawnWords(r.rows).join("; ")}` : ""}`,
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
	/** What to look at in the new picture: its author's sentence, or a better one. */
	look: string;
	caption?: string;
	/** Old pictures whose place it takes. */
	instead: number[];
	/** Whether the new picture may take the place by itself: undefined when it was seen moment by moment, nothing in it is in doubt and it is the one to keep; else what to tell the learner, or "". */
	doubt?: string;
}
/** Undefined: no answer that can be read. `strange`: a text brings a number that the picture does not have. */
export function swapIn(answer: string, before: Standing, point: string, lang: Lang, strange: (text: string) => boolean): Swap | undefined {
	const said = jsonIn(answer, "wrong");
	if (!isObject(said)) return undefined;
	const text = (value: unknown) => (typeof value === "string" && !EMPTY.test(value) ? value.trim() : ""), fix = isObject(said.fix) ? said.fix : {};
	const sayable = (value: unknown) => { const now = text(value); return now && !saysNothing(now) && !disclaims(now) && !wrongLanguage(now, lang) && !strange(now) ? now : ""; };
	const all = lettered(before), lineOf = (said: string) => all.find(({ letter, part }) => said.trim().toUpperCase() === letter || copied(part, said));
	const marked = (as: RegExp) => new Set(noted(said.words, as).flatMap(([one]) => lineOf(one)?.part ?? [])), denied = noted(said.words, /^\W*DENIED\b/).flatMap(([one, why]) => { const line = lineOf(one); return line && !line.goes ? [[line.part, why] as const] : []; });
	const goes = marked(/^\W*(?:POINTS|GOES)\b/), lives = marked(/^\W*LIFE\b/), anew = new Map<string, string>();
	// Only a sentence that speaks of the old picture is written again: the others were checked, and nobody checks these. A new one that tells them to look again is none.
	for (const [old, now] of Object.entries(isObject(fix.words) ? fix.words : {})) { const line = lineOf(old), better = sayable(now); if (line && !lives.has(line.part) && (line.goes || goes.has(line.part)) && better && !sendsTheEye(better)) anew.set(line.part, better); }
	const caption = sayable(fix.caption), better = sayable(fix.point), untrue = noted(said.adds, /^\W*FALSE\b/).map(([claim, why]) => `${claim}: ${why}`), frames = framesIn(said.frames), doubt = sayable(said.doubt);
	const wrong = [text(said.wrong), ...frames.odd, ...(untrue.length && !caption && !better ? untrue : [])].filter(Boolean).join(" ").slice(0, 900), keeps = typeof said.keep === "string" && /^\W*NEW\b/.test(said.keep);
	// "NOTHING" that only it answers: its place is free. An old one that nobody spoke of stays, unless not all of them were spoken of and none is free.
	const nothing = noted(said.old, /^\W*NOTHING\b/).map(([n]) => Number(/\d+/.exec(n)?.[0]) - 1);
	const instead = goesFrom(before.steps, nothing.length || before.steps.every((_, i) => noted(said.old, /[\p{L}\d]/u).some(([n]) => Number(/\d+/.exec(n)?.[0]) === i + 1)) ? nothing : undefined);
	// A part of the answer that stood in the look of a picture that goes now stands with the answer.
	const saved = all.flatMap(({ part, of }) => (of !== undefined && instead.includes(of) && anew.has(part) ? [anew.get(part)!] : []));
	return {
		...(wrong || text(said.doubt) || !keeps || !frames.whole ? { doubt } : {}), wrong, denied: denied.map(([one, why]) => `${brief(one)}: ${why}`.slice(0, 400)), differs: denied.length ? sayable(said.differs) : "",
		say: [wordsStay(before.say, { anew, goes, lives }), ...saved].filter(Boolean).join(" "), look: better || (untrue.length ? "" : point), ...(caption || untrue.length ? { caption } : {}), instead,
	};
}
