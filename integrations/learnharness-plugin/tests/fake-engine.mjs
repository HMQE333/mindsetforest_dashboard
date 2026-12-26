/** Stands in for `python worker.py` in unit tests: the same JSON lines, no Python.
 *   node fake-engine.mjs --log <file> [-c ... | worker.py --user-boxes <folder>]
 * Every request is written to the log. Behaviour is steered by the text parameter `title`:
 * "refuse" -> an error reply, "crash" -> the process ends, "hang" -> no answer, "slow" -> 150 ms.
 * With a file "<log>.dead" it says that it cannot start. */
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

const args = process.argv.slice(2), log = args[args.indexOf("--log") + 1], folder = args[args.indexOf("--user-boxes") + 1];
if (args.includes("-c")) { console.log("3.12.0"); process.exit(0); }
const say = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const both = (text) => ({ en: text, pl: `${text} (pl)` });
const box = (id, shape, params, example) => ({ id, title: both(id.replaceAll("_", " ")), says: both(`Shows ${shape[0]}`), good_for: shape, shape, params: { title: { type: "text", max: 70, default: "", label: both("Title") }, ...params }, example, origin: "builtin" });
const number = (min, max, value) => ({ type: "number", min, max, step: 0.1, default: value, label: both("Number") });
const boxes = [
	box("feedback_loop", ["feedback", "thermostat"], { parts: { type: "list", item: "text", minItems: 3, maxItems: 5, default: ["heat", "sensor", "heater"], label: both("Parts") }, gain: number(0, 5, 1), sign: { type: "choice", options: ["negative", "positive"], default: "negative", label: both("Sign") } }, { parts: ["a", "b", "c"], gain: 1 }),
	box("growth_curve", ["growth", "exponential"], { rate: number(0, 1, 0.1), name: { type: "text", max: 20, default: "money", label: both("Name") } }, { rate: 0.2, name: "money" }),
	box("plain_steps", ["sequence"], { items: { type: "list", item: "text", minItems: 2, maxItems: 6, default: ["one", "two"], label: both("Steps") } }, { items: ["x", "y"] }),
];
const user = () => (fs.existsSync(folder) ? fs.readdirSync(folder).filter((f) => f.endsWith(".py")).map((f) => made(fs.readFileSync(path.join(folder, f), "utf8"))) : []);
const made = (source) => ({ ...box(/"id": "(\w+)"/.exec(source)[1], ["written"], { speed: number(0, 9, 3) }, { speed: 4 }), origin: "user" });
const JPEG = "/9j/2Q==";

if (fs.existsSync(`${log}.dead`)) { console.error("no OpenGL here"); say({ ready: false, error: "RuntimeError: no OpenGL 3.3 context" }); process.exit(1); }
fs.appendFileSync(log, `${JSON.stringify({ op: "start", pid: process.pid })}\n`);
say({ ready: true, manim: "1.7.2", boxes: boxes.length + user().length });
for await (const line of createInterface({ input: process.stdin })) {
	const { id, op, ...r } = JSON.parse(line);
	fs.appendFileSync(log, `${JSON.stringify({ op, ...r })}\n`);
	const title = r.params?.title ?? "";
	if (title === "crash") process.exit(3);
	if (title === "hang") continue;
	if (title === "slow") await new Promise((ok) => setTimeout(ok, 150));
	if (title === "refuse") { say({ id, ok: false, error: "the formula is not understood" }); continue; }
	if (op === "catalog") say({ id, ok: true, boxes: [...boxes, ...user()] });
	else if (op === "reload") say({ id, ok: true, boxes: boxes.length });
	else if (op === "frame") say({ id, ok: true, jpeg: JPEG, params: r.params, ms: 1 });
	else if (op === "render") { fs.writeFileSync(r.out, `film ${JSON.stringify(r.params)}`); say({ id, ok: true, path: r.out, seconds: 3, ms: 5 }); }
	else if (op === "check") say(r.source.includes("import") ? { id, ok: false, error: "line 1: imports are not allowed", stage: "fence" } : { id, ok: true, manifest: made(r.source), jpeg: JPEG });
}
