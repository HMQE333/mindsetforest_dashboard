import fs from "node:fs";
import path from "node:path";
import { ProblemError } from "../../shared/problem.ts";
import type { AuthorJob, FactRow, Lang, Manifest, PlanStep } from "../../shared/types.ts";
import { isObject } from "../input.ts";
import type { Services } from "../services/index.ts";
import { jsonIn } from "../services/models.ts";
import { authorSystem } from "./author-brief.ts";
import { CHECK_SYSTEM, checkPrompt, deniedIn, guarded, invented, misleading, numbersIn, quoted, sameSides, sound, strangeNumbers, type Reading, verdictOf } from "./check.ts";
import type { Engine } from "./engine.ts";
import { complete } from "./params.ts";
import { boxLine, checkPlan, holdsContrast } from "./planner.ts";
import { EngineGone, EngineRefusal } from "./worker-process.ts";
import { subject, wrongLanguage } from "./words.ts";
import { alike, disclaims, isSketch, sentences } from "./wording.ts";

/** Writes a box that did not exist: a stronger model writes it, the engine fences, loads, draws and
 * renders it, and the request is read against the numbers the box computes. Each failure goes back to the
 * model, up to three times. A box whose numbers contradict the request is not saved: a picture that teaches
 * the opposite is worse than none. The box then opens with the setting that answers the question. */

export const MAX_ATTEMPTS = 4;
export interface Wanted { missing: string; asked: string; concept: string; nearest: string; /** Of the lesson or the setting, not of the request: the tutor asks in English in a Polish lesson. */ lang: Lang; /** Title and answer that stand beside the picture now: they hold the words of the lesson. */ beside?: string; /** What the learner should notice, when the planner said it. */ see?: string }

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
/** The caption of a box whose numbers are its own invention: without them, and saying that it is a sketch. A sentence goes as a whole. */
export function sketched(caption: string, given: string, step: PlanStep, lang: Lang): string {
	const known = [given, ...Object.values({ ...step.params }).flat().map(String), ...Object.values(step.compare?.params ?? {}).flat().map(String)].flatMap(numbersIn).map(({ n }) => n);
	const rest = sentences(caption).filter((part) => numbersIn(part).every(({ n }) => known.includes(n))).join(" ");
	return isSketch(rest) ? rest : `${rest}${rest ? `${/[.!?…]$/.test(rest) ? "" : "."} ` : ""}${lang === "pl" ? "To schemat, nie pomiar." : "This is a sketch, not a measurement."}`;
}
/** What the truth round said: undefined = every sentence holds; else a corrected source, or what is wrong. */
export function verdictIn(answer: string): { source?: string; wrong?: string } | undefined {
	const source = /class\s+\w+\s*\(\s*Box\s*\)/.test(answer) ? codeIn(answer) : undefined;
	if (source) return { source, wrong: answer.slice(0, Math.max(0, answer.indexOf("```"))).trim().slice(0, 1500) };
	return /^\W*OK\b/i.test(answer) ? undefined : { wrong: answer.trim().slice(0, 1500) };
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
/** A box that nobody wrote a caption for says itself what it shows. */
const howToOpen = (step: PlanStep, box: Manifest, lang: Lang): Partial<AuthorJob> => ({ params: step.params, ...(step.compare ? { compare: step.compare } : {}), caption: step.caption.trim() || box.says[lang] });

/** The words beside the new picture, from the one who knows both it and the question. They are checked like those of any plan: by the program, and read once
 * against the numbers. Undefined when they do not hold: then what is left of the old answer stands there. `own`: numbers of the box's own invention. */
async function answering(s: Services, engine: Engine, box: Manifest, step: PlanStep, said: unknown, wanted: Wanted, own: readonly number[], signal: AbortSignal): Promise<Pick<AuthorJob, "say" | "asked" | "caption">> {
	if (typeof said !== "string" || !said.trim()) return {};
	const answer = { mode: "new", fit: "exact", title: box.title[wanted.lang], say: sentences(said).filter((part) => !numbersIn(part).some(({ n }) => own.includes(n))).join(" "), steps: [{ ...step, compare: step.compare ?? null }] };
	const { plan, remarks } = checkPlan(answer, [box], undefined, { text: wanted.asked, lang: wanted.lang });
	if (!plan?.say || disclaims(sentences(plan.say)[0]!) || remarks.some((note) => note.startsWith("say is in"))) return {};
	const rows = await engine.facts(box.id, [step.params, ...(step.compare ? [{ ...step.params, ...step.compare.params }] : [])], signal, { words: true, course: true });
	const reading: Reading = { text: wanted.asked, about: "", lang: wanted.lang, plan: { ...plan, fit: "exact" }, manifests: [box], rows, line: boxLine, contrast: holdsContrast(wanted.asked), remarks: [], doubts: [] };
	if (strangeNumbers(reading).some((note) => note.includes("the picture has"))) return {};
	const verdict = sound(verdictOf(await s.models.ask({ use: "planner", purpose: "background", system: CHECK_SYSTEM, prompt: checkPrompt(reading), signal, limits: { silent: 30_000, total: 60_000 }, options: { maxRetries: 0, cacheRetention: "long" } }).catch(() => { signal.throwIfAborted(); return ""; })), reading);
	if (!verdict || verdict.ok) return { say: plan.say, asked: wanted.asked };
	/** A caption that the numbers deny does not go out either, whether or not a better one was written. */
	const denied = deniedIn(reading, verdict)?.captions.length ? { caption: box.says[wanted.lang] } : {};
	if (!verdict.fix) return denied;
	const fix = guarded(wanted.asked, answer, verdict, verdict.fix, strangeNumbers(reading), plan.steps, { manifests: [box], contrast: reading.contrast });
	// The words were written for numbers that this box does not open with.
	if (fix.refused || (Array.isArray(fix.steps) && isObject(fix.steps[0]) && (fix.steps[0].compare !== undefined || Object.keys(isObject(fix.steps[0].params) ? fix.steps[0].params : {}).length))) return denied;
	const caption = Array.isArray(fix.steps) && isObject(fix.steps[0]) && typeof fix.steps[0].caption === "string" ? fix.steps[0].caption : "";
	// Nobody reads these words again, so they bring no number that the picture does not have.
	if (invented(reading, { ...reading, plan: { ...reading.plan, say: String(fix.say || plan.say), steps: [{ ...plan.steps[0]!, caption: caption || plan.steps[0]!.caption }] } }).length) return denied;
	// Fault was found with the words and nothing better written: they do not go out as they are.
	const say = typeof fix.say === "string" && fix.say.trim() ? fix.say : verdict.kind === "wording" || caption ? plan.say : "";
	return { ...denied, ...(say ? { say, asked: wanted.asked } : {}), ...(caption ? { caption } : {}) };
}

/** The box, saved. `onState` also gets how to open it: `params`, `compare`, `caption`. */
export async function writeBox(s: Services, engine: Engine, folder: string, wanted: Wanted, signal: AbortSignal, onState: (change: Partial<AuthorJob>) => void): Promise<Manifest> {
	const shelf = await engine.catalog();
	const nearest = shelf.find((m) => m.id === wanted.nearest);
	const language = wanted.lang === "pl" ? "Polish" : "English";
	const request = `WHAT THE BOX MUST SHOW:\n${quoted(wanted.missing)}\n\nIT CAME UP WHEN SOMEONE ASKED:\n${quoted(wanted.asked)}\n(concept: ${wanted.concept})\nLANGUAGE: the learner reads ${language}. Every word of "example" is ${language}, and so is every text that the box writes by itself, whatever language the request above is in.${wanted.beside?.trim() ? ` These words stand beside the picture; name the same things in the same way:\n${quoted(wanted.beside)}` : ""}\n\n${nearest ? `THE NEAREST BOX THERE IS, which was judged not to be enough:\n${boxLine(nearest)}\nIf it does show all of this once it has other words and numbers, write no code: answer only {"reuse": {"params": {every word and number, in ${language}}, "caption": "", "say": "in ${language}, their question answered in at most three short sentences, then what to look at"}}.\n\n` : ""}IDS THAT ARE TAKEN: ${shelf.map((m) => m.id).join(", ")}`;
	const system = authorSystem(fs.readFileSync(path.join(s.engineDirectory, "AUTHORING.md"), "utf8"));
	const { spec } = await s.models.resolve("author");
	const ask = (prompt: string) => s.models.ask({ use: "author", purpose: "background", system, prompt, signal, limits: { silent: 120_000, total: 420_000 }, options: { maxRetries: 1, cacheRetention: "short" } });
	const claims = `${wanted.missing}${wanted.see ? `\n${wanted.see}` : ""}`;
	const truth = (source: string, table: string, shown: readonly string[], odd: readonly string[], ends: readonly string[], own: readonly { text: string; fact: string }[]) => `THEY ASKED:\n${quoted(wanted.asked)}\n\nWHAT THE BOX MUST SHOW:\n${quoted(claims)}\n\nYOUR BOX:\n\`\`\`python\n${source}\n\`\`\`\n\nIt can be drawn. These are its own numbers, computed by the program from facts():\n${table}${shown.length ? `\n\nEVERY TEXT IN ITS LAST PICTURE:\n${shown.slice(0, 40).map((text) => JSON.stringify(text)).join(", ")}` : ""}${wrongLanguage(shown.join(" "), wanted.lang) ? `\n\nTHE LEARNER READS ${language}, and these texts are in another language: write them in ${language}.` : ""}${odd.length ? `\n\nTHE PROGRAM FOUND a text and a fact that do not agree. One of them is wrong, unless they are about different things:\n${odd.map((line) => `- ${line}`).join("\n")}` : ""}${ends.length ? `\n\nTHE EXAMPLE STANDS AT THE END OF A RANGE:\n${ends.map((line) => `- ${line}`).join("\n")}\nTheir own words are above. If they said less, quieter or later, and the picture says none or never, or if some of it still happens in the picture, this is false: correct the rule, or let the label in the picture and in facts name only the part that is computed.` : ""}${own.length ? `\n\nNUMBERS THAT NOBODY GAVE, worked out by the box and written in the picture:\n${own.map(({ text, fact }) => `- ${JSON.stringify(text)} (${fact})`).join("\n")}\nIf a known law or a measurement gives them, they stay. If they come from a rule or constants of your own, the picture is a sketch: take them out of it.` : ""}\n\nRead against these numbers, in this order:
1. The question. Does the picture of THE EXAMPLE answer it, so that its last moment shows the very thing they asked about? Each case they name must be reached by a slider or a choice: find the row that shows it. What no row shows, the box does not do.
2. Every sentence of the request, and the box's own "says" and "always": what goes up, what ends empty, what happens at each end and in the middle of a slider. Does any sentence say something else than the numbers?
3. Does facts() compute what the picture shows, or does it only repeat the parameters? Is every number and state in the last picture the one that facts() gives, and does what has happened stay so: a time that was reached does not run on?
4. The picture itself. Does the part that answers the question fill at least a third of it, in each half of a comparison (give each half a scale of its own if it must)? Does every place, part and object that is named carry its name right there, not in a list beside or below? Is every number that the rule counts or uses drawn where it is counted? Is every word in it ${language}, and one that the learner knows, or explained? A WARNING above about the drawing is a hint: mend it when it is the part that answers, or a name far from its thing.
If something is wrong, say in one or two sentences what the numbers contradict or what of the picture fails, find the cause in the rule or in the example, not in facts(), and write the whole corrected source in one Python code block. Matters of taste are no reason to change it.
If everything holds, answer OK and then how the board opens the box for this question: {"params": {what differs from the example}, "compare": {"params": {what differs in the second case}, "name": "this case", "other": "the second case"}, "caption": "what to watch for, at most 14 words in ${language}, true of these very numbers", "say": "at most three short sentences in ${language}: the first answers what they asked in plain words, then how it comes about, then what of it to look at", "sketch": true if the rule or its constants are your own and no known law, else false}. Leave "compare" out when they ask about one case.`;
	let source = "", trouble = "", corrected: string | undefined;
	for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
		signal.throwIfAborted();
		onState({ state: attempt === 1 ? "writing" : "repairing", attempt });
		const prompt = attempt === 1 ? request : `${request}\n\n${source ? `YOUR LAST VERSION:\n\`\`\`python\n${source}\n\`\`\`\n\n` : ""}IT DID NOT PASS:\n${trouble}\n\nFind the cause, not only the line, and check that the same mistake is nowhere else. Write the whole corrected source in one code block.`;
		// A correction from the truth round is this attempt's version: no other call is needed to have one.
		const written = corrected ?? await ask(prompt), again = !corrected && nearest && !/class\s+\w+\s*\(\s*Box\s*\)/.test(written) ? jsonIn(written, "reuse") : undefined;
		corrected = undefined;
		signal.throwIfAborted();
		if (isObject(again)) {
			const { step, wrong } = await opening(engine, nearest!, again.reuse, wanted.lang, signal);
			if (step) { onState({ ...howToOpen(step, nearest!, wanted.lang), ...await answering(s, engine, nearest!, step, isObject(again.reuse) ? again.reuse.say : undefined, wanted, [], signal) }); return nearest!; }
			trouble = `The box ${nearest!.id} cannot be reused like this. ${wrong ?? ""}`;
			s.log.info(`new box, attempt ${attempt}: ${trouble}`);
			onState({ error: trouble.slice(0, 500) });
			continue;
		}
		source = codeIn(written);
		onState({ state: "checking", attempt });
		try {
			let open: unknown, own: { n: number }[] = [];
			const { manifest, table, texts = [] } = await engine.check(source, signal);
			if (table?.length) {
				const said = await ask(truth(source, tableText(table, manifest), texts, otherNumbers(texts, table[0], manifest), atTheEnds(table, manifest), own = ownNumbers(texts, table[0], `${wanted.asked} ${claims}`))), verdict = verdictIn(said);
				if (!verdict) open = jsonIn(said, "params");
				signal.throwIfAborted();
				if (verdict) {
					corrected = verdict.source;
					trouble = `The numbers of the box contradict the request: ${verdict.wrong || "see the corrected source"}`;
					s.log.info(`new box, attempt ${attempt}: ${trouble}`);
					onState({ error: trouble.slice(0, 500) });
					continue;
				}
			}
			const free = freeId(source, manifest.id, new Set(shelf.map((m) => m.id)));
			const note = `# Written by ${spec.id} on ${new Date().toISOString().slice(0, 10)} for: ${wanted.asked.replace(/\s+/g, " ").slice(0, 200)}\n`;
			fs.mkdirSync(folder, { recursive: true });
			const file = path.join(folder, `${free.id}.py`);
			signal.throwIfAborted();
			fs.writeFileSync(`${file}.tmp`, note + free.source);
			fs.renameSync(`${file}.tmp`, file);
			await engine.reload();
			const saved = (await engine.catalog()).find((m) => m.id === free.id);
			if (!saved) { fs.rmSync(file, { force: true }); throw new Error(`the saved box ${free.id} was not accepted by the engine`); }
			// The words it was written with are words of this subject, also those that its example leaves to the default. The example does when the setting for the question cannot be used.
			const { step, wrong } = await opening(engine, saved, isObject(open) ? { ...open, params: { ...complete(saved, saved.example), ...(isObject(open.params) ? open.params : {}) } } : undefined, wanted.lang, signal).catch((error: Error) => { signal.throwIfAborted(); return { step: undefined, wrong: error.message }; });
			if (wrong) s.log.info(`new box ${free.id}: it opens with its example, because the setting for the question cannot be used: ${wrong}`);
			if (step) {
				const invented = isObject(open) && open.sketch === true, unsaid = !isObject(open) || typeof open.sketch !== "boolean";
				// Asked and not answered: then at least the sentence beside the picture does not vouch for them.
				const caption = invented ? sketched(step.caption, `${wanted.asked} ${claims}`, step, wanted.lang) : unsaid && own.length ? sentences(step.caption).filter((part) => !numbersIn(part).some(({ n }) => own.some((one) => one.n === n))).join(" ") : step.caption;
				const words = await answering(s, engine, saved, { ...step, caption }, isObject(open) ? open.say : undefined, wanted, invented || unsaid ? own.map(({ n }) => n) : [], signal).catch(() => { signal.throwIfAborted(); return {}; });
				onState({ ...howToOpen({ ...step, caption }, saved, wanted.lang), ...words });
			} else onState({ caption: saved.says[wanted.lang] });
			return saved;
		} catch (error) {
			signal.throwIfAborted();
			if (error instanceof EngineRefusal) trouble = `${error.stage ? `at the step "${error.stage}": ` : ""}${error.message}`;
			else if (error instanceof EngineGone && (error.why === "exit" || error.why === "timeout")) trouble = "It ran for much too long or used too much memory, and had to be stopped.";
			else throw error;
			s.log.info(`new box, attempt ${attempt}: ${trouble}`);
			onState({ error: trouble.slice(0, 500) });
		}
	}
	throw new ProblemError({ code: "bad-plan", message: s.say({ en: "A new box could not be written in {n} attempts. The last reason: {why}", pl: "Nie udało się napisać nowej wizualizacji w {n} próbach. Ostatni powód: {why}" }, { n: MAX_ATTEMPTS, why: trouble.slice(0, 300) }) });
}
