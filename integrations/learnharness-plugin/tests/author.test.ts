import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { otherNumbers, tableText, verdictIn, writeBox } from "../src/backend/board/author.ts";
import { authorSystem } from "../src/backend/board/author-brief.ts";
import type { Engine } from "../src/backend/board/engine.ts";
import type { Services } from "../src/backend/services/index.ts";
import type { AuthorJob, FactRow, Manifest } from "../src/shared/types.ts";

const both = (en: string) => ({ en, pl: en });
const manifest: Manifest = { id: "survivors", title: both("Survivors"), says: both("Who survives multiplies."), good_for: [], shape: [], params: { taken: { type: "int", min: 0, max: 16, step: 1, default: 16, label: both("taken") }, name: { type: "text", max: 24, default: "germs", label: both("name") } }, example: { taken: 16, name: "bakterie" }, origin: "user", facts: { left: { label: both("left") }, tough: { label: both("tough") } } };
/** The box of the critics' round 1: the completed course ends with a full field of tough ones. */
const row = (taken: number, left: number, tough: number, warnings: string[] = []): FactRow => ({ params: { taken, name: "bacteria" }, facts: { left, tough }, warnings });
const wrongTable = [row(16, 160, 159), row(0, 160, 3), row(4, 160, 72)], rightTable = [row(16, 0, 0), row(0, 160, 3), row(4, 90, 72)];
const source = (rule: string) => `\`\`\`python\nclass Survivors(Box):\n    rule = "${rule}"\n\`\`\``;

async function write(answers: string[], more: { nearest?: Manifest; texts?: string[]; rows?: (params: Record<string, unknown>[]) => FactRow[] } = {}) {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-author-")), prompts: string[] = [], states: string[] = [], checked: string[] = [], opens: Partial<AuthorJob> = {};
	fs.writeFileSync(path.join(folder, "AUTHORING.md"), "the kit");
	const s = { engineDirectory: folder, log: { info() {}, warn() {} }, say: (t: { en: string }, v: Record<string, string>) => t.en.replace(/\{(\w+)\}/g, (_, k) => v[k]!), models: { resolve: async () => ({ spec: { id: "strong" } }), ask: async ({ prompt }: { prompt: string }) => { prompts.push(prompt); return answers.shift() ?? "OK"; } } };
	const boxes = path.join(folder, "boxes");
	const engine = { catalog: async () => [...(more.nearest ? [more.nearest] : []), ...(fs.existsSync(boxes) && fs.readdirSync(boxes).length ? [manifest] : [])], facts: async (_box: string, params: Record<string, unknown>[]) => more.rows?.(params) ?? params.map((p) => ({ params: p, facts: { left: Number(p.taken) }, warnings: [] })), reload: async () => {}, check: async (code: string) => { checked.push(code); return { manifest, jpeg: "", table: code.includes("right") ? rightTable : wrongTable, ...(more.texts ? { texts: more.texts } : {}) }; } };
	const work = writeBox(s as unknown as Services, engine as unknown as Engine, boxes, { missing: "If the course is completed, the field is empty.", asked: "czemu nie wolno przerwać antybiotyku", concept: "selection", nearest: more.nearest?.id ?? "", lang: "pl" }, new AbortController().signal, (change) => { if (change.state) states.push(change.state); const { state: _s, attempt: _a, error: _e, ...rest } = change; Object.assign(opens, rest); });
	const result = await work.then((box) => ({ box, error: undefined }), (error: Error) => ({ box: undefined, error }));
	const saved = fs.existsSync(boxes) ? fs.readdirSync(boxes).map((f) => fs.readFileSync(path.join(boxes, f), "utf8")) : [];
	fs.rmSync(folder, { recursive: true, force: true });
	return { ...result, prompts, states, checked, saved, opens };
}

test("a new box whose numbers say the opposite of the request goes back, with the numbers", async () => {
	const r = await write([source("wrong"), `The course ends with 160 left. The cause is the regrowth.\n${source("right")}`, "OK"]);
	assert.equal(r.box?.id, "survivors");
	assert.match(r.saved[0]!, /right/);
	assert.match(r.prompts[1]!, /the field is empty/);
	assert.match(r.prompts[1]!, /THE EXAMPLE: left = 160, tough = 159\ntaken = 0: left = 160, tough = 3\ntaken = 4: left = 160, tough = 72/);
	assert.match(r.prompts[2]!, /THE EXAMPLE: left = 0, tough = 0/); // the correction is read against its own numbers too
	assert.equal(r.prompts.length, 3); // and the corrected source needed no further call
	assert.equal(r.checked.length, 2);
});
test("a box that keeps contradicting the request is not saved; a verdict without code becomes a repair", async () => {
	const r = await write([source("wrong"), "No: a completed course must leave nothing.", source("wrong"), "No.", source("wrong"), "No.", source("wrong"), "No."]);
	assert.match(r.error!.message, /contradict the request/);
	assert.deepEqual(r.saved, []);
	assert.equal(r.checked.length, 4);
	assert.match(r.prompts[2]!, /YOUR LAST VERSION[\s\S]*IT DID NOT PASS:\nThe numbers of the box contradict the request: No: a completed course must leave nothing/);
});
test("reading the verdict", () => {
	assert.equal(verdictIn("OK"), undefined);
	assert.equal(verdictIn("**OK.** Everything holds."), undefined);
	assert.match(verdictIn(source("x"))!.source!, /^class/);
	assert.equal(verdictIn("The peak is too low.")!.wrong, "The peak is too low.");
	assert.match(tableText([row(1, 2, 3, ["flat"])], manifest), /Numbers of the example: taken = 1\nTHE EXAMPLE: left = 2, tough = 3 {2}WARNING flat/);
});
test("the author is told that the film starts before the event", () => {
	const brief = authorSystem("the kit");
	assert.match(brief, /starts in the state BEFORE the event/);
	assert.match(brief, /true at both ends of every slider/);
});

test("a new box opens with the setting that answers the question, and its second case beside it", async () => {
	const open = (o: object) => `OK\n${JSON.stringify(o)}`, good = { params: { taken: 12 }, compare: { params: { taken: 4 }, name: "cały", other: "przerwany" }, caption: "Kto zostaje" };
	const r = await write([source("right"), open(good)]);
	assert.deepEqual(r.opens, { params: { taken: 12, name: "bakterie" }, compare: { params: { taken: 4 }, name: "cały", other: "przerwany", first: "name" }, caption: "Kto zostaje" });
	// The question stands first, and the example has to answer it.
	assert.match(r.prompts[1]!, /^THEY ASKED:\n"""czemu nie wolno przerwać antybiotyku"""/);
	assert.match(r.prompts[1]!, /Does the picture of THE EXAMPLE answer it/);
	// A setting that misleads, compares nothing or cannot be read is not used: the example is.
	const flat = (params: Record<string, unknown>[]) => params.map((p) => ({ params: p as never, facts: { left: 1 }, warnings: [] }));
	assert.deepEqual((await write([source("right"), open(good)], { rows: flat })).opens, {});
	assert.deepEqual((await write([source("right"), "OK"])).opens, {});
});
test("when a box of the shelf does it after all, it is used and no code is written", async () => {
	const ladder: Manifest = { ...manifest, id: "scale_ladder", origin: "builtin", params: { names: { type: "list", item: "text", minItems: 2, maxItems: 8, default: ["atom"], label: both("names") } }, example: { names: ["atom"] } };
	const r = await write([JSON.stringify({ reuse: { params: { names: ["Księżyc", "Słońce"] }, caption: "Jak daleko" } })], { nearest: ladder });
	assert.deepEqual([r.box?.id, r.opens, r.checked.length, r.saved], ["scale_ladder", { params: { names: ["Księżyc", "Słońce"] }, caption: "Jak daleko" }, 0, []]);
	assert.match(r.prompts[0]!, /scale_ladder - Who survives multiplies.*\n\| names\[2\.\.8\]/);
	const bare = await write([JSON.stringify({ reuse: { params: {} } }), source("right"), "OK"], { nearest: ladder });
	assert.match(bare.prompts[1]!, /IT DID NOT PASS:\nThe box scale_ladder cannot be reused like this\. .*words of its own example/);
	assert.ok(!bare.prompts[1]!.includes("YOUR LAST VERSION"));
	assert.equal(bare.box?.id, "survivors");
});
test("the table tells every case that was reached", () => {
	const orbit: Manifest = { ...manifest, facts: { ends: { label: both("ends") }, closed: { label: both("closed") }, far: { label: both("far") } } };
	const at = (taken: number, ends: string, closed: boolean): FactRow => ({ params: { taken }, facts: { ends, closed, far: taken }, warnings: [] });
	assert.match(tableText([at(1, "falls", false), at(5, "orbits", true), at(9, "escapes", false)], orbit), /All that happened in these rows: ends: "falls", "orbits", "escapes"; closed: false, true$/);
});

test("a clock in the last picture that says another time than the fact is shown to the author", async () => {
	const timed: Manifest = { ...manifest, facts: { stopped: { label: { en: "leak stopped after", pl: "wyciek ustał po" }, unit: "min" }, pressure: { label: { en: "pressure at the end", pl: "ciśnienie na końcu" }, unit: "bar" } } };
	const row: FactRow = { params: {}, facts: { stopped: 2.5, pressure: 6 }, warnings: [] };
	assert.deepEqual(otherNumbers(["wyciek ustał: 4,6 min", "ciśnienie: 6 bar", "zawór 3", "10 min"], row, timed), ['"wyciek ustał: 4,6 min" in the last picture, but stopped (leak stopped after) = 2.5 min']);
	assert.deepEqual(otherNumbers(["wyciek ustał: 2,5 min", "leak stopped"], row, timed), []);
	const r = await write([source("right"), "OK"], { texts: ["left: 7", "tough: 0"] });
	assert.match(r.prompts[1]!, /EVERY TEXT IN ITS LAST PICTURE:\n"left: 7", "tough: 0"/);
	assert.match(r.prompts[1]!, /THE PROGRAM FOUND a text and a fact that do not agree\. .*\n- "left: 7" in the last picture, but left \(left\) = 0/);
	assert.ok(!(await write([source("right"), "OK"])).prompts[1]!.includes("THE PROGRAM FOUND")); // an engine that tells no texts
	assert.match(authorSystem("the kit"), /Once an event has happened, its time and its count stay/);
});
test("a caption with another number than the picture is left out", async () => {
	const open = (caption: string) => `OK {"params": {"taken": 12}, "caption": "${caption}"}`;
	assert.equal((await write([source("right"), open("Zostaje 11 bakterii")])).opens.caption, undefined);
	assert.equal((await write([source("right"), open("Zostaje 12 bakterii")])).opens.caption, "Zostaje 12 bakterii");
});
