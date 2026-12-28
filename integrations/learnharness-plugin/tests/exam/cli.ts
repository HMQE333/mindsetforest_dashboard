import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { commandIn } from "../../src/shared/commands.ts";
import { readyPlan } from "../../src/backend/board/ready-plans.ts";
import { resultOf, sheetOf } from "./result.ts";
import { EXAM_LIMIT, priorOf, readLesson, run, type Exam } from "./run.ts";
import { SENT, type Case, type Sent } from "./types.ts";

/** node cli.ts start <folder> <python> | next <folder> <id>[.author] | consume <folder> <id>... | check <folder>. See README.md. */
process.on("uncaughtException", (error) => { console.error(error.message); process.exit(1); });
const [verb, folderSaid, ...rest] = process.argv.slice(2);
if (!verb || !folderSaid) { console.error("node cli.ts start|next|consume|check <folder> ..."); process.exit(2); }
const folder = path.resolve(folderSaid), root = path.join(import.meta.dirname, "..", ".."), die = (text: string): never => { console.error(text); process.exit(1); };

async function casesOf(): Promise<Case[]> {
	const file = path.join(folder, "cases.ts");
	if (!fs.existsSync(file)) return die(`There is no ${file}.`);
	const { cases } = await import(pathToFileURL(file).href) as { cases: Case[] };
	return cases;
}
/** From here on nobody knows what a right answer holds. */
const sentOf = (one: Case): Sent => Object.fromEntries(SENT.filter((key) => one[key] !== undefined).map((key) => [key, one[key]])) as unknown as Sent;
function problemsOf(one: Case): string[] {
	const out: string[] = [], file = (kind: string, name: string) => { if (!fs.existsSync(path.join(folder, kind, name))) out.push(`${kind}/${name} is missing`); };
	if (!/^[a-z0-9][a-z0-9-]*$/i.test(one.id) || one.id === "profiles") out.push("the id may hold letters, digits and hyphens");
	if (one.lang !== "pl" && one.lang !== "en") out.push('lang is "pl" or "en"');
	if (!["voice", "typed", "passage", "tutor", "now"].includes(one.source)) out.push("no such source");
	if (one.lesson !== undefined) file("lessons", one.lesson);
	if (one.profile !== undefined) file("profiles", one.profile.includes(".") ? one.profile : `${one.profile}.md`);
	if (one.source === "passage" && !one.passage?.trim()) out.push('"passage" needs the marked passage');
	if (one.source === "now" && one.lesson === undefined) out.push('"now" needs a lesson');
	const spoken = one.source === "voice" || one.source === "typed";
	if ((spoken || one.source === "tutor") && !one.ask?.trim()) out.push("nothing is asked");
	if (one.ask?.length > (one.source === "tutor" ? 1000 : 2000)) out.push("the app takes no request that long");
	if (spoken) {
		const command = commandIn(one.ask);
		if (command && command !== "another") out.push(`the page takes these words for its button "${command}" and asks no model`);
		if (readyPlan(one.ask)) out.push("the app has a ready picture for these words and asks no model");
		if (one.passage) out.push("what is said to the board comes without a passage; it would not be sent");
	}
	if (out.length) return out;
	try {
		priorOf(one, folder);
		if (one.source === "now" && !readLesson(fs.readFileSync(path.join(folder, "lessons", one.lesson!), "utf8"), "lesson").lesson.now) out.push("the tutor says nothing in this lesson");
	} catch (error) { out.push((error as Error).message); }
	return out;
}
/** A place among the boxes of the exam, for good. Two that come at the same moment cannot both have the last one. */
async function place(id: string): Promise<boolean> {
	const boxes = path.join(folder, "boxes"), lock = path.join(boxes, ".lock");
	fs.mkdirSync(boxes, { recursive: true });
	for (const end = Date.now() + 10_000; ; await new Promise((ok) => setTimeout(ok, 50))) {
		try { fs.mkdirSync(lock); break; } catch (error) { if (Date.now() > end) throw new Error(`${lock} stands there since a run was cut off; remove it`, { cause: error }); }
	}
	try {
		if (fs.existsSync(path.join(boxes, `${id}.box`))) return true;
		if (fs.existsSync(path.join(boxes, `${id}.refused`))) return false;
		const free = fs.readdirSync(boxes).filter((name) => name.endsWith(".box")).length < EXAM_LIMIT;
		fs.writeFileSync(path.join(boxes, `${id}.${free ? "box" : "refused"}`), "");
		return free;
	} finally { fs.rmdirSync(lock); }
}
const tell = (outcome: { kind: string; prompt?: string; answer?: string }): never => outcome.kind === "changed"
	? die(`CHANGED: this prompt is not the one that was answered. Delete this answer and all later ones of its folder, then go on.\n${outcome.answer}`)
	: (console.log(`${outcome.prompt}\n${outcome.answer}`), process.exit(0));

if (verb === "start") {
	const [python] = rest;
	if (!python || !fs.existsSync(python)) die("start <folder> <python with the engine's requirements>");
	for (const name of ["lessons", "profiles", "priors"]) fs.mkdirSync(path.join(folder, name), { recursive: true });
	fs.writeFileSync(path.join(folder, "exam.json"), `${JSON.stringify({ python: path.resolve(python!) }, null, "\t")}\n`);
	if (!fs.existsSync(path.join(folder, "cases.ts"))) fs.writeFileSync(path.join(folder, "cases.ts"), `import type { Case } from ${JSON.stringify(path.join(root, "tests", "exam", "types.ts"))};\n\nexport const cases: Case[] = [];\n`);
	for (const name of ["next", "consume"]) fs.writeFileSync(path.join(folder, `${name}.sh`), `#!/bin/sh\nexec sh ${JSON.stringify(path.join(import.meta.dirname, `${name}.sh`))} ${JSON.stringify(folder)} "$@"\n`, { mode: 0o755 });
	console.log(`ready: ${folder}`);
	process.exit(0);
}
const exam: Exam = { folder, python: (JSON.parse(fs.readFileSync(path.join(folder, "exam.json"), "utf8")) as { python: string }).python }, cases = await casesOf();
if (verb === "check") {
	const ids = cases.map(({ id }) => id), all = [...ids.filter((id, i) => ids.indexOf(id) !== i).map((id) => `${id}: there are two of them`), ...cases.flatMap((one) => problemsOf(one).map((problem) => `${one.id}: ${problem}`))];
	console.log(all.length ? all.join("\n") : `${cases.length} cases, all in order`);
	process.exit(all.length ? 1 : 0);
}
function find(id: string): Case {
	const one = cases.find((item) => item.id === id) ?? die(`There is no case ${id}.`), problems = problemsOf(one);
	return problems.length ? die(problems.map((problem) => `${id}: ${problem}`).join("\n")) : one;
}
if (verb === "next") {
	const [name = ""] = rest, box = name.endsWith(".author"), one = sentOf(find(box ? name.slice(0, -7) : name));
	const planned = await run(exam, one, "plan");
	if (planned.kind === "waiting" || planned.kind === "changed") { if (box) console.error(`The board of ${one.id} comes first.`); tell(planned); }
	const missing = planned.kind === "planned" ? planned.missing : undefined;
	if (!box || !missing) { console.log(`DONE${missing ? `\na new box is ordered: next.sh ${one.id}.author` : "\nno new box is ordered"}`); process.exit(0); }
	if (!(await place(one.id))) { console.log(`DONE\nrefused: ${EXAM_LIMIT} cases have a box already`); process.exit(0); }
	const made = await run(exam, one, "box");
	if (made.kind === "waiting" || made.kind === "changed") tell(made);
	console.log("DONE");
	process.exit(0);
}
if (verb === "consume") {
	let failed = false;
	for (const id of rest) {
		const one = sentOf(find(id)), refused = fs.existsSync(path.join(folder, "boxes", `${id}.refused`)), out = path.join(folder, "results", id), known = refused || fs.existsSync(path.join(folder, "boxes", `${id}.box`));
		const planned = known ? undefined : await run(exam, one, "plan");
		if (planned?.kind === "planned" && planned.missing) { console.error(`${id}: a new box is ordered and nobody has begun it: next.sh ${id}.author`); failed = true; continue; }
		const done = planned && planned.kind !== "planned" ? planned : await run(exam, one, "all", refused);
		if (done.kind !== "finished") { console.error(`${id}: not at its end yet: ${done.kind === "waiting" ? `the answer is missing: ${done.answer}` : done.kind === "changed" ? `the prompt changed: ${done.prompt}` : done.kind}`); failed = true; continue; }
		fs.mkdirSync(out, { recursive: true });
		if (done.source) fs.writeFileSync(path.join(out, "new-box.py"), done.source);
		fs.writeFileSync(path.join(out, "result.json"), `${JSON.stringify(resultOf(one, done, folder), null, "\t")}\n`);
		const layout = path.join(out, "sheet.json");
		fs.writeFileSync(layout, JSON.stringify(sheetOf(one, done)));
		const drawn = spawnSync(exam.python!, ["-B", path.join(import.meta.dirname, "sheet.py"), layout, path.join(out, "sheet.png")], { encoding: "utf8", timeout: 120_000 });
		fs.rmSync(layout);
		if (drawn.status) { console.error(`${id}: ${drawn.stderr}`); failed = true; continue; }
		console.log(`${path.join(out, "result.json")}\n${path.join(out, "sheet.png")}`);
	}
	process.exit(failed ? 1 : 0);
}
die(`no such verb: ${verb}`);
