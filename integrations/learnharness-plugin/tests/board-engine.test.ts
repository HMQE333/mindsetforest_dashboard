/** The board with the real Python engine. Needs an interpreter with manimgl:
 *   BOARD_PYTHON=/path/to/python node --test tests/board-engine.test.ts
 * Without one these tests are skipped, and say so. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after, before } from "node:test";
import type { FactRow, Manifest, Params } from "../src/shared/types.ts";
import { EXAMPLES as BOXES } from "../src/backend/board/author-brief.ts";
import { Engine } from "../src/backend/board/engine.ts";
import { found, misleading } from "../src/backend/board/check.ts";
import { boxLine, catalogText, checkPlan, holdsContrast, systemPrompt } from "../src/backend/board/planner.ts";
import { EXAMPLES as PLANS } from "../src/backend/board/planner-examples.ts";
import { carriesWords, complete } from "../src/backend/board/params.ts";
import { EXAMPLES_PL, exampleOf, generalWord } from "../src/backend/board/examples-pl.ts";
import { knownOptions, optionName } from "../src/frontend/i18n.ts";
import { workerEnv } from "../src/backend/board/worker-process.ts";
import { languageOf, subject } from "../src/backend/board/words.ts";
import { reachFor } from "../src/backend/board/plan-checks.ts";
import { boardHost, plan, WELL } from "./board-kit.ts";

const python = process.env.BOARD_PYTHON ?? "";
const skip = fs.existsSync(python) ? false : "BOARD_PYTHON is not set";
const work = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-engine-"));
const engine = new Engine(() => ({ command: python, args: [path.join(import.meta.dirname, "../engine/worker.py"), "--user-boxes", path.join(work, "boxes")], cwd: work, env: workerEnv() }));
/** Words that say nothing of what a box is about. */
const SMALL = new Set(["one", "two", "each", "they", "ever", "into", "thing", "through", "without", "after", "before", "only", "then", "every", "than", "who"].flatMap((word) => subject(word)));
let boxes: Manifest[] = [];
before(async () => { if (!skip) boxes = await engine.catalog(); });
after(async () => { await engine.stop(); fs.rmSync(work, { recursive: true, force: true }); });

test("the planner's worked examples are valid answers and can be drawn", { skip }, async () => {
	for (const { says, answer, board, onBoard } of PLANS) {
		const now = onBoard && { title: board!, concept: "x", steps: onBoard.map((step, i) => ({ id: `s${i}`, ...step, params: complete(boxes.find((m) => m.id === step.box)!, step.params), caption: "", manifest: boxes.find((m) => m.id === step.box)!, still: 1, films: { wide: { state: "none" as const }, compact: { state: "none" as const } } })) };
		const { problems, remarks, doubts, plan: read, mode } = checkPlan(answer, boxes, now, { text: says, lang: languageOf(says) });
		assert.deepEqual([...problems, ...remarks, ...doubts], [], says);
		assert.equal(mode, answer.mode);
		const rows: FactRow[] = [];
		for (const { box, params, compare } of read!.steps) rows.push(...(await engine.facts(box, compare ? [params, { ...params, ...compare.params }] : [params])));
		assert.deepEqual(misleading(read!.steps, rows).flat(), [], says);
		// What we teach passes the reading that every answer goes through.
		assert.deepEqual(found({ text: says, about: "", lang: languageOf(says), plan: read!, manifests: read!.steps.map((step) => boxes.find((m) => m.id === step.box)!), rows, line: boxLine, contrast: holdsContrast(says), remarks, doubts }), { found: [], look: [] }, says);
		for (const step of read!.steps) assert.ok((await engine.frame(step.box, step.params, 320)).jpeg.length > 1000);
	}
	const shelf = boxes.filter((m) => m.origin === "builtin"), prompt = systemPrompt(shelf), withPacks = systemPrompt(boxes);
	assert.match(prompt, /# Decisions, worked out/);
	// Three quarters of it is the shelf: what each box claims, where it changes and what can be set.
	assert.ok(prompt.length <= 38_500, `${prompt.length} characters for ${shelf.length} boxes`);
	// Extra packs may add a seventh to that, and only for whoever has them; none of their lines may be longer than our longest ones.
	assert.ok(withPacks.startsWith(prompt) && withPacks.length <= 44_000, `${withPacks.length} characters for ${boxes.length} boxes`);
	for (const m of boxes.filter((m) => m.origin === "pack")) assert.ok(boxLine(m).length <= 600, `${m.id}: ${boxLine(m).length} characters`);
	// All of it stands in front of what the learner says and is the same for every request, so that a provider can keep it; a box of their own comes last.
	assert.equal(systemPrompt([...boxes]), withPacks);
	assert.ok(systemPrompt([...boxes, { ...boxes[0]!, id: "a_box_of_mine", origin: "user" }]).startsWith(withPacks));
	const own = prompt.length - catalogText(shelf).length;
	assert.ok(own <= 10_250, `${own} characters besides the shelf`);
	assert.ok(boxes.length >= 20);
	const readme = fs.readFileSync(new URL("../README.md", import.meta.url), "utf8"), builtin = boxes.filter((m) => m.origin === "builtin").length;
	assert.ok(readme.includes(`${builtin} ready animations`) && readme.includes(`z ${builtin} gotowych klocków`), `the README names another number of boxes than ${builtin}`);
});

test("the shelf stands in groups by what somebody wants to see, and its lines hold what names and numbers do not say", { skip }, () => {
	const lines = catalogText(boxes.filter((m) => m.origin === "builtin")).split("\n"), heads = lines.filter((line) => line.startsWith("## "));
	assert.ok(heads.length >= 8 && new Set(heads).size === heads.length && !heads.includes("## MORE"), "a box stands in no group: engine/shelf.py");
	assert.ok(lines[0] === heads[0] && heads.every((head) => lines[lines.indexOf(head) + 1]?.includes(" - ")));
	const of = (id: string) => boxLine(boxes.find((m) => m.id === id)!);
	// The word on the page is for the learner; here a unit is enough, and a choice speaks for itself.
	assert.ok(of("compound_growth").includes('=8 "%"') && !/kind [^;]*"/.test(of("wheel_and_catch")), of("compound_growth"));
	assert.ok(!lines.some((line) => line.includes("(0 = none)")), "said once, above the shelf");
	// What it ends in by itself, and which kind has no weight.
	assert.match(of("wheel_and_catch"), /FALLS.*reel: no weight.*STOPS/);
	assert.match(of("rising_parcel"), /STOPS where it is no longer warmer/);
	assert.ok(boxes.filter((m) => m.origin === "builtin").every((m) => boxLine(m).length <= 620));
});

test("no two boxes on the shelf claim the same thing, and one that could be taken for another says what it is not for", { skip }, () => {
	const builtin = boxes.filter((m) => m.origin !== "user"), wordsOf = (m: Manifest) => new Set(subject(`${m.title.en} ${m.says.en}`).filter((word) => /\p{L}{3}/u.test(word) && !SMALL.has(word)));
	const all = builtin.map(wordsOf), same: string[] = [];
	builtin.forEach((m, i) => builtin.slice(0, i).forEach((other, k) => {
		const shared = [...all[i]!].filter((word) => all[k]!.has(word));
		if (shared.length >= 3 && shared.length * 2 >= Math.min(all[i]!.size, all[k]!.size)) same.push(`${other.id} and ${m.id}: ${shared.join(", ")}`);
	}));
	assert.deepEqual(same, []);
	assert.equal(new Set(builtin.map((m) => m.says.en)).size, builtin.length);
	// Of these pairs a planner has taken, or could take, one for the other: at least one of the two lines tells them apart.
	for (const [one, other] of [["wave_sum", "shifted_rows"], ["disturbance_response", "taking_over"], ["ray_at_border", "bent_sight"], ["ray_at_border", "lens_focus"], ["tree", "cut_open"], ["template_copy", "meshing_rows"], ["exchange", "shifted_rows"], ["bottleneck", "shifted_rows"],
		["circle_to_wave", "wave_sum"], ["circle_to_wave", "circle_drawing"], ["signal_winding", "wave_sum"], ["ripples_meet", "wave_sum"], ["neural_votes", "layers"], ["gradient_descent", "neural_votes"], ["eigen_directions", "matrix_transform"], ["complex_turn", "matrix_transform"], ["series_fit", "tangent_slope"], ["halving_search", "sorting"], ["close_starts", "samples"]]) {
		const lines = [one, other].map((id) => builtin.find((m) => m.id === id)).filter((m) => m !== undefined);
		assert.ok(lines.length < 2 || lines.some((m) => /\bnot (?:for|when|to)\b/i.test(boxLine(m))), `${one} and ${other}: neither says what it is not for`);
	}
});

test("both boxes in the author's brief pass the engine's own check", { skip }, async () => {
	// And the one that the walk through the app writes (tests/e2e): when a new box has to say more, it does too.
	for (const source of [...Object.values(BOXES), fs.readFileSync(path.join(import.meta.dirname, "e2e", "split_and_copy.py"), "utf8")]) assert.equal((await engine.check(source)).manifest.origin, "user");
});

test("Polish words for the examples and choices of every built-in box, and they fit", { skip }, async () => {
	const builtin = boxes.filter((m) => m.origin !== "user"); // a pack brings its own words
	for (const id of Object.keys(EXAMPLES_PL)) assert.ok(builtin.some((m) => m.id === id), id);
	for (const m of builtin) {
		const mine = EXAMPLES_PL[m.id] ?? m.example_pl ?? {}, pl = exampleOf(m, "pl");
		for (const [name, value] of Object.entries(mine)) {
			const spec = m.params[name];
			assert.ok(spec && (spec.type === "text" || spec.type === "list"), `${m.id}.${name}`);
			if (Array.isArray(m.example[name])) assert.equal((value as string[]).length, (m.example[name] as string[]).length, `${m.id}.${name}`);
		}
		// Every wording of the example has a Polish one, unless it is a name, a number or a formula.
		for (const [name, value] of Object.entries(m.example)) if (m.params[name]!.type === "text" && /[a-z]{4}/.test(String(value)) && !/[*^(]/.test(String(value))) assert.ok(name in mine, `${m.id}.${name} is still English: ${value}`);
		// Nor does a word the box came with stay English beside them. "x" and formulas are not words.
		for (const [name, spec] of Object.entries(m.params)) if (spec.type === "text" && carriesWords(spec)) assert.ok(name in mine || pl[name] === generalWord(spec.default, "pl"), `${m.id}.${name} would show "${spec.default}"`);
		assert.deepEqual((await engine.frame(m.id, pl, 320)).params, complete(m, pl), m.id);
		for (const spec of Object.values(m.params)) if (spec.type === "choice") for (const option of spec.options) assert.ok(knownOptions.includes(option) || Object.hasOwn(m.option_names ?? {}, option), `${m.id}: ${option}`);
	}
});

test("a box of an extra pack stands behind ours in the prompt, with its own Polish words, and what was left out is told", { skip }, async () => {
	const pack = path.join(work, "packs", "tiny"), choice = '"kind": {"type": "choice", "options": ["near", "far"], "default": "near", "label": {"en": "Kind", "pl": "Rodzaj"}}, "word": {"type": "text", "max": 20, "default": "stone", "label": {"en": "Word", "pl": "S\u0142owo"}}';
	const source = (id: string) => `from box import *\n\nclass Tiny(Box):\n    manifest = {"id": "${id}", "title": {"en": "Tiny", "pl": "Ma\u0142y"}, "says": {"en": "A dot near or far.", "pl": "Kropka."}, "always": {"en": "one dot", "pl": "jedna kropka"}, "good_for": ["dot"], "shape": ["dot"], "params": {${choice}},\n                "facts": {"size": {"label": {"en": "size", "pl": "rozmiar"}}}, "main": ["kind"], "example": {"word": "pebble"}}\n\n    def facts(self, p):\n        return {"size": 1 if p.kind == "near" else 2}\n\n    def build(self, p):\n        return [dot((0, 0), 1 if p.kind == "near" else 0.5, BLUE), label(p.word, at=(0, 2), width=5)]\n`;
	fs.mkdirSync(path.join(pack, "boxes"), { recursive: true });
	for (const [file, text] of Object.entries({ LICENSE: "Public domain", "NOTICE.md": "Ours", "pack.json": JSON.stringify({ licence: "CC0-1.0", credit: { author: "Somebody", work: "tiny things", url: "https://example.org/tiny" }, examples_pl: { tiny_box: { word: "kamyk" } }, options: { near: { en: "near", pl: "blisko" }, far: { en: "far off", pl: "daleko" } } }), "boxes/tiny.py": source("tiny_box"), "boxes/taken.py": source("orbit") })) fs.writeFileSync(path.join(pack, file), text);
	const second = new Engine(() => ({ command: python, args: [path.join(import.meta.dirname, "../engine/worker.py"), "--packs", path.dirname(pack)], cwd: work, env: workerEnv() })), told: string[] = [];
	second.onLeftOut = (problems) => told.push(...Object.entries(problems).map((entry) => entry.join(": ")));
	try {
		const all = await second.catalog(), tiny = all.at(-1)!, shelf = all.slice(0, -1);
		assert.deepEqual([tiny.id, tiny.origin, tiny.pack, new Set(shelf.map((m) => m.origin))], ["tiny_box", "pack", "tiny", new Set(["builtin"])]);
		assert.equal(systemPrompt(all), `${systemPrompt(shelf)}\n## MORE, OF ALL KINDS\n${boxLine(tiny)}`);
		assert.deepEqual([exampleOf(tiny, "pl"), exampleOf(tiny, "en")], [{ word: "kamyk" }, { word: "pebble" }]);
		assert.equal(optionName("far", tiny.option_names), "far off");
		assert.deepEqual([tiny.credit, shelf.filter((m) => m.credit).length], [{ author: "Somebody", work: "tiny things", url: "https://example.org/tiny", licence: "CC0-1.0" }, 0]);
		assert.ok(told.length === 1 && /taken\.py: Tiny: there is already a box called orbit/.test(told[0]!), told.join("\n"));
		assert.equal((await second.frame("tiny_box", { kind: "far" }, 320)).params.kind, "far");
	} finally { await second.stop(); }
});

test("a sketch that the program switches on needs no word from the model", { skip }, () => {
	for (const m of boxes.filter((box) => box.params.sketch)) for (const lang of ["pl", "en"] as const) {
		const params = Object.fromEntries(Object.entries(exampleOf(m, lang)).filter(([name]) => name !== "sketch_name"));
		const read = checkPlan({ mode: "new", fit: "exact", title: "T", say: "S.", steps: [{ box: m.id, params, caption: lang === "pl" ? "Schemat: jedno większe" : "A sketch: one is larger" }] }, boxes, undefined, { text: "", lang });
		assert.deepEqual([read.problems, read.plan!.steps[0]!.params.sketch, read.plan!.steps[0]!.params.sketch_name], [[], true, lang === "pl" ? "szkic" : "sketch"], m.id);
	}
});
test("where a line, a swing or a doubling goes when a change makes the axis too short", { skip }, async () => {
	const reach = async (id: string, was: Params, now: Params) => {
		const box = boxes.find((m) => m.id === id)!, params = complete(box, { ...was, ...now }), [before, after] = await engine.facts(id, [complete(box, was), params]);
		const one = await reachFor(box, before!, after!, params, (all) => engine.facts(id, all));
		if (!one) return undefined;
		const [wide] = await engine.facts(id, [{ ...params, [one.param]: one.to }]);
		return { ...one, share: Number(Object.values(wide!.facts).find((value) => typeof value === "number" && Math.abs(value - one.place) < Math.max(0.5, one.place * 0.02))) / one.to };
	};
	const lines = { first: "70*x", second: "1200+40*x", x_min: 0, x_max: 60 };
	const crossing = await reach("compare_curves", lines, { second: "1200+60*x" });
	assert.ok(crossing && crossing.param === "x_max" && Math.abs(crossing.place - 120) < 1 && crossing.share > 0.6 && crossing.share < 0.7, JSON.stringify(crossing));
	assert.equal(await reach("compare_curves", lines, { second: "1200+30*x" }), undefined);
	assert.equal(await reach("compare_curves", lines, { second: "1200+70*x" }), undefined); // they never meet
	// A line that only rises has its highest point wherever the picture ends: that is no reason to go on.
	assert.equal(await reach("function_plot", { formula: "10-(x-2)^2", x_min: 0, x_max: 6 }, { formula: "x" }), undefined);
	const doubling = await reach("compound_growth", { rate: 10, periods: 20 }, { rate: 2 });
	assert.ok(!doubling || doubling.to > 35, JSON.stringify(doubling));
});
test("this side reads parameters the way the engine does", { skip }, async () => {
	const wild = { title: 5, steps: ["a", "", " b ", 7, "c", "d", "e", "f"], gain: "1,5", delay: 99, x_label: "a rather long name for a horizontal axis that does not fit", target_name: "Donaudampfschifffahrtsgesellschaft", kind: "BALANCING", level_name: "  x  ", unknown: 1 };
	const loop = boxes.find((m) => m.id === "feedback_loop")!;
	assert.deepEqual((await engine.frame("feedback_loop", wild as never, 320)).params, complete(loop, wild));
	for (const m of boxes) assert.deepEqual((await engine.frame(m.id, m.example, 160)).params, complete(m, m.example), m.id);
});

test("from an accepted plan to a frame and a film, and a box written, repaired and used", { skip }, async (t) => {
	const broken = BOXES.plot.replace("def build(self, p):", "def build(self, p):\n        import os");
	let written = 0;
	const truth = (messages: unknown) => JSON.stringify(messages).includes("Read against these numbers");
	const host = await boardHost({ python, ask: (r) => (r.context.systemPrompt!.includes("You write one new box") ? truth(r.context.messages) ? "OK" : `\`\`\`python\n${++written === 1 ? broken : BOXES.plot}\`\`\``
		: plan({ fit: "none", missing: "two corrections, prompt and late", steps: [{ box: "feedback_loop", params: { steps: ["sugar", "pancreas", "insulin"], level_name: "sugar", target_name: "normal", x_label: "hours", gain: 0.8 }, caption: "" }] })) });
	t.after(() => host.close()); // also when it fails: a living engine would keep the whole run waiting
	await host.call("board.boxes");
	await new Promise((ok) => setTimeout(ok, 3000)); // both workers warm, as with an open board
	await host.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
	const board = await host.settled("home", 30_000);
	const { plan: planned, firstFrame, video } = board.timing;
	console.log(`plan ${planned} ms, first frame ${firstFrame} ms, film ${video} ms after the ask`);
	assert.ok(firstFrame! - planned! <= 1000 && video! - planned! <= 6000);
	const film = Buffer.from((await host.call("board.video", { boardId: board.id, stepId: board.steps[0]!.id }))!.mp4, "base64");
	assert.equal(film.toString("latin1", 4, 8), "ftyp");
	const done = await host.until(async () => { const b = await host.board("home"); return b.author?.state === "ready" && b; }, 60_000);
	assert.equal(done.author!.attempt, 2);
	assert.match(JSON.stringify(host.requests.at(-2)!.context.messages), /imports are not allowed/);
	assert.match(JSON.stringify(host.requests.at(-1)!.context.messages), /delay = 0: peak = 38, overshoot = 0, settles = true/); // the request is read against real numbers
	await host.call("board.author", { boardId: board.id, action: "accept" });
	assert.equal((await host.settled("home", 30_000)).steps[0]!.box, "late_correction");
});

test("the finished film reaches a model that takes pictures, and a new box is looked at before it takes the place", { skip }, async (t) => {
	const looked: { system: string; sizes: number[] }[] = [], picturesIn = (r: { context: { messages: unknown } }) => (r.context.messages as { content: string | { type: string; data?: string; mimeType?: string }[] }[]).flatMap(({ content }) => (typeof content === "string" ? [] : content.filter(({ type }) => type === "image"))).map(({ data, mimeType }) => {
		const bytes = Buffer.from(data!, "base64");
		assert.deepEqual([bytes[0], bytes[1], mimeType], [0xff, 0xd8, "image/jpeg"]);
		return bytes.length;
	});
	const host = await boardHost({ python, sees: true, reader: (r) => { looked.push({ system: r.context.systemPrompt!, sizes: picturesIn(r) }); return JSON.stringify({ sees: "x", ...WELL, wrong: "" }); },
		ask: (r) => (r.context.systemPrompt!.includes("You write one new box") ? picturesIn(r).length ? "OK" : `\`\`\`python\n${BOXES.plot}\`\`\``
			: plan({ fit: "none", missing: "two corrections, prompt and late", steps: [{ box: "feedback_loop", params: { steps: ["sugar", "pancreas", "insulin"], level_name: "sugar", target_name: "normal", x_label: "hours", gain: 0.8 }, caption: "Watch it return" }] })) });
	t.after(() => host.close()); // also when it fails: a living engine would keep the whole run waiting
	await host.call("board.ask", { scope: "home", text: "insulin", source: "typed", view: "compact" });
	const now = await host.until(async () => { const b = await host.call("board.get", { scope: "home", view: "compact" }); return b?.steps[0]?.box === "late_correction" && b.phase === "ready" && b; }, 90_000);
	assert.ok(now.author!.shown);
	// Once when the plan was drawn, once when the box was; between them its order is read, which has no picture yet. Its example is what it opens with, so nobody looks at that again.
	assert.deepEqual(looked.map(({ system }) => /LOOK at it first/.test(system) ? "picture" : /nobody has seen it/.test(system) ? "new box" : /an ORDER says/.test(system) ? "order" : "words"), ["picture", "order", "new box"]);
	assert.ok(looked.every(({ system, sizes }) => /an ORDER says/.test(system) || sizes.length === (/nobody has seen it/.test(system) ? 2 : 1) && sizes.every((size) => size > 20_000 && size < 300_000)), JSON.stringify(looked.map(({ sizes }) => sizes)));
	assert.equal((await host.call("board.back", { boardId: now.id })).steps[0]!.box, "feedback_loop");
});
