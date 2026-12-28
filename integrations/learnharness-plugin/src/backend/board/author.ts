import fs from "node:fs";
import path from "node:path";
import { ProblemError } from "../../shared/problem.ts";
import type { AuthorJob, FactRow, Lang, Manifest, PlanStep, View } from "../../shared/types.ts";
import { isObject } from "../input.ts";
import type { Services } from "../services/index.ts";
import { jsonIn, NO_IMAGE } from "../services/models.ts";
import { authorSystem } from "./author-brief.ts";
import { CHECK_SYSTEM, checkPrompt, deniedIn, FRAMES, framesIn, HOW_TO_LOOK, invented, LOOK_SYSTEM, misleading, numbersIn, parts, quoted, sameSides, SIGHT_SYSTEM, strangeNumbers, type Reading, verdictOf } from "./check.ts";
import type { Engine } from "./engine.ts";
import { complete } from "./params.ts";
import { boxLine, checkPlan, holdsContrast } from "./planner.ts";
import { GONE_WORDS, ORDER_SYSTEM, orderIn, orderPrompt, SWAP_SYSTEM, swapIn, swapPrompt, unread, wordsStay, type Standing } from "./swap.ts";
import { EngineGone, EngineRefusal } from "./worker-process.ts";
import { subject, wrongLanguage } from "./words.ts";
import { alike, disclaims, isSketch, sendsTheEye, sentences } from "./wording.ts";

/** Writes a box that did not exist: a stronger model writes it, the engine fences, loads, draws and
 * renders it, somebody looks at the finished film, and the request is read against the numbers the box computes. Each failure
 * goes back to the model, with the picture, up to three times. A box whose drawing or numbers contradict the request is not shown: a picture that
 * teaches the opposite is worse than none. The box then opens with the setting that answers the question.
 * No work that was good is lost: a correction that is written already is always tried, and when a later version fails, the best one that somebody has looked at and
 * found right is offered. Whatever is still in doubt (`doubt`) keeps a box from taking a place by itself; it does not keep it from the learner. */

export const MAX_ATTEMPTS = 4;
/** Rounds after the last attempt: for a correction that is written already, or a drawing that only failed by its measures (a word cut, a plot too flat). */
const MORE_ROUNDS = 1;
/** Model calls for one box at worst, as the settings and the README tell the learner: its order; rounds of writing, the look at its film, its numbers, and the last look, twice when it cannot be read;
 * the last of them without that look, because its correction goes one round further, which nobody has to write any more. */
export const MOST_CALLS = 1 + (MAX_ATTEMPTS - 1) * 5 + 3 + MORE_ROUNDS * 4;
export interface Wanted { missing: string; asked: string; concept: string; nearest: string; /** Of the lesson or the setting, not of the request: the tutor asks in English in a Polish lesson. */ lang: Lang; /** What stands on the board, as it is by now. Its words were checked, and they stay beside the new picture. */ now?: (() => Standing) | undefined; /** What the learner should notice, when the planner said it. */ see?: string }

/** The code in an answer: the last block that has a box in it, or the whole answer. */
export function codeIn(answer: string): string {
	const blocks = [...answer.matchAll(/```(?:python|py)?[ \t]*\r?\n([\s\S]*?)(?:```|$)/g)].map((match) => match[1]!);
	return (blocks.findLast((block) => /\(\s*Box\s*\)/.test(block)) ?? answer).trim();
}
/** Another box of the learner's has this id: give the new one a number instead of asking again. */
export function freeId(source: string, id: string, taken: ReadonlySet<string>): { source: string; id: string } {
	if (!taken.has(id)) return { source, id };
	let n = 2;
	while (taken.has(`${id.slice(0, 36)}_${n}`)) n++;
	const next = `${id.slice(0, 36)}_${n}`;
	return { source: source.replace(new RegExp(`(["']id["']\\s*:\\s*)(["'])${id}\\2`), `$1$2${next}$2`), id: next };
}

/** The numbers of a box as a small table: the example, then one parameter at a time. */
export function tableText(rows: readonly FactRow[], manifest: Manifest): string {
	const base = rows[0]?.params ?? {}, facts = Object.keys(manifest.facts ?? {});
	const line = (row: FactRow, i: number) => {
		const moved = Object.entries(row.params).filter(([name, value]) => JSON.stringify(value) !== JSON.stringify(base[name])).map(([name, value]) => `${name} = ${JSON.stringify(value)}`);
		return `${i ? moved.join(", ") || "the example again" : "THE EXAMPLE"}: ${facts.map((name) => `${name} = ${JSON.stringify(row.facts[name])}`).join(", ")}${row.warnings.length ? `  WARNING ${row.warnings.join("; ")}` : ""}`;
	};
	const numbers = Object.entries(base).filter(([, value]) => typeof value !== "string" && !(Array.isArray(value) && typeof value[0] === "string"));
	// What happens, in words or yes and no: a case that is asked about and not in this list was never reached.
	const cases = facts.filter((name) => rows.some((row) => typeof row.facts[name] === "string" || typeof row.facts[name] === "boolean")).map((name) => `${name}: ${[...new Set(rows.map((row) => JSON.stringify(row.facts[name])))].join(", ")}`);
	return `Numbers of the example: ${numbers.map(([name, value]) => `${name} = ${JSON.stringify(value)}`).join(", ")}\n${rows.map(line).join("\n")}${cases.length ? `\nAll that happened in these rows: ${cases.join("; ")}` : ""}`;
}
/** What the program measured on the film: where things go and what touches what. A picture of a few moments may leave that open. */
export function measured(row: FactRow | undefined, /** Then `declared` tells what touches, and no mark on a single picture means nothing. */ links = false): string {
	const at = ([x, y]: readonly number[]) => `${Math.round(x!)}/${Math.round(y!)}`, moves = (row?.moves ?? []).slice(0, 16).map(({ part, from, middle, to, seconds }) => `- ${part}: from ${at(from)} by ${at(middle)} to ${at(to)}, ${seconds.map((s) => s.toFixed(1)).join(" to ")} s`), holds = (row?.touching ?? []).slice(0, 16).map(({ parts, seconds }) => `- ${parts.join(" and ")}, ${seconds.map((s) => s.toFixed(1)).join(" to ")} s`);
	return `${moves.length ? `\n\nWHERE THINGS GO, measured on the film, in % of the picture from the left / from below:\n${moves.join("\n")}` : ""}${(row?.moves || row?.touching) && (holds.length || !links) ? `\n\nWHAT TOUCHES, measured: ${holds.length ? `\n${holds.join("\n")}` : "nothing was declared to touch"}` : ""}`;
}
/** For whoever looks at the film of a new box: what the box says its parts do to each other, which the program has held against the film, and what the program is not sure of.
 * That nothing touches is only the author's word: the program does not know what was ordered. */
export function declared({ links }: Manifest, row: FactRow | undefined): string {
	const unsure = (row?.warnings ?? []).slice(0, 6);
	return `${Array.isArray(links) ? `\n\nWHAT ITS PARTS DO TO EACH OTHER, declared by its author and measured: ${links.map((link) => link.join(" ")).join("; ")}. Which pair of the words is missing here? Look at that one under "touch" and "where".` : typeof links === "string" ? `\n\nITS AUTHOR SAYS that nothing in it touches or carries another thing: ${quoted(links)} When the words speak of pressing, passing, feeding, carrying or holding, look at that pair under "touch" and "where".` : ""}${unsure.length ? `\n\nTHE PROGRAM IS NOT SURE of these; look there, and answer them in "frames":\n${unsure.map((note) => `- ${note}`).join("\n")}` : ""}`;
}
/** Texts in the last frame of the example that stand with the words of a fact and give another number: a clock that
 * went on after the event it was to time. Not certain (two things may share a word), so the author decides. */
export function otherNumbers(texts: readonly string[], row: FactRow | undefined, manifest: Manifest): string[] {
	const out: string[] = [];
	for (const [name, value] of Object.entries(row?.facts ?? {})) {
		const spec = manifest.facts?.[name];
		if (typeof value !== "number" || !spec) continue;
		const labels = [spec.label.en, spec.label.pl].map(subject);
		const about = texts.filter((text) => { const words = subject(text.replace(/[\d.,]+/g, " ")).filter((word) => /\p{L}{3}/u.test(word)); return words.length > 0 && labels.some((label) => words.filter((word) => label.some((one) => alike(one, word))).length * 2 >= words.length); })
			.map((text) => ({ text, numbers: numbersIn(text) })).filter(({ numbers }) => numbers.length);
		const wrong = about.filter(({ numbers }) => !numbers.some(({ n, off }) => Math.abs(n - Math.abs(value)) <= Math.max(off, Math.abs(value) * 0.02) + 1e-9));
		if (wrong.length) out.push(`${wrong.map(({ text }) => JSON.stringify(text)).join(" and ")} in the last picture, but ${name} (${spec.label.en}) = ${value}${spec.unit ? ` ${spec.unit}` : ""}`);
	}
	return out;
}
/** Numbers of the example that say "none at all" or "all of it". The rule may compute only a part of what the learner spoke of, and then its
 * end says something that never happened: "no noise" where they heard less. */
export function atTheEnds(rows: readonly FactRow[], manifest: Manifest): string[] {
	return Object.entries(rows[0]?.facts ?? {}).flatMap(([name, value]) => {
		const spec = manifest.facts?.[name], share = !!spec?.unit?.trim().startsWith("%");
		const end = typeof value === "number" ? (value === 0 && (share || rows.some((row) => Number(row.facts[name]) > 0)) ? "none at all" : share && value === 100 ? "all of it" : "") : typeof value === "string" && /\b(?:never|nigdy)\b/i.test(value) ? "never" : "";
		return end && spec ? [`${name} (${spec.label.en}${spec.label.pl === spec.label.en ? "" : ` / ${spec.label.pl}`}) = ${JSON.stringify(value)}${spec.unit ? ` ${spec.unit}` : ""}: ${end}`] : [];
	});
}
/** Numbers that the box worked out and writes with a unit or a word, and that nobody gave: a law may give them, or a formula made up for
 * the picture. The marks of a scale are no such numbers. */
export function ownNumbers(texts: readonly string[], row: FactRow | undefined, given: string): { text: string; fact: string; n: number }[] {
	const known = [...numbersIn(given).map(({ n }) => n), ...Object.values(row?.params ?? {}).flat().flatMap((value) => (typeof value === "number" ? [Math.abs(value)] : typeof value === "string" ? numbersIn(value).map(({ n }) => n) : []))];
	const facts = Object.entries(row?.facts ?? {}).filter((entry): entry is [string, number] => typeof entry[1] === "number");
	return texts.filter((text) => /[\p{L}%°]/u.test(text)).flatMap((text) => numbersIn(text).flatMap(({ n, off }) => {
		const fact = n && n !== 100 && !known.some((one) => Math.abs(one - n) <= off) ? facts.find(([, value]) => Math.abs(Math.abs(value) - n) <= Math.max(off, Math.abs(value) * 0.02) + 1e-9) : undefined;
		return fact ? [{ text, fact: fact[0], n }] : [];
	}));
}
/** The caption of a box whose numbers are its own invention: without them, and saying that it is a sketch. A sentence goes as a whole; when none is left, what the box says of
 * itself (`own`) stands there: "this is a sketch" alone tells nobody what to watch. */
export function sketched(caption: string, given: string, step: PlanStep, lang: Lang, own = ""): string {
	const known = [given, ...Object.values({ ...step.params }).flat().map(String), ...Object.values(step.compare?.params ?? {}).flat().map(String)].flatMap(numbersIn).map(({ n }) => n);
	const plain = (text: string) => sentences(text).filter((part) => numbersIn(part).every(({ n }) => known.includes(n))), kept = plain(caption).filter((part) => !isSketch(part) || part.split(/\s+/).length > 5);
	const rest = (kept.length ? plain(caption) : [...plain(own).slice(0, 1), ...plain(caption)]).join(" ");
	return isSketch(rest) ? rest : `${rest}${rest ? `${/[.!?…]$/.test(rest) ? "" : "."} ` : ""}${lang === "pl" ? "To schemat, nie pomiar." : "This is a sketch, not a measurement."}`;
}
/** What the truth round said: undefined = every sentence holds; else a corrected source, or what is wrong. */
export function verdictIn(answer: string): { source?: string; wrong?: string; /** Only of how large something is or where a name stands: nothing in it is untrue. */ size?: true } | undefined {
	const source = /class\s+\w+\s*\(\s*Box\s*\)/.test(answer) ? codeIn(answer) : undefined, size = /^\W*SIZE\b/.test(answer) ? { size: true as const } : {};
	if (source) return { source, wrong: answer.slice(0, Math.max(0, answer.indexOf("```"))).trim().slice(0, 1500), ...size };
	return /^\W*OK\b/i.test(answer) ? undefined : { wrong: answer.trim().slice(0, 1500), ...size };
}

/** A setting of a box that the model wrote, when it can be used: right names, no words of another subject, and nothing
 * the box itself warns of. */
async function opening(engine: Engine, box: Manifest, said: unknown, lang: Lang, signal: AbortSignal): Promise<{ step?: PlanStep; wrong?: string }> {
	if (!isObject(said)) return {};
	const { plan, problems } = checkPlan({ mode: "new", fit: "exact", steps: [{ box: box.id, params: isObject(said.params) ? said.params : {}, caption: said.caption, compare: said.compare ?? null }] }, [box], undefined, { text: "", lang });
	const step = plan?.steps[0];
	if (!step || problems.length) return { wrong: problems.join(" ") };
	const rows = await engine.facts(box.id, [step.params, ...(step.compare ? [{ ...step.params, ...step.compare.params }] : [])], signal);
	const bad = misleading([step], rows).flat();
	if (bad.length) return { wrong: bad.join(" ") };
	// The same numbers may still be drawn as two different things (another word, another place): only the drawings know.
	if (sameSides([step], rows, [box]).length && await drawnAlike(engine, step, signal)) return { wrong: 'Both sides of "compare" look the same.' };
	// A caption with another number than the picture is worse than none.
	const off = strangeNumbers({ text: "", about: "", lang, plan: { ...plan!, title: "", say: "" }, manifests: [box], rows, line: boxLine, contrast: false, remarks: [], doubts: [] }).some((note) => note.includes("the picture has"));
	return { step: off ? { ...step, caption: "" } : step };
}
/** Whether the two sides of a comparison come out as the same drawing. When that cannot be seen: yes, as their numbers say. */
export async function drawnAlike(engine: Pick<Engine, "frame">, { box, params, compare }: PlanStep, signal?: AbortSignal): Promise<boolean> {
	try {
		const [one, other] = await Promise.all([params, { ...params, ...compare?.params }].map((all) => engine.frame(box, all, 480, { signal })));
		return one!.jpeg === other!.jpeg;
	} catch { signal?.throwIfAborted(); return true; }
}
/** How the board opens it. */
const howToOpen = (step: PlanStep): Partial<AuthorJob> => ({ params: step.params, ...(step.compare ? { compare: step.compare } : {}), caption: step.caption.trim() });

// ---------------------------------------------------------------- looking at it
/** For whoever looks at a box that nobody has seen. */
export const BOX_SYSTEM = `You are the last reader before a learner trusts a picture. A program has just learned to draw this one, and nobody has seen it. LOOK at the image: moments of its film from left to right, each with its time above it, the largest is how it ends; under them the last picture with its main slider at both ends, and the narrow view. Pictures called "close" are neighbouring moments round the greatest changes: does anything leap there, or hang in the air? A second image, if there is one, is the film in the narrow view.

Answer with one JSON object and nothing else, keys in this order:
{"sees": "one line, from the image alone: what happens, from first to last. If no image reached you: ${NO_IMAGE}",
"moves": {"each thing that moves": "from where to where, then RIGHT or WRONG for the real thing"},
${FRAMES},
"says": {"each sentence of what it says of itself, and each text in it that claims something": "SEEN, or what the picture shows instead"},
"answers": "YES if its last moment shows the very thing they asked about, large enough to see; else what is missing",
"size": "what is true and only too small, too tight, or far from its name; or NONE",
"wrong": ""}

${HOW_TO_LOOK}
"wrong" is "" when nothing in the drawing is false; what stands under "size" is not false. Otherwise it says in one or two sentences what is drawn wrongly, where and in which moment, and how it has to look. Wrong is: a thing that moves the other way or through another one, a gap where the words say that something holds, a line that ends in the air, a level that stands elsewhere than the words say, names across the thing they name so that it cannot be read, a last picture without the thing they asked about, a picture that denies one of THE WORDS BESIDE IT or tells a simpler story than they do, a thing known of one part and drawn at another where it is not so. Not wrong: taste, colors, a simple drawing, sizes that are said to be a sketch.`;
/** What is drawn wrongly, by an answer to it; undefined: nothing, or it cannot be read. What was noted and then called right counts as noted. */
export function drawnWrong(answer: string): string | undefined {
	const said = jsonIn(answer, "wrong");
	if (!isObject(said)) return undefined;
	const why = typeof said.wrong === "string" ? said.wrong.trim() : "", noted = [...(isObject(said.moves) ? Object.entries(said.moves).filter(([, value]) => typeof value === "string" && /\bWRONG\b/.test(value)).map(([thing, value]) => `${thing}: ${value as string}`) : []), ...framesIn(said.frames).odd];
	if (why && !/^\W*(?:none|nothing|no|ok|n\/a|null|nic|brak|-)\W*$/i.test(why)) return why.slice(0, 900);
	return noted.join("; ").slice(0, 900) || undefined;
}
/** Whether somebody saw it moment by moment. A look that skips a moment vouches for nothing in it. */
export const seenWhole = (answer: string): boolean => { const said = jsonIn(answer, "wrong"); return isObject(said) && framesIn(said.frames).whole; };
interface Words extends Pick<AuthorJob, "say" | "asked" | "caption" | "seen" | "over" | "point" | "instead" | "differs" | "doubt"> { /** The drawing itself is at fault, whatever is written beside it. */ wrong?: string; sheet?: string }
/** The new picture as the board will open it, looked at with the words that its author wrote beside it. They are checked like those of any plan. No `say` when they
 * do not hold: then what is left of the old answer stands there. `own`: numbers of the box's own invention. */
async function answering(s: Services, engine: Engine, box: Manifest, step: PlanStep, open: unknown, wanted: Wanted, own: readonly number[], signal: AbortSignal): Promise<Words> {
	const said = isObject(open) ? open.say : undefined, standing = standingOf(wanted);
	if (standing) return beside(s, engine, box, step, open, standing, wanted, own, signal);
	const mine = (value: unknown) => sentences(typeof value === "string" ? value : "").filter((part) => !numbersIn(part).some(({ n }) => own.includes(n))).join(" "), spoken = mine(said), sees = await s.models.sees("planner").catch(() => false);
	if (!spoken && !sees) return {};
	const { plan, remarks } = checkPlan({ mode: "new", fit: "exact", title: box.title[wanted.lang], say: spoken, steps: [{ ...step, look: mine(isObject(open) ? open.point : ""), compare: step.compare ?? null }] }, [box], undefined, { text: wanted.asked, lang: wanted.lang });
	if (!plan) return {};
	const rows = await engine.facts(box.id, [step.params, ...(step.compare ? [{ ...step.params, ...step.compare.params }] : [])], signal, { words: true, course: true });
	const reading: Reading = { text: wanted.asked, about: "", lang: wanted.lang, plan, manifests: [box], rows, line: boxLine, contrast: holdsContrast(wanted.asked), remarks: [], doubts: [] };
	const sayable = !!plan.say && !disclaims(sentences(plan.say)[0]!) && !remarks.some((note) => note.startsWith("say is in")) && !strangeNumbers(reading).some((note) => note.includes("the picture has"));
	if (!sayable && !sees) return {};
	const sheet = sees ? await engine.sheet(box.id, step.params, () => undefined, { compare: step.compare, signal }).catch(() => { signal.throwIfAborted(); return undefined; }) : undefined, prompt = checkPrompt(reading);
	const answer = await s.models.look({ use: "planner", purpose: "background", system: SIGHT_SYSTEM, prompt, images: sheet ? [sheet] : [], without: { system: CHECK_SYSTEM, prompt }, signal, limits: { silent: 30_000, total: 60_000 }, options: { maxRetries: 0, cacheRetention: "long" } }).catch(() => { signal.throwIfAborted(); return { text: "", saw: false }; });
	const verdict = verdictOf(answer.text), look = plan.steps[0]!.look, good = { ...(sayable ? { say: plan.say, asked: wanted.asked } : {}), ...(look ? { point: look } : {}) }, seen = answer.saw && verdict ? { seen: true as const } : {};
	if (!verdict) return good;
	if (verdict.ok) return { ...good, ...seen };
	const made = verdict.fix && parts(reading, verdict.fix);
	if (answer.saw && (verdict.kind === "picture" || verdict.other || made?.picture)) return { wrong: `${verdict.why}${verdict.other ? ` ${verdict.other}` : ""}`, ...(sheet ? { sheet } : {}) };
	// Without eyes the box keeps its numbers, and words that were written for others do not go out.
	const denied = deniedIn(plan, verdict.denied), left: Words = { ...seen, ...(denied?.captions.length ? { caption: rows[0]?.says?.[wanted.lang] ?? "" } : {}), ...(look && !denied?.looks.length ? { point: look } : {}) };
	if (!made || made.picture || made.refused.length) return left;
	const { say, steps } = made.fix, caption = typeof steps[0]?.caption === "string" ? steps[0].caption : "", point = typeof steps[0]?.look === "string" ? steps[0].look : "";
	// Nobody reads these words again, so they bring no number that the picture does not have.
	if (invented(reading, { ...reading, plan: { ...plan, say: say || plan.say, steps: [{ ...plan.steps[0]!, caption: caption || plan.steps[0]!.caption, ...(point ? { look: point } : {}) }] } }).length) return left;
	// Fault was found with the words and nothing better written: they do not go out as they are.
	const now = say || (sayable && (verdict.kind === "wording" || caption) && !denied?.say.length ? plan.say : "");
	return { ...left, ...(now ? { say: now, asked: wanted.asked } : {}), ...(caption ? { caption } : {}), ...(point ? { point } : {}) };
}

/** The board that waits for it, when there is an answer on it. */
function standingOf(wanted: Wanted): Standing | undefined {
	const now = wanted.now?.();
	return now?.say.trim() && now.steps.length && !GONE_WORDS.has(now.say.trim()) ? now : undefined;
}
/** Both boards looked at before one takes a place on the other. The words that stand there stay; its author gives only the sentence that says what to look at. */
async function beside(s: Services, engine: Engine, box: Manifest, step: PlanStep, open: unknown, now: Standing, wanted: Wanted, own: readonly number[], signal: AbortSignal): Promise<Words> {
	const { lang, asked: text } = wanted, shelf = await engine.catalog(), written = isObject(open) ? (typeof open.point === "string" ? open.point : sentences(typeof open.say === "string" ? open.say : "").filter(sendsTheEye).join(" ")) : "";
	const fits = (part: string) => !disclaims(part) && !wrongLanguage(part, lang) && !numbersIn(part).some(({ n }) => own.includes(n)), given = sentences(written).filter(fits).slice(0, 2).join(" ");
	const readingOf = async (steps: readonly PlanStep[], title: string, say: string): Promise<Reading | undefined> => {
		const manifests = steps.map((one) => (one.box === box.id ? box : shelf.find((m) => m.id === one.box)));
		if (!manifests.every((m) => m !== undefined)) return undefined;
		const rows = (await Promise.all(steps.map((one) => engine.facts(one.box, [one.params, ...(one.compare ? [{ ...one.params, ...one.compare.params }] : [])], signal, { words: true, course: true })))).flat();
		return { text, about: "", lang, plan: { title, say, concept: "", fit: "exact", steps: [...steps] }, manifests: manifests as Manifest[], rows, line: boxLine, contrast: false, remarks: [], doubts: [] };
	};
	const fresh = (await readingOf([step], box.title[lang], given))!, old = await readingOf(now.steps, now.title, now.say).catch(() => { signal.throwIfAborted(); return undefined; });
	const strange = (part: string) => numbersIn(part).some(({ n }) => own.includes(n)) || invented({ ...fresh, plan: { ...fresh.plan, say: now.say } }, { ...fresh, plan: { ...fresh.plan, say: `${now.say} ${part}` } }).length > 0;
	const point = given && !strange(given) ? given : "", plain: Words = { asked: text, over: now.say, point, ...unread(now), doubt: "" };
	if (!old) return plain;
	const sees = await s.models.sees("planner").catch(() => false), sheetOf = (one: PlanStep, view: View = "wide") => engine.sheet(one.box, one.params, () => undefined, { view, compare: one.compare, signal }).catch(() => { signal.throwIfAborted(); return undefined; });
	const [sheet, narrow, ...olds] = sees ? await Promise.all([sheetOf(step), sheetOf(step, "compact"), ...now.steps.map((one) => sheetOf(one))]) : [];
	const sent = sheet ? [["the NEW picture", sheet], ["the NEW picture in the narrow view", narrow], ...olds.map((one, i) => [`OLD PICTURE ${i + 1}`, one])].filter((one): one is [string, string] => one[1] !== undefined) : [], images = sent.map(([, image]) => image);
	const missing = sent.length ? `\n\nIMAGES: ${sent.map(([what], i) => `${i + 1} is ${what}`).join("; ")}.${olds.some((one) => one === undefined) ? " Not every old picture could be sent: read those from what stands about them." : ""}` : "", prompt = `${swapPrompt({ ...fresh, plan: { ...fresh.plan, say: "", steps: [{ ...step, ...(point ? { look: point } : {}) }] } }, old)}${missing}`;
	const look = () => s.models.look({ use: "planner", purpose: "background", system: SWAP_SYSTEM, prompt, images, without: { system: SWAP_SYSTEM, prompt: `${prompt}\n\nNo image comes with this. Judge by the numbers and the texts alone; what only an image can tell counts as right.` }, signal, limits: { silent: 30_000, total: 60_000 }, options: { maxRetries: 0, cacheRetention: "long" } }).catch(() => { signal.throwIfAborted(); return { text: "", saw: false }; });
	let answer = await look(), swap = swapIn(answer.text, now, point, lang, strange);
	// Something came, and it is no answer: asked once more. After that nobody has read the words, so none of them changes.
	if (!swap && answer.text.trim()) { answer = await look(); swap = swapIn(answer.text, now, point, lang, strange); }
	if (!swap) return plain;
	const { doubt: _doubt, ...rest } = plain;
	const words: Words = { ...rest, ...(swap.doubt !== undefined || !answer.saw ? { doubt: swap.doubt ?? "" } : {}), say: swap.say, point: swap.look, instead: swap.instead, ...(swap.caption === undefined ? {} : { caption: isSketch(step.caption) && swap.caption ? sketched(swap.caption, `${text} ${wanted.missing}`, step, lang, fresh.rows[0]?.says?.[lang] ?? box.says[lang]) : swap.caption || (fresh.rows[0]?.says?.[lang] ?? "") }), ...(answer.saw ? { seen: true as const } : {}) };
	const wrong = [answer.saw ? swap.wrong : "", ...(swap.denied.length ? [`It denies the words beside it, which were checked and stay: ${swap.denied.join("; ")}`] : [])].filter(Boolean).join(" ");
	// A quarrel with the words is worth another try only when somebody saw it; what is left of it is told to the learner, who decides.
	if (swap.denied.length && !(answer.saw && swap.wrong)) Object.assign(words, { differs: swap.differs });
	return answer.saw && wrong ? { ...words, wrong, ...(sheet ? { sheet } : {}) } : words;
}

/** The box, saved. `onState` also gets how to open it: `params`, `compare`, `caption`. */
export async function writeBox(s: Services, engine: Engine, folder: string, wanted: Wanted, signal: AbortSignal, onState: (change: Partial<AuthorJob>) => void): Promise<Manifest> {
	const shelf = await engine.catalog();
	const nearest = shelf.find((m) => m.id === wanted.nearest);
	const language = wanted.lang === "pl" ? "Polish" : "English";
	const standing = standingOf(wanted);
	// What the planner ordered in one line may tell a simpler story than the words that were checked: the picture would teach that one.
	let against: string[] = [];
	if (standing) {
		const said = await s.models.ask({ use: "planner", purpose: "background", system: ORDER_SYSTEM, prompt: orderPrompt(wanted.missing, wanted.asked, standing), signal, limits: { silent: 30_000, total: 60_000 }, options: { maxRetries: 0, cacheRetention: "long" } }).catch(() => { signal.throwIfAborted(); return ""; }), order = orderIn(said, wanted.missing);
		if (order.missing !== wanted.missing) s.log.info(`the order for a new box is put right: ${order.against.join("; ") || "written again"}`);
		wanted = { ...wanted, missing: order.missing };
		against = order.against;
	}
	const wordsNow = () => { const now = standingOf(wanted); return now ? `\n\nTHE WORDS BESIDE IT, which were checked and stay:\n${quoted(`${now.title}. ${wordsStay(now.say)}`)}` : ""; };
	const request = `WHAT THE BOX MUST SHOW:\n${quoted(wanted.missing)}\n\nIT CAME UP WHEN SOMEONE ASKED:\n${quoted(wanted.asked)}\n(concept: ${wanted.concept})\nLANGUAGE: the learner reads ${language}. Every word of "example" is ${language}, and so is every text that the box writes by itself, whatever language the request above is in.${standing ? ` These words stand beside the picture. They were checked and they stay: name the same things in the same way, and draw nothing that denies them or tells it more simply:\n${quoted(`${standing.title}. ${wordsStay(standing.say)}`)}${against.length ? `\nFound against the order, and to be drawn as it is said here: ${against.join("; ")}` : ""}` : ""}\n\n${nearest ? `THE NEAREST BOX THERE IS, which was judged not to be enough:\n${boxLine(nearest)}\nIf it does show all of this once it has other words and numbers, write no code: answer only {"reuse": {"params": {every word and number, in ${language}}, "caption": "", ${standing ? `"point": "one sentence in ${language}: what to look at in it"` : `"say": "in ${language}, their question answered in at most three short sentences", "point": "one sentence: what to look at in it"`}}}.\n\n` : ""}IDS THAT ARE TAKEN: ${shelf.map((m) => m.id).join(", ")}`;
	const system = authorSystem(fs.readFileSync(path.join(s.engineDirectory, "AUTHORING.md"), "utf8"));
	const { spec } = await s.models.resolve("author");
	/** `shown`: what it is told about the picture that goes along, when it can see. */
	const ask = async (prompt: string, sheet?: string, shown = "") => (await s.models.look({ use: "author", purpose: "background", system, prompt: sheet ? `${shown}\n\n${prompt}` : prompt, images: sheet ? [sheet] : [], without: { system, prompt }, signal, limits: { silent: 120_000, total: 420_000 }, options: { maxRetries: 1, cacheRetention: "short" } })).text;
	const claims = `${wanted.missing}${wanted.see ? `\n${wanted.see}` : ""}`;
	const truth = (source: string, table: string, shown: readonly string[], odd: readonly string[], ends: readonly string[], own: readonly { text: string; fact: string }[], where = "") => `THEY ASKED:\n${quoted(wanted.asked)}\n\nWHAT THE BOX MUST SHOW:\n${quoted(claims)}${wordsNow()}\n\nYOUR BOX:\n\`\`\`python\n${source}\n\`\`\`\n\nIt can be drawn. These are its own numbers, computed by the program from facts():\n${table}${where}${shown.length ? `\n\nEVERY TEXT IN ITS LAST PICTURE:\n${shown.slice(0, 40).map((text) => JSON.stringify(text)).join(", ")}` : ""}${wrongLanguage(shown.join(" "), wanted.lang) ? `\n\nTHE LEARNER READS ${language}, and these texts are in another language: write them in ${language}.` : ""}${odd.length ? `\n\nTHE PROGRAM FOUND a text and a fact that do not agree. One of them is wrong, unless they are about different things:\n${odd.map((line) => `- ${line}`).join("\n")}` : ""}${ends.length ? `\n\nTHE EXAMPLE STANDS AT THE END OF A RANGE:\n${ends.map((line) => `- ${line}`).join("\n")}\nTheir own words are above. If they said less, quieter or later, and the picture says none or never, or if some of it still happens in the picture, this is false: correct the rule, or let the label in the picture and in facts name only the part that is computed.` : ""}${own.length ? `\n\nNUMBERS THAT NOBODY GAVE, worked out by the box and written in the picture:\n${own.map(({ text, fact }) => `- ${JSON.stringify(text)} (${fact})`).join("\n")}\nIf a known law or a measurement gives them, they stay. If they come from a rule or constants of your own, the picture is a sketch: take them out of it.` : ""}\n\nRead against these numbers, in this order:
1. The question. Does the picture of THE EXAMPLE answer it, so that its last moment shows the very thing they asked about? Each case they name must be reached by a slider or a choice: find the row that shows it. What no row shows, the box does not do.
2. Every sentence of the request, and the box's own "says" and "always": what goes up, what ends empty, what happens at each end and in the middle of a slider. Does any sentence say something else than the numbers? Does the picture deny one of the words beside it?
3. Does facts() compute what the picture shows, or does it only repeat the parameters? Is every number and state in the last picture the one that facts() gives, and does what has happened stay so: a time that was reached does not run on?
4. The picture itself, in the image when one came with this: moments of the film, the ends of the main slider, the narrow view. Does each thing come from where the words say and go where they say, and does everything that is said to hold, push, carry or be fastened touch the other at that moment? Does the part that answers the question fill at least a third of it, in each half of a comparison (give each half a scale of its own if it must)? Does every place, part and object that is named carry its name right there, not in a list beside or below? Is every number that the rule counts or uses drawn where it is counted? Is every word in it ${language}, and one that the learner knows, or explained? A WARNING above about the drawing is a hint: mend it when it is the part that answers, or a name far from its thing.
If something is wrong, say in one or two sentences what the numbers contradict or what of the picture fails, find the cause in the rule or in the example, not in facts(), and write the whole corrected source in one Python code block. When nothing is untrue and it is only too small, too tight or far from its name, begin with the word SIZE. Matters of taste are no reason to change it.
If everything holds, answer OK and then how the board opens the box for this question: {"params": {what differs from the example}, "compare": {"params": {what differs in the second case}, "name": "this case", "other": "the second case"}, "caption": "what to watch for, at most 14 words in ${language}, true of these very numbers; in a sketch without any amount", ${standing ? "" : `"say": "at most three short sentences in ${language}: the first answers what they asked in plain words, then how it comes about", `}"point": "one sentence in ${language}: what to look at in this picture", "sketch": true if the rule or its constants are your own and no known law, else false}. Leave "compare" out when they ask about one case. Name a side by its name, never "on the left": in the narrow view the sides stand one above the other.`;
	let source = "", trouble = "", corrected: string | undefined, sheet: string | undefined, tries = MAX_ATTEMPTS;
	/** The best version so far that somebody looked at and found right, or whose only fault was its size: what the learner is offered when nothing after it holds. `doubt`: something was still held against it. */
	let best: { source: string; id: string; open: unknown; own: { n: number }[]; doubt: boolean; words?: Partial<AuthorJob> } | undefined;
	/** What is wrong goes back to the author, with the picture when there is one. */
	const again = (attempt: number, why: string, picture?: string) => { trouble = why; sheet = picture; s.log.info(`new box, attempt ${attempt}: ${why}`); onState({ error: why.slice(0, 500) }); };
	/** On the shelf, so that the engine draws it as the board will. */
	async function shelve(code: string, name: string): Promise<{ saved: Manifest; file: string }> {
		const free = freeId(code, name, new Set(shelf.map((m) => m.id))), note = `# Written by ${spec.id} on ${new Date().toISOString().slice(0, 10)} for: ${wanted.asked.replace(/\s+/g, " ").slice(0, 200)}\n`;
		fs.mkdirSync(folder, { recursive: true });
		const file = path.join(folder, `${free.id}.py`);
		signal.throwIfAborted();
		fs.writeFileSync(`${file}.tmp`, note + free.source);
		fs.renameSync(`${file}.tmp`, file);
		await engine.reload();
		const saved = (await engine.catalog()).find((m) => m.id === free.id);
		if (!saved) { fs.rmSync(file, { force: true }); throw new Error(`the saved box ${free.id} was not accepted by the engine`); }
		return { saved, file };
	}
	/** How the board opens a box that is on the shelf, with the words beside it, looked at once more as it opens. `looked`: somebody saw its film moment by moment and found nothing wrong. */
	async function opened(saved: Manifest, open: unknown, own: readonly { n: number }[], looked: boolean): Promise<Partial<AuthorJob> & Pick<Words, "wrong" | "sheet">> {
		// The words it was written with are words of this subject, also those that its example leaves to the default. The example does when the setting for the question cannot be used.
		const { step, wrong } = await opening(engine, saved, isObject(open) ? { ...open, params: { ...complete(saved, saved.example), ...(isObject(open.params) ? open.params : {}) } } : undefined, wanted.lang, signal).catch((error: Error) => { signal.throwIfAborted(); return { step: undefined, wrong: error.message }; });
		if (wrong) s.log.info(`new box ${saved.id}: it opens with its example, because the setting for the question cannot be used: ${wrong}`);
		if (!step) return { caption: saved.says[wanted.lang], ...(looked ? { seen: true } : { doubt: "" }) };
		const invented = isObject(open) && open.sketch === true, unsaid = !isObject(open) || typeof open.sketch !== "boolean";
		// Asked and not answered: then at least the sentence beside the picture does not vouch for them.
		const caption = invented ? sketched(step.caption, `${wanted.asked} ${claims}`, step, wanted.lang, saved.says[wanted.lang]) : unsaid && own.length ? sentences(step.caption).filter((part) => !numbersIn(part).some(({ n }) => own.some((one) => one.n === n))).join(" ") || saved.says[wanted.lang] : step.caption;
		const words = await answering(s, engine, saved, { ...step, caption }, open, wanted, invented || unsaid ? own.map(({ n }) => n) : [], signal).catch((): Words => { signal.throwIfAborted(); return { doubt: "" }; });
		// Read without an answer on the board, it was looked at as any picture is, not moment by moment: that is known from its film.
		return { ...howToOpen({ ...step, caption }), ...words, ...(words.doubt === undefined && !(words.seen && looked) && words.over === undefined ? { doubt: "" } : {}) };
	}
	/** Ready for the learner. What is still held against it is told, and then it does not take a place by itself. */
	const hand = ({ wrong, sheet: _sheet, ...words }: Partial<AuthorJob> & Pick<Words, "wrong" | "sheet">, doubt: boolean) => { const now = { ...words, ...(wrong || doubt ? { doubt: words.doubt ?? "" } : {}) }; if (now.doubt !== undefined) delete now.seen; onState(now); };
	for (let attempt = 1; attempt <= tries; attempt++) {
		signal.throwIfAborted();
		const last = attempt >= MAX_ATTEMPTS;
		onState({ state: attempt === 1 ? "writing" : "repairing", attempt: Math.min(attempt, MAX_ATTEMPTS) });
		const prompt = attempt === 1 ? request : `${request}\n\n${source ? `YOUR LAST VERSION:\n\`\`\`python\n${source}\n\`\`\`\n\n` : ""}IT DID NOT PASS:\n${trouble}\n\nFind the cause, not only the line, and check that the same mistake is nowhere else. Write the whole corrected source in one code block.`;
		// A correction from the truth round is this attempt's version: no other call is needed to have one.
		const written = corrected ?? await ask(prompt, sheet, "THE IMAGE shows your last version: moments of its film, and its ends.").catch((error) => { signal.throwIfAborted(); if (best) return ""; throw error; }), reused = !corrected && nearest && !/class\s+\w+\s*\(\s*Box\s*\)/.test(written) ? jsonIn(written, "reuse") : undefined;
		corrected = undefined;
		signal.throwIfAborted();
		// Its author does not answer any more, and there is a version to show.
		if (!written && best) break;
		if (isObject(reused)) {
			const { step, wrong } = await opening(engine, nearest!, reused.reuse, wanted.lang, signal), words = step && await answering(s, engine, nearest!, step, reused.reuse, wanted, [], signal);
			if (step && (!words!.wrong || (words!.differs !== undefined && last))) { hand({ ...howToOpen(step), ...words }, false); return nearest!; }
			again(attempt, `The box ${nearest!.id} cannot be reused like this. ${words?.wrong ?? wrong ?? ""}`, words?.sheet);
			continue;
		}
		source = codeIn(written);
		onState({ state: "checking", attempt: Math.min(attempt, MAX_ATTEMPTS) });
		try {
			let open: unknown, own: { n: number }[] = [], small = "";
			const { manifest, table, texts = [], sheet: film, narrow } = await engine.check(source, signal);
			// Somebody else than its author looks first: an author sees what was meant.
			let looked = false, whole = false;
			if (film && await s.models.sees("planner").catch(() => false)) {
				const prompt = `THEY ASKED:\n${quoted(wanted.asked)}\n\nWHAT THE PICTURE MUST SHOW:\n${quoted(claims)}${wordsNow()}\n\nWHAT IT SAYS OF ITSELF: ${manifest.says[wanted.lang]} ${manifest.always?.[wanted.lang] ?? ""}\nTEXTS IN IT: ${texts.slice(0, 40).map((text) => JSON.stringify(text)).join(", ") || "none"}${table?.[0] ? `\nITS NUMBERS: ${Object.entries(table[0].facts).map(([name, value]) => `${manifest.facts?.[name]?.label.en ?? name} = ${JSON.stringify(value)}`).join(", ")}` : ""}${measured(table?.[0], !!manifest.links)}${declared(manifest, table?.[0])}`;
				const said = await s.models.look({ use: "planner", purpose: "background", system: BOX_SYSTEM, prompt, images: [film, ...(narrow ? [narrow] : [])], without: { system: LOOK_SYSTEM, prompt: "Answer NO." }, signal, limits: { silent: 30_000, total: 60_000 }, options: { maxRetries: 0, cacheRetention: "long" } }).catch(() => { signal.throwIfAborted(); return { text: "", saw: false }; });
				const wrong = said.saw ? drawnWrong(said.text) : undefined, answer = jsonIn(said.text, "wrong");
				looked = said.saw && answer !== undefined;
				whole = looked && seenWhole(said.text);
				if (looked && isObject(answer) && typeof answer.size === "string" && !/^\W*(?:none|nothing|no|ok|n\/a|-)?\W*$/i.test(answer.size)) small = answer.size.trim().slice(0, 400);
				signal.throwIfAborted();
				if (wrong) { again(attempt, `Somebody looked at the film, and the drawing is wrong: ${wrong}`, film); continue; }
			}
			if (table?.length) {
				const before = best;
				// Until its author has read the numbers, too: if no answer comes, a version that somebody found right is not lost.
				if (looked) best = { source, id: manifest.id, open, own, doubt: true };
				const said = await ask(truth(source, tableText(table, manifest), texts, otherNumbers(texts, table[0], manifest), atTheEnds(table, manifest), own = ownNumbers(texts, table[0], `${wanted.asked} ${claims}`), `${measured(table[0], !!manifest.links)}${small ? `\n\nSOMEBODY LOOKED AT THE FILM and found nothing untrue, only this of its measures: ${small}` : ""}`), film, "THE IMAGE shows your box: moments of its film from left to right, the largest is the end; under them the main slider at both ends, and the narrow view."), verdict = verdictIn(said);
				if (!verdict) open = jsonIn(said, "params");
				signal.throwIfAborted();
				if (verdict) {
					corrected = verdict.source;
					// Seen and found right, and its author would only have it larger, or gives no reason: until the correction holds, this one is the best there is.
					best = before;
					if (verdict.size || (looked && verdict.source && !verdict.wrong)) best = { source, id: manifest.id, open, own, doubt: !verdict.size };
					if (corrected && last) tries = Math.min(MAX_ATTEMPTS + MORE_ROUNDS, attempt + 1);
					again(attempt, verdict.size ? `Only its measures: ${verdict.wrong}` : `The numbers of the box contradict the request: ${verdict.wrong || "see the corrected source"}`, film);
					continue;
				}
			}
			const { saved, file } = await shelve(source, manifest.id), words = await opened(saved, open, own, looked && whole);
			// A quarrel with the words that is left on the last try is told to the learner.
			if (words.wrong) {
				if (words.differs !== undefined && last) { hand(words, false); return saved; }
				// It was right by itself, and somebody still held this against it as it opens: the learner may have it, and is told.
				best = { source, id: manifest.id, open, own, doubt: true, words: { ...words } };
				if (!last) {
					fs.rmSync(file, { force: true });
					await engine.reload();
					again(attempt, `Somebody looked at the box as it opens for this question, and the drawing is wrong: ${words.wrong}`, words.sheet);
					continue;
				}
			}
			hand(words, false);
			return saved;
		} catch (error) {
			signal.throwIfAborted();
			if (error instanceof EngineRefusal) {
				again(attempt, `${error.stage ? `at the step "${error.stage}": ` : ""}${error.message}`);
				// It can be drawn, and a word is cut or a plot too flat: such a remark alone never costs the box.
				if (last && (error.stage === "frame" || error.stage === "render")) tries = Math.min(MAX_ATTEMPTS + MORE_ROUNDS, attempt + 1);
			} else if (error instanceof EngineGone && (error.why === "exit" || error.why === "timeout")) again(attempt, "It ran for much too long or used too much memory, and had to be stopped.");
			else if (best) break;
			else throw error;
		}
	}
	if (best) {
		s.log.info(`new box: the last version did not hold (${trouble.slice(0, 200)}), and the best one before it is offered`);
		const { saved } = await shelve(best.source, best.id), words = best.words ?? await opened(saved, best.open, best.own, true);
		// Something was still held against it, be it only its size, and no other version followed: that is for the learner to take, not for the program to put in place.
		hand(words, true);
		return saved;
	}
	throw new ProblemError({ code: "bad-plan", message: s.say({ en: "A new box could not be written in {n} attempts. The last reason: {why}", pl: "Nie udało się napisać nowej wizualizacji w {n} próbach. Ostatni powód: {why}" }, { n: MAX_ATTEMPTS, why: trouble.slice(0, 300) }) });
}
