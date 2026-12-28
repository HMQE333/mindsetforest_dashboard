import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AuthorJob, Board, FactRow, Theme, View } from "../../src/shared/types.ts";
import { TOOL } from "../../src/shared/types.ts";
import { paramsFor } from "../../src/shared/picture.ts";
import { DIGEST_SYSTEM } from "../../src/backend/context/digest.ts";
import { BOX_SYSTEM } from "../../src/backend/board/author.ts";
import { CHECK_SYSTEM, LOOK_SYSTEM, SIGHT_SYSTEM } from "../../src/backend/board/check.ts";
import { patience } from "../../src/backend/board/new-boxes.ts";
import { ORDER_SYSTEM, SWAP_SYSTEM } from "../../src/backend/board/swap.ts";
import { lessonNow, type Lesson } from "../../src/frontend/lesson.ts";
import { setLang, t } from "../../src/frontend/i18n.ts";
import { boardHost, WELL, type BoardHost } from "../board-kit.ts";
import type { HostOptions } from "../fake-host.ts";
import { rememberEngine } from "./engine-memory.ts";
import type { Prior, Sent } from "./types.ts";

/** One run of a case: the whole backend of the plugin, as `activate` starts it, in a new data folder, with a real engine and the calls that the page
 * would make. Only the model is not there: what the app sends to it is laid down as a file, and the answer is read from one. Each run starts anew and goes
 * as far as there are answers, so it holds no state of its own that could differ from the app's. */

export const EXAM_LIMIT = 14;
export interface Exam { folder: string; /** An interpreter with the engine; absent: the fake engine of the unit tests. */ python?: string | undefined }
type Chain = "main" | "author" | "digest";
export interface Round { chain: Chain; n: number; stage: string; /** Without the ending ".prompt.md". */ base: string; images: number }
export interface Waiting { kind: "waiting"; prompt: string; answer: string }
export interface Changed { kind: "changed"; prompt: string; answer: string }
/** A board with what the engine tells of it, as numbers and as pictures on disk. */
export interface Shot { board: Board; steps: { rows: FactRow[]; pictures: Partial<Record<View, string>> }[] }
export interface Finished {
	kind: "finished"; sent: Record<string, unknown>; rounds: Round[]; log: string[]; tutorHears?: string;
	prior?: Shot; first: Shot; settled: Shot; final: Shot; /** The board after a click on "Show it", when the new box was only offered. */ ifTaken?: Shot;
	job?: AuthorJob; refused?: true; source?: string;
}
export interface PlanDone { kind: "planned"; /** What a new box is ordered for. */ missing?: string }

const sha = (text: string | Buffer) => createHash("sha256").update(text).digest("hex").slice(0, 24);
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : undefined);

/** A lesson: turns under lines "## TUTOR" and "## LEARNER"; without them, all of it is what the tutor said last. */
export function readLesson(text: string, title: string): { lesson: Lesson; messages: { role: "user" | "assistant"; text: string }[] } {
	const pieces = text.split(/^## (TUTOR|LEARNER)[ \t]*$/m), messages = pieces.length < 3 ? [{ role: "assistant" as const, text: text.trim() }] : [];
	for (let i = 1; i < pieces.length; i += 2) messages.push({ role: pieces[i] === "TUTOR" ? "assistant" : "user" as never, text: pieces[i + 1]!.trim() });
	return { messages, lesson: lessonNow({ title, transcript: messages.map(({ role, text }) => ({ role, parts: [{ type: "text", text }] })) } as unknown as Parameters<typeof lessonNow>[0]) };
}
/** A profile: "GOAL: ...", "BECOMING: ..." and "KNOWS: ..." (the last one may go on over lines) as in the page; text without these is a note of the learner's. */
export function readProfile(text: string, name: string) {
	const field = (key: string) => new RegExp(`^${key}:[ \\t]*([\\s\\S]*?)(?=^(?:GOAL|BECOMING|KNOWS):|$(?![\\s\\S]))`, "m").exec(text)?.[1]?.trim() ?? "";
	const pack = { name, goal: field("GOAL"), becoming: field("BECOMING"), knows: field("KNOWS"), sources: [] as { id: string; kind: "text"; title: string; text: string }[] };
	if (!pack.goal && !pack.becoming && !pack.knows) pack.sources.push({ id: "note", kind: "text", title: name, text });
	return pack;
}
/** What the page sends for a case. The page's own rules: src/frontend/board-view.ts, main.ts (marked passage), lesson.ts and i18n.ts. */
export function request(one: Sent, lesson: Lesson | undefined): { text: string; source: "dictated" | "typed" | "selection" | "teacher"; about?: string } {
	setLang(one.lang);
	switch (one.source) {
		case "voice": return { text: one.ask.trim(), source: "dictated" };
		case "typed": return { text: one.ask.trim(), source: "typed" };
		case "passage": return { text: one.passage!.replace(/\s+/g, " ").trim().slice(0, 400), source: "selection", about: one.passage!.slice(0, 6000) };
		case "now": return { text: t("showLessonNow"), source: "selection", about: lesson!.now };
		case "tutor": return { text: one.ask, source: "teacher", ...(one.passage ? { about: one.passage } : {}) };
	}
}
export function priorOf(one: Sent, folder: string): Prior | undefined {
	if (one.prior === undefined) return undefined;
	if (typeof one.prior !== "string") return one.prior;
	const file = path.join(folder, "priors", `${one.id}.json`), text = read(file);
	if (!text) throw new Error(`The board before "${one.id}" is only described ("${one.prior}"). Write it as ${file}: {"asked", "title", "say", "concept", "steps": [{"box", "params", "caption", "look"}]}.`);
	return JSON.parse(text) as Prior;
}

const PLACE: Record<Chain, (exam: Exam, one: Sent) => string> = {
	main: (exam, one) => path.join(exam.folder, "answers", one.id, "main"),
	author: (exam, one) => path.join(exam.folder, "answers", one.id, "author"),
	digest: (exam, one) => path.join(exam.folder, "answers", "profiles", `${one.profile}-${one.lang}`),
};
const stageOf = (chain: Chain, system: string, prompt: string): string => {
	if (chain === "digest") return "digest";
	if (system === LOOK_SYSTEM) return "question";
	if (system === SIGHT_SYSTEM || system === CHECK_SYSTEM) return chain === "main" ? "look" : "as-it-opens";
	if (chain === "main") return prompt.includes("\n\nYOUR ANSWER WAS:\n") ? "plan-again" : "plan";
	if (system === ORDER_SYSTEM) return "order";
	if (system === BOX_SYSTEM) return "film";
	if (system === SWAP_SYSTEM) return "both-boards";
	return prompt.includes("\n\nYOUR BOX:\n") ? "numbers" : prompt.includes("\n\nIT DID NOT PASS:\n") ? "write-again" : "write";
};

/** Goes on with "plan" until the board has settled, with "box" until the new box has come to its end, with "all" further on to the pictures of every board. */
export async function run(exam: Exam, one: Sent, until: "plan" | "box" | "all", refused = false): Promise<Waiting | Changed | PlanDone | Finished> {
	for (let pass = 1; ; pass++) {
		const { outcome, computed } = await once(exam, one, until, refused);
		// A machine that had to draw something may have been too slow for a limit of the app, and then a prompt lacks what it should hold. With all of it at hand nothing is late.
		if (!computed || pass === 6) { if (outcome.kind === "waiting") outcome.lay(); return outcome; }
	}
}

async function once(exam: Exam, one: Sent, until: "plan" | "box" | "all", refused: boolean): Promise<{ outcome: (Waiting & { lay(): void }) | Changed | PlanDone | Finished; computed: number }> {
	const scope = "chat_1", view: View = one.view ?? (one.source === "tutor" ? "wide" : "compact"), theme: Theme = one.theme ?? "dark";
	const lessonText = one.lesson === undefined ? undefined : fs.readFileSync(path.join(exam.folder, "lessons", one.lesson), "utf8"), taught = lessonText === undefined ? undefined : readLesson(lessonText, path.parse(one.lesson!).name);
	const prior = priorOf(one, exam.folder), sent = request(one, taught?.lesson);
	const rounds: Round[] = [], count: Record<Chain, number> = { main: 0, author: 0, digest: 0 }, log: string[] = [];
	let host: BoardHost, place: string = scope, stage: "prior" | "case" = "case", priorPlans = 0, over = false, first: Board | undefined;
	let stop!: (outcome: (Waiting & { lay(): void }) | Changed) => void, fail!: (error: Error) => void, settle!: () => void, authorAsked!: () => void;
	const stopped = new Promise<(Waiting & { lay(): void }) | Changed>((ok, no) => { stop = ok; fail = no; }), settled = new Promise<void>((ok) => { settle = ok; }), begun = new Promise<void>((ok) => { authorAsked = ok; });
	stopped.catch(() => {});
	const look = async () => { if (over) throw new Error("the run is over"); return host.call("board.get", { scope: place, view, theme }) as Promise<Board | null>; };

	const ask: NonNullable<HostOptions["ask"]> = async (request) => {
		const system = request.context.systemPrompt ?? "", [message] = request.context.messages, content = message!.content as string | { type: string; text?: string; data?: string }[];
		const prompt = typeof content === "string" ? content : content.filter((part) => part.type === "text").map((part) => part.text).join(""), images = typeof content === "string" ? [] : content.filter((part) => part.type === "image").map((part) => Buffer.from(part.data!, "base64"));
		const chain: Chain = system === DIGEST_SYSTEM ? "digest" : request.purpose === "background" ? "author" : "main", what = stageOf(chain, system, prompt);
		if (stage === "prior" && chain !== "digest") {
			if (chain === "author") return new Promise<never>(() => {});
			if (!what.startsWith("plan")) return JSON.stringify(WELL);
			if (priorPlans++) { fail(new Error(`The board before "${one.id}" is not a valid plan: ${prompt.split("IT CANNOT BE USED AS IT IS:\n")[1]?.split("\n\nWrite the whole")[0] ?? "it was refused"}`)); return new Promise<never>(() => {}); }
			const { asked: _asked, ...plan } = prior!;
			// Never with something missing: its box would be begun and never end, and the one of the case would wait behind it for good.
			return JSON.stringify({ told: [], see: "", mode: "new", fit: "exact", also: [], ...plan, missing: "" });
		}
		const n = ++count[chain], base = path.join(PLACE[chain](exam, one), `${String(n).padStart(2, "0")}-${what}`);
		if (chain === "main" && !what.startsWith("plan") && !first) {
			// The first plan stands there now. With a real model the picture is long up, and a box that is begun beside it long ordered, before a reader answers.
			first = (await look())!;
			for (const end = Date.now() + 15_000; Date.now() < end; await pause(20)) { const now = await look(); if (now?.steps.every((step) => step.still || step.films[view].state === "failed")) break; }
			await pause(150);
			if (["waiting", "writing"].includes((await look())?.author?.state ?? "")) await Promise.race([begun, pause(10_000)]);
		}
		if (chain === "author") { authorAsked(); await settled; if (until === "plan" || refused) return new Promise<never>(() => {}); }
		const pictures = images.map((image, i) => ({ file: `${base}.${i + 1}.jpg`, image })), print = sha([system, prompt, ...images.map((image) => sha(image))].join("\u0000"));
		const text = `(Two lines of the exam harness, which the app does not send. Write your whole answer, and nothing else, to:\n${base}.answer.md)\n\n# SYSTEM\n\n${system}\n\n# USER\n\n${prompt}\n${pictures.length ? `\n# IMAGES, sent with the user message in this order: open each of them\n\n${pictures.map(({ file }, i) => `${i + 1}. ${file}`).join("\n")}\n` : ""}`;
		const answer = read(`${base}.answer.md`), was = read(`${base}.sent`), at = { prompt: `${base}.prompt.md`, answer: `${base}.answer.md` };
		rounds.push({ chain, n, stage: what, base, images: images.length });
		if (answer?.trim()) {
			if (was !== undefined && was !== print) { stop({ kind: "changed", ...at }); return new Promise<never>(() => {}); }
			return answer;
		}
		stop({ kind: "waiting", ...at, lay() {
			fs.mkdirSync(path.dirname(base), { recursive: true });
			for (const { file, image } of pictures) fs.writeFileSync(file, image);
			fs.writeFileSync(at.prompt, text);
			fs.writeFileSync(`${base}.sent`, print);
		} });
		return new Promise<never>(() => {});
	};

	const real = { log: console.log, warn: console.warn }, waited = patience.ms, engine = path.join(import.meta.dirname, "..", "..", "engine");
	const memory = rememberEngine(path.join(exam.folder, ".engine"), engine, () => (host ? path.join(host.dataDirectory, "board", "boxes") : exam.folder));
	console.log = (...line) => { log.push(line.join(" ")); }; console.warn = console.log;
	patience.ms = 0; // the learner looks at the picture for the 20 seconds, and does not touch it
	host = undefined!;
	try {
		host = await boardHost({ sees: true, ask, reader: ask, ...(exam.python ? { python: exam.python } : {}), sessions: { [scope]: { title: taught?.lesson.title ?? "" } } });
		await host.call("settings.get", { browserLang: one.lang });
		const outcome = await Promise.race([stopped, go()]);
		await memory.quiet(180_000);
		return { outcome, computed: memory.computed };
	} finally {
		over = true;
		await host?.close();
		memory.forget();
		patience.ms = waited;
		Object.assign(console, real);
	}

	/** The board when nobody thinks or draws any more. */
	async function ended(ms = 300_000): Promise<Board> {
		return host.until(async () => { const b = await look(); return !!b && (b.phase === "ready" || b.phase === "failed") && b; }, ms);
	}
	async function shot(board: Board): Promise<Shot> {
		if (until !== "all") return { board, steps: [] };
		const e = memory.engine;
		const steps = await Promise.all(board.steps.map(async (step) => {
			const out: Shot["steps"][number] = { rows: [], pictures: {} };
			if (!e || !exam.python) return out;
			out.rows = await e.facts(step.box, [step.params, ...(step.compare ? [{ ...step.params, ...step.compare.params }] : [])], undefined, { words: true, course: true }).catch(() => []);
			for (const seen of ["wide", "compact"] as const) {
				const jpeg = await e.sheet(step.box, paramsFor(step, seen), () => undefined, { view: seen, compare: step.compare, theme }).catch((error: Error) => { log.push(`no ${seen} picture of ${step.box}: ${error.message}`); return undefined; });
				if (!jpeg) continue;
				const bytes = Buffer.from(jpeg, "base64"), file = path.join(exam.folder, "results", one.id, "pictures", `${sha(bytes).slice(0, 12)}-${seen}.jpg`);
				fs.mkdirSync(path.dirname(file), { recursive: true });
				fs.writeFileSync(file, bytes);
				out.pictures[seen] = file;
			}
			return out;
		}));
		return { board, steps };
	}
	async function go(): Promise<PlanDone | Finished> {
		if (one.profile !== undefined) {
			const pack = await host.call("context.save", { pack: readProfile(fs.readFileSync(path.join(exam.folder, "profiles", one.profile.includes(".") ? one.profile : `${one.profile}.md`), "utf8"), path.parse(one.profile).name) });
			await host.call("context.toggle", { id: pack.id, on: true });
			await host.until(async () => { const [now] = (await host.call("context.list")).packs; if (now?.digestState === "failed") throw new Error(`the profile could not be read: ${now.problem?.message}`); return now?.digestState === "ready"; }, 300_000);
		}
		let before: Board | undefined;
		if (prior) {
			stage = "prior";
			await look();
			await host.call("board.ask", { scope, text: prior.asked, source: "typed", view });
			before = await ended();
			if (before.phase === "failed") throw new Error(`The board before "${one.id}" could not be drawn: ${before.problem?.message} ${before.problem?.detail ?? ""}`);
			if (before.steps.map((step) => step.box).join() !== prior.steps.map((step) => step.box).join()) throw new Error(`The board before "${one.id}" came out with other boxes: ${before.steps.map((step) => step.box).join()}`);
			stage = "case"; log.length = 0;
		}
		let tutor: Promise<string> | undefined;
		if (one.source === "tutor") {
			const tool = host.tools("teacher", scope).find(({ name }) => name === TOOL.show)!;
			tutor = tool.execute("call_1", { request: sent.text, ...(sent.about ? { about: sent.about } : {}) }, undefined, (now) => { place = (now.details as { scope: string }).scope; }).then((reply) => reply.content.map((part) => ("text" in part ? part.text : "")).join(""));
		} else { await look(); await host.call("board.ask", { scope, text: sent.text, source: sent.source, view, ...(sent.about !== undefined ? { about: sent.about } : {}) }); }
		const calm = await ended();
		const words = calm;
		first ??= calm;
		// What was not drawn well enough is ordered right after the board was written down. A machine with much to do may need a while for it, and on this board an offer is always taken up.
		for (const from = Date.now(); ; await pause(30)) { const now = (await look())?.author, waited = Date.now() - from; if (now ? now.state !== "cancelled" || waited > 20_000 : waited > 3000) break; }
		const missing = (await look())?.author?.missing, ordered = ["waiting", "writing"].includes((await look())?.author?.state ?? "");
		if (until === "plan") { return { kind: "planned", ...(ordered && missing ? { missing } : {}) }; }
		const { author: _author, ...still } = words, settledShot = await shot(still as Board);
		settle();
		let now = (await look())!, job: AuthorJob | undefined, ifTaken: Shot | undefined, source: string | undefined;
		if (ordered && !refused) {
			now = await host.until(async () => { const b = await look(); return ["ready", "failed", "cancelled"].includes(b?.author?.state ?? "") && b!; }, 3_600_000);
			job = now.author!;
			// It takes the place by itself, or it never does.
			if (job.state === "ready" && !job.shown && job.seen && job.doubt === undefined && job.differs === undefined) now = await host.until(async () => { const b = await look(); return b?.author?.shown && b.phase === "ready" && b; }, 60_000).catch(async () => (await look())!);
			if (job.box?.origin === "user") source = read(path.join(host.dataDirectory, "board", "boxes", `${job.box.id}.py`));
		}
		if (until === "box") return { kind: "planned", ...(missing ? { missing } : {}) };
		const final = await shot(now);
		if (job?.state === "ready" && !now.author?.shown) { await host.call("board.author", { boardId: now.id, action: "accept" }); await pause(50); ifTaken = await shot(await ended()); }
		return {
			kind: "finished", sent: { ...sent, view, theme, page: one.lang, ...(one.profile ? { profile: one.profile } : {}) }, rounds, log, ...(tutor ? { tutorHears: await Promise.race([tutor, pause(20_000).then(() => "")]) } : {}),
			...(before ? { prior: await shot(before) } : {}), first: await shot(first), settled: settledShot, final, ...(ifTaken ? { ifTaken } : {}), ...(job ? { job } : ordered && missing ? { job: { missing, state: "cancelled", attempt: 0 } } : {}), ...(refused && ordered ? { refused } : {}), ...(source ? { source } : {}),
		};
	}
}
