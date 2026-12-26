import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { tableText, verdictIn, writeBox } from "../src/backend/board/author.ts";
import { authorSystem } from "../src/backend/board/author-brief.ts";
import type { Engine } from "../src/backend/board/engine.ts";
import type { Services } from "../src/backend/services/index.ts";
import type { FactRow, Manifest } from "../src/shared/types.ts";

const both = (en: string) => ({ en, pl: en });
const manifest: Manifest = { id: "survivors", title: both("Survivors"), says: both("Who survives multiplies."), good_for: [], shape: [], params: {}, example: { taken: 16, name: "bacteria" }, origin: "user", facts: { left: { label: both("left") }, tough: { label: both("tough") } } };
/** The box of the critics' round 1: the completed course ends with a full field of tough ones. */
const row = (taken: number, left: number, tough: number, warnings: string[] = []): FactRow => ({ params: { taken, name: "bacteria" }, facts: { left, tough }, warnings });
const wrongTable = [row(16, 160, 159), row(0, 160, 3), row(4, 160, 72)], rightTable = [row(16, 0, 0), row(0, 160, 3), row(4, 90, 72)];
const source = (rule: string) => `\`\`\`python\nclass Survivors(Box):\n    rule = "${rule}"\n\`\`\``;

async function write(answers: string[]) {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-author-")), prompts: string[] = [], states: string[] = [], checked: string[] = [];
	fs.writeFileSync(path.join(folder, "AUTHORING.md"), "the kit");
	const s = { engineDirectory: folder, log: { info() {}, warn() {} }, say: (t: { en: string }, v: Record<string, string>) => t.en.replace(/\{(\w+)\}/g, (_, k) => v[k]!), models: { resolve: async () => ({ spec: { id: "strong" } }), ask: async ({ prompt }: { prompt: string }) => { prompts.push(prompt); return answers.shift() ?? "OK"; } } };
	const boxes = path.join(folder, "boxes");
	const engine = { catalog: async () => (fs.existsSync(boxes) && fs.readdirSync(boxes).length ? [manifest] : []), reload: async () => {}, check: async (code: string) => { checked.push(code); return { manifest, jpeg: "", table: code.includes("right") ? rightTable : wrongTable }; } };
	const work = writeBox(s as unknown as Services, engine as unknown as Engine, boxes, { missing: "If the course is completed, the field is empty.", asked: "czemu nie wolno przerwać antybiotyku", concept: "selection", nearest: "", lang: "pl" }, new AbortController().signal, (change) => { if (change.state) states.push(change.state); });
	const result = await work.then((box) => ({ box, error: undefined }), (error: Error) => ({ box: undefined, error }));
	const saved = fs.existsSync(boxes) ? fs.readdirSync(boxes).map((f) => fs.readFileSync(path.join(boxes, f), "utf8")) : [];
	fs.rmSync(folder, { recursive: true, force: true });
	return { ...result, prompts, states, checked, saved };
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
