import fs from "node:fs";
import path from "node:path";
import { ProblemError } from "../../shared/problem.ts";
import type { AuthorJob, Lang, Manifest } from "../../shared/types.ts";
import type { Services } from "../services/index.ts";
import { authorSystem } from "./author-brief.ts";
import type { Engine } from "./engine.ts";
import { EngineGone, EngineRefusal } from "./worker-process.ts";

/** Writes a box that did not exist: a stronger model writes it, the engine fences, loads, draws and
 * renders it, and each failure goes back to the model, up to three times. */

export const MAX_ATTEMPTS = 4;
export interface Wanted { missing: string; asked: string; concept: string; nearest: string; lang: Lang }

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

export async function writeBox(s: Services, engine: Engine, folder: string, wanted: Wanted, signal: AbortSignal, onState: (change: Partial<AuthorJob>) => void): Promise<Manifest> {
	const shelf = await engine.catalog();
	const nearest = shelf.find((m) => m.id === wanted.nearest);
	const request = `WHAT THE BOX MUST SHOW:\n"""${wanted.missing}"""\n\nIT CAME UP WHEN SOMEONE ASKED:\n"""${wanted.asked}"""\n(concept: ${wanted.concept})\nWrite the words of "example" in ${wanted.lang === "pl" ? "Polish" : "English"}, unless the request is in another language.\n\n${nearest ? `THE NEAREST BOX THERE IS, which is not enough: ${nearest.id}, ${nearest.says.en}\n\n` : ""}IDS THAT ARE TAKEN: ${shelf.map((m) => m.id).join(", ")}`;
	const system = authorSystem(fs.readFileSync(path.join(s.engineDirectory, "AUTHORING.md"), "utf8"));
	const { spec } = await s.models.resolve("author");
	let source = "", trouble = "";
	for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
		signal.throwIfAborted();
		onState({ state: attempt === 1 ? "writing" : "repairing", attempt });
		const prompt = attempt === 1 ? request : `${request}\n\nYOUR LAST VERSION:\n\`\`\`python\n${source}\n\`\`\`\n\nIT DID NOT PASS:\n${trouble}\n\nFind the cause, not only the line, and check that the same mistake is nowhere else. Write the whole corrected source in one code block.`;
		source = codeIn(await s.models.ask({ use: "author", purpose: "background", system, prompt, signal, options: { timeoutMs: 5 * 60_000, maxRetries: 1, cacheRetention: "short" } }));
		signal.throwIfAborted();
		onState({ state: "checking", attempt });
		try {
			const { manifest } = await engine.check(source, signal);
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
