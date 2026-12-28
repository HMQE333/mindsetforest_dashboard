import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { readLesson, readProfile, request, run } from "./exam/run.ts";

/** The harness of the exam still fits the app: a case goes from its first prompt to a settled board, with the fake engine. */
test("an exam case is asked as the app asks, and goes on as far as there are answers", { timeout: 120_000 }, async () => {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), "exam-")), one = { id: "one", lang: "en" as const, source: "voice" as const, ask: "how does a swing come to rest" };
	try {
		const step = async () => { const now = await run({ folder }, one, "plan"); assert.equal(now.kind, "waiting", JSON.stringify(now)); return now as { prompt: string; answer: string }; };
		const first = await step(), prompt = fs.readFileSync(first.prompt, "utf8");
		assert.match(prompt, /THE LEARNER SAYS:\n"""how does a swing come to rest"""/);
		assert.equal((await step()).prompt, first.prompt, "without an answer it stays where it is");
		fs.writeFileSync(first.answer, JSON.stringify({ mode: "new", fit: "exact", concept: "swing", title: "A swing", say: "It loses a little at every turn.", steps: [{ box: "no_such_box", params: {}, caption: "It comes to rest" }] }));
		const second = await step();
		assert.match(fs.readFileSync(second.prompt, "utf8"), /YOUR ANSWER WAS:[\s\S]*IT CANNOT BE USED AS IT IS:[\s\S]*no_such_box/);
		fs.writeFileSync(first.answer, `${fs.readFileSync(first.answer, "utf8")} `);
		assert.equal((await run({ folder }, { ...one, ask: "how does a swing stop" }, "plan")).kind, "changed");
	} finally { fs.rmSync(folder, { recursive: true, force: true }); }
});

test("each source of an exam case sends what the page sends for it", () => {
	const { lesson, messages } = readLesson("## TUTOR\nFirst.\n## LEARNER\nWhy?\n## TUTOR\nHeat spreads.\n", "l"), base = { id: "x", lang: "en" as const, ask: "show it" };
	assert.equal(messages.length, 3);
	assert.deepEqual(request({ ...base, source: "now" }, lesson), { text: "Show what we are talking about now", source: "selection", about: "Heat spreads." });
	assert.deepEqual(request({ ...base, source: "passage", passage: "Heat\n spreads." }, undefined), { text: "Heat spreads.", source: "selection", about: "Heat\n spreads." });
	assert.equal(request({ ...base, source: "voice" }, undefined).source, "dictated");
	const pack = readProfile("GOAL: bake\nKNOWS: bread\nyeast", "p");
	assert.deepEqual([pack.goal, pack.becoming, pack.knows, pack.sources.length, readProfile("I bake.", "p").sources.length], ["bake", "", "bread\nyeast", 0, 1]);
});
