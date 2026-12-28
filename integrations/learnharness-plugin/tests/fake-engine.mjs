/** Stands in for the Python worker in unit tests: the same JSON lines (DESIGN.md, Engine contract), no Python.
 * board-kit.ts puts a "worker.py" into the test's engine folder that is really JavaScript and loads this file, and
 * uses node itself as the "interpreter", so that it runs on Windows too.
 *
 * Every request is written to the log, a finished one again as {"done": op}, a cancelled one as {"cancelled": op}.
 * Behaviour is steered by the text parameter `title`:
 *   "refuse late"  the same after 150 ms
 *   "refuse"  an error reply          "crash"  the process ends
 *   "hang"    no answer, not even to a cancel, and the end of input is ignored
 *   "big"     a still of 80 KB
 *   "slow"    150 ms                  "long"   a film of 1500 ms, a frame of 150 ms
 * Source given to `check`: "import" is refused, "slowly" takes 800 ms.
 * "<log>.dead" with a number n: the next n starts fail; empty: all do; with "<log>.mute" without a word. "<log>.stuck": it never gets ready. */
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

const args = process.argv.slice(2), log = globalThis.FAKE_ENGINE_LOG, folder = args[args.indexOf("--user-boxes") + 1];
const say = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const note = (line) => fs.appendFileSync(log, `${JSON.stringify(line)}\n`);
const both = (text) => ({ en: text, pl: `${text} (pl)` });
const box = (id, shape, params, example, more = {}) => ({ id, title: both(id.replaceAll("_", " ")), says: both(`Shows ${shape[0]}`), always: both(`always ${shape[0]}`), facts: {}, main: [], ghost: [], good_for: shape, shape, params: { title: { type: "text", max: 70, default: "", label: both("Title") }, ...params }, example, origin: "builtin", ...more });
const number = (min, max, value) => ({ type: "number", min, max, step: 0.1, default: value, label: both("Number") });
const boxes = [
	box("feedback_loop", ["feedback", "thermostat"], { parts: { type: "list", item: "text", minItems: 3, maxItems: 5, default: ["heat", "sensor", "heater"], label: both("Parts") }, gain: number(0, 5, 1), sign: { type: "choice", options: ["negative", "positive"], default: "negative", label: both("Sign") } }, { parts: ["a", "b", "c"], gain: 1 },
		{ regime: "gain over 4.9 hits the limit", main: ["gain"], ghost: ["gain"], facts: { peak: { label: both("Peak"), max: 49, why: "the curve is cut flat; lower gain" }, settles: { label: both("Settles") } } }),
	box("growth_curve", ["growth", "exponential"], { rate: number(0, 1, 0.1), name: { type: "text", max: 20, default: "money", label: both("Name") } }, { rate: 0.2, name: "money" },
		{ main: ["rate"], facts: { doubles_after: { label: both("Doubles after"), unit: "years" } } }),
	box("tree", ["parts"], { paths: { type: "list", item: "text", minItems: 1, maxItems: 9, default: ["a > b"], label: both("Paths") }, depth: number(0, 9, 9) }, { paths: ["a > b"] }),
	box("plain_steps", ["sequence"], { items: { type: "list", item: "text", minItems: 2, maxItems: 6, default: ["one", "two"], label: both("Steps") } }, { items: ["x", "y"] }),
];
const FACTS = { feedback_loop: (p) => ({ peak: (p.gain ?? 1) * 10, settles: p.sign !== "positive" }), growth_curve: (p) => ({ doubles_after: p.rate ? Math.round(70 / (p.rate * 100)) : null }) };
const user = () => (fs.existsSync(folder) ? fs.readdirSync(folder).filter((f) => f.endsWith(".py")).map((f) => made(fs.readFileSync(path.join(folder, f), "utf8"))) : []);
const made = (source) => ({ ...box(/"id": "(\w+)"/.exec(source)[1], ["written"], { speed: number(0, 9, 3) }, { speed: 4 }, { main: ["speed"] }), origin: "user" });
function row(id, params) {
	const m = [...boxes, ...user()].find((b) => b.id === id), full = { ...Object.fromEntries(Object.entries(m.params).map(([k, v]) => [k, v.default])), ...params };
	const facts = FACTS[id]?.(full) ?? {};
	return { params: full, facts, warnings: Object.entries(m.facts).flatMap(([name, spec]) => (spec.max !== undefined && facts[name] > spec.max ? [`${name} is ${facts[name]}: ${spec.why}`] : [])) };
}
/** Another setting is another drawing. */
const drawn = (r) => Buffer.concat([Buffer.from(JPEG, "base64"), Buffer.from(JSON.stringify([r.box, r.params, r.compare ?? null]))]).toString("base64");
const JPEG = "/9j/2Q==";

if (fs.existsSync(`${log}.dead`)) {
	const left = fs.readFileSync(`${log}.dead`, "utf8");
	if (left === "1") fs.rmSync(`${log}.dead`); else if (left) fs.writeFileSync(`${log}.dead`, String(Number(left) - 1));
	note({ op: "dead" });
	if (fs.existsSync(`${log}.mute`)) { console.error("can't open file 'worker.py'"); process.exit(2); }
	console.error("no OpenGL here"); say({ ready: false, error: "RuntimeError: no OpenGL 3.3 context" }); process.exit(1);
}
note({ op: "start", pid: process.pid });
if (fs.existsSync(`${log}.stuck`)) await new Promise((ok) => setTimeout(ok, 1e9));
say({ ready: true, manim: "1.7.2", boxes: boxes.length + user().length });

const queue = [], cancelled = new Set();
let wake, running, stopWaiting, ended = false, stuck = false;
createInterface({ input: process.stdin }).on("line", (line) => {
	const request = JSON.parse(line);
	if (request.op === "cancel") { note(request); cancelled.add(request.target); if (request.target === running) stopWaiting?.(); } else queue.push(request);
	wake?.();
}).on("close", () => { ended = true; wake?.(); if (!running) process.exit(0); });
const pause = (ms) => new Promise((ok) => { const timer = setTimeout(ok, ms); stopWaiting = () => { clearTimeout(timer); ok(); }; });

while (!ended || queue.length) {
	if (!queue.length) { await new Promise((ok) => { wake = ok; }); continue; }
	const { id, op, ...r } = queue.shift();
	running = id;
	const stopped = () => { if (!cancelled.has(id)) return false; note({ cancelled: op, box: r.box }); say({ id, ok: false, cancelled: true, error: "cancelled" }); return true; };
	if (stopped()) continue;
	note({ op, pid: process.pid, ...r });
	const title = r.params?.title ?? "";
	if (title === "crash") process.exit(3);
	if (title === "hang") { stuck = true; await new Promise((ok) => setTimeout(ok, 1e9)); }
	if (title === "slow" || title === "long") await pause(title === "long" && op === "render" ? 1500 : 150);
	if (op === "check" && r.source.includes("slowly")) await pause(800);
	if (stopped()) continue;
	if (title === "refuse late") await pause(150);
	if (title === "refuse" || title === "refuse late") { say({ id, ok: false, error: "the formula is not understood" }); continue; }
	if (r.box && ![...boxes, ...user()].some((b) => b.id === r.box)) { say({ id, ok: false, error: `no box called '${r.box}'` }); continue; }
	if (op === "catalog") say({ id, ok: true, boxes: [...boxes, ...user()] });
	else if (op === "reload") say({ id, ok: true, boxes: boxes.length });
	else if (op === "frame") say({ id, ok: true, jpeg: title === "big" ? JPEG.repeat(10_000) : drawn(r), params: r.params, width: r.width, height: 100, ms: 1 });
	else if (op === "facts") say({ id, ok: true, rows: r.params.map((params) => row(r.box, params)) });
	else if (op === "render") { fs.writeFileSync(r.out, `film ${JSON.stringify({ ...r.params, view: r.view, quality: r.quality, compare: r.compare, theme: r.theme })}`); say({ id, ok: true, path: r.out, seconds: 3, ms: 5 }); }
	else if (op === "sheet") say({ id, ok: true, jpeg: Buffer.from(`sheet ${r.film ? "film" : "draft"} ${r.box}`).toString("base64"), width: 1400, height: 500, moments: [], ms: 1 });
	else if (op === "check") say(r.source.includes("import") ? { id, ok: false, error: "line 1: imports are not allowed", stage: "fence" } : { id, ok: true, manifest: made(r.source), jpeg: JPEG, sheet: Buffer.from("sheet of the new box").toString("base64"), table: [row("growth_curve", {})] });
	else say({ id, ok: false, error: `unknown op '${op}'` });
	note({ done: op, box: r.box });
	running = undefined;
}
if (!stuck) process.exit(0);
