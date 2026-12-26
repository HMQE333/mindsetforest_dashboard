import fs from "node:fs";
import path from "node:path";
import { ProblemError } from "../../shared/problem.ts";
import type { AuthorJob, FactRow, Lang, Manifest } from "../../shared/types.ts";
import type { Services } from "../services/index.ts";
import { authorSystem } from "./author-brief.ts";
import type { Engine } from "./engine.ts";
import { EngineGone, EngineRefusal } from "./worker-process.ts";

/** Writes a box that did not exist: a stronger model writes it, the engine fences, loads, draws and
 * renders it, and the request is read against the numbers the box computes. Each failure goes back to the
 * model, up to three times. A box whose numbers contradict the request is not saved: a picture that teaches
 * the opposite is worse than none. */

export const MAX_ATTEMPTS = 4;
export interface Wanted { missing: string; asked: string; concept: string; nearest: string; lang: Lang; /** What the learner should notice, when the planner said it. */ see?: string }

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

/** The numbers of a box as a small table: the example, then one parameter at a time at its ends. */
export function tableText(rows: readonly FactRow[], manifest: Manifest): string {
	const base = rows[0]?.params ?? {}, facts = Object.keys(manifest.facts ?? {});
	const line = (row: FactRow, i: number) => {
		const moved = Object.entries(row.params).filter(([name, value]) => JSON.stringify(value) !== JSON.stringify(base[name])).map(([name, value]) => `${name} = ${JSON.stringify(value)}`);
		return `${i ? moved.join(", ") || "the example again" : "THE EXAMPLE"}: ${facts.map((name) => `${name} = ${JSON.stringify(row.facts[name])}`).join(", ")}${row.warnings.length ? `  WARNING ${row.warnings.join("; ")}` : ""}`;
	};
	const numbers = Object.entries(base).filter(([, value]) => typeof value !== "string" && !(Array.isArray(value) && typeof value[0] === "string"));
	return `Numbers of the example: ${numbers.map(([name, value]) => `${name} = ${JSON.stringify(value)}`).join(", ")}\n${rows.map(line).join("\n")}`;
}
/** What the truth round said: undefined = every sentence holds; else a corrected source, or what is wrong. */
export function verdictIn(answer: string): { source?: string; wrong?: string } | undefined {
	const source = /class\s+\w+\s*\(\s*Box\s*\)/.test(answer) ? codeIn(answer) : undefined;
	if (source) return { source, wrong: answer.slice(0, Math.max(0, answer.indexOf("```"))).trim().slice(0, 1500) };
	return /^\W*OK\b/i.test(answer) ? undefined : { wrong: answer.trim().slice(0, 1500) };
}

export async function writeBox(s: Services, engine: Engine, folder: string, wanted: Wanted, signal: AbortSignal, onState: (change: Partial<AuthorJob>) => void): Promise<Manifest> {
	const shelf = await engine.catalog();
	const nearest = shelf.find((m) => m.id === wanted.nearest);
	const request = `WHAT THE BOX MUST SHOW:\n"""${wanted.missing}"""\n\nIT CAME UP WHEN SOMEONE ASKED:\n"""${wanted.asked}"""\n(concept: ${wanted.concept})\nWrite the words of "example" in ${wanted.lang === "pl" ? "Polish" : "English"}, unless the request is in another language.\n\n${nearest ? `THE NEAREST BOX THERE IS, which is not enough: ${nearest.id}, ${nearest.says.en}\n\n` : ""}IDS THAT ARE TAKEN: ${shelf.map((m) => m.id).join(", ")}`;
	const system = authorSystem(fs.readFileSync(path.join(s.engineDirectory, "AUTHORING.md"), "utf8"));
	const { spec } = await s.models.resolve("author");
	const ask = (prompt: string) => s.models.ask({ use: "author", purpose: "background", system, prompt, signal, limits: { silent: 120_000, total: 420_000 }, options: { maxRetries: 1, cacheRetention: "short" } });
	const claims = `${wanted.missing}${wanted.see ? `\n${wanted.see}` : ""}`;
	let source = "", trouble = "", corrected: string | undefined;
	for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
		signal.throwIfAborted();
		onState({ state: attempt === 1 ? "writing" : "repairing", attempt });
		const prompt = attempt === 1 ? request : `${request}\n\nYOUR LAST VERSION:\n\`\`\`python\n${source}\n\`\`\`\n\nIT DID NOT PASS:\n${trouble}\n\nFind the cause, not only the line, and check that the same mistake is nowhere else. Write the whole corrected source in one code block.`;
		// A correction from the truth round is this attempt's version: no other call is needed to have one.
		source = corrected ?? codeIn(await ask(prompt));
		corrected = undefined;
		signal.throwIfAborted();
		onState({ state: "checking", attempt });
		try {
			const { manifest, table } = await engine.check(source, signal);
			if (table?.length) {
				const verdict = verdictIn(await ask(`WHAT THE BOX MUST SHOW:\n"""${claims}"""\n\nIT CAME UP WHEN SOMEONE ASKED:\n"""${wanted.asked}"""\n\nYOUR BOX:\n\`\`\`python\n${source}\n\`\`\`\n\nIt can be drawn. These are its own numbers, computed by the program from facts():\n${tableText(table, manifest)}\n\nRead every sentence of the request, and the box's own "says" and "always", against these numbers: what goes up, what ends empty, what happens at each end of a slider, what a person learns by dragging it. Does any sentence say something else than the numbers? Also: does facts() compute what the picture shows, or does it only repeat the parameters?\nIf everything holds, answer with the one word OK. Otherwise say in one or two sentences which sentence the numbers contradict, find the cause in the rule, not in facts(), and write the whole corrected source in one Python code block. Matters of taste are no reason to change it.`));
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
