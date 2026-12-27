/** The examples of the empty board work without a model (ux10). With BOARD_PYTHON also against the real boxes. */
import assert from "node:assert/strict";
import test from "node:test";
import { readyPlan, READY } from "../src/backend/board/ready-plans.ts";
import { misleading } from "../src/backend/board/check.ts";
import { Engine } from "../src/backend/board/engine.ts";
import { readParam } from "../src/backend/board/params.ts";
import { workerEnv } from "../src/backend/board/worker-process.ts";
import { allWords } from "../src/frontend/i18n.ts";
import { MAX_CONTROL_LABEL } from "../src/shared/types.ts";
import { boardHost, plan } from "./board-kit.ts";

const examples = Object.entries(allWords).filter(([key]) => /^example\d$/.test(key)).map(([, text]) => text);

test("every example that the page offers has a picture ready, in both languages, also when it is typed", async () => {
	assert.ok(examples.length >= 3);
	for (const text of examples) for (const said of [text.en, text.pl, `${text.pl}?`.toLowerCase()]) assert.ok(readyPlan(said), said);
	assert.equal(readyPlan("Jak termostat psuje temperaturę"), undefined);
	const host = await boardHost({ ask: () => plan({ title: "By the model" }) });
	await host.call("board.ask", { scope: "home", text: examples[0]!.pl, source: "example" });
	const board = await host.settled("home");
	assert.deepEqual([board.phase, board.title, host.requests.length], ["ready", "Termostat cofa każdą zmianę", 0]);
	await host.call("board.judge", { boardId: board.id, verdict: "rejected" });
	await host.call("board.ask", { scope: "home", text: examples[0]!.pl, source: "example" });
	assert.equal((await host.settled("home")).title, "By the model", "not again when it was not wanted");
	await host.close();
});

const python = process.env.BOARD_PYTHON;
test("the ready pictures are true of the real boxes and no word is cut", { skip: python ? false : "BOARD_PYTHON is not set" }, async () => {
	const root = new URL("..", import.meta.url).pathname, engine = new Engine(() => ({ command: python!, args: [`${root}engine/worker.py`, "--user-boxes", "/nonexistent"], cwd: root, env: workerEnv() }));
	try {
		const shelf = await engine.catalog();
		for (const { box, in: both } of READY) for (const { asks, controls } of Object.values(both)) {
			const m = shelf.find((item) => item.id === box)!, step = readyPlan(asks)!.plan.steps[0]!;
			for (const [name, value] of Object.entries(step.params)) assert.deepEqual(readParam(m.params[name]!, value), { value }, `${box}.${name}`);
			for (const c of controls) assert.ok(c.label.length <= MAX_CONTROL_LABEL && ["number", "int"].includes(m.params[c.param]!.type), c.label);
			const rows = await engine.facts(box, [step.params], undefined, { words: true, course: true });
			assert.deepEqual([misleading([step], rows).flat(), rows[0]!.cuts ?? []], [[], []], asks);
			if (process.env.BOARD_SHOW) console.log(asks, JSON.stringify(rows[0]));
		}
	} finally { await engine.stop(); }
});
