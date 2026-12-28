/** Everything about the engine that a fake cannot show, without the app: the setup button's own route
 * in a learner-like folder, every box drawn and filmed, and no process left behind.
 *
 *   npm run build && node tests/real-engine.mjs --home <new folder that stands for the user's home> --out <folder>
 *
 * With MFC_NO_OPENGL=1 the machine has no OpenGL 3.3 (GitHub's Windows): the first try must fail and say why in
 * Polish; then the learner's other button fetches software drawing, and that must work. */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHost } from "./fake-host.ts";
import { engines, envPython, files, megabytes } from "./platform.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const flag = (name) => { const at = process.argv.indexOf(`--${name}`); return at === -1 ? undefined : process.argv[at + 1]; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, test, ms, every = 100) {
	for (const end = Date.now() + ms; ;) { const value = await test(); if (value) return value; if (Date.now() > end) throw new Error(`waited ${ms / 1000} s for ${what}`); await wait(every); }
}
const quantile = (all, q) => Math.round([...all].sort((a, b) => a - b)[Math.min(all.length - 1, Math.floor(all.length * q))]);
const failed = [];
const check = (what, ok, fact) => { if (!ok) failed.push(what); console.log(`${ok ? "ok  " : "FAIL"} ${what}${fact === undefined ? "" : `: ${fact}`}`); return ok; };

async function open(plugin) {
	const host = await createHost({ dataDirectory: path.join(plugin, "data") });
	host.ctx.directory = path.join(plugin, "dist");
	await host.activate();
	return host;
}
const show = async (host, box) => {
	const asked = await host.call("board.show", { scope: "home", steps: [{ box }] });
	return until(box, async () => { const b = await host.call("board.get", { scope: "home" }); return b.id === asked.id && (b.phase === "failed" || ["ready", "failed"].includes(b.steps[0].films.wide.state)) && b; }, 60_000, 20);
};

// The other half of the hard-kill check: an "app" that starts a long film and is then killed.
if (flag("child")) {
	const host = await open(flag("child"));
	const board = await show(host, "orbit");
	await host.call("board.render", { boardId: board.id, stepId: board.steps[0].id, quality: "good" });
	await wait(500);
	console.log("filming");
	await wait(120_000);
	process.exit(1);
}

const home = path.resolve(flag("home")), out = path.resolve(flag("out"));
// As deep as in the installed app, because Windows limits a path to 260 characters.
const plugin = path.join(home, ...(process.platform === "win32" ? ["AppData", "Roaming"] : ["Library", "Application Support"]), "LearnHarness", "data", "plugins", "mindsetforest-companion"), data = path.join(plugin, "data");
fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(out, { recursive: true });
fs.cpSync(path.join(root, "dist"), path.join(plugin, "dist"), { recursive: true });

let host = await open(plugin);
await host.call("settings.save", { patch: { language: "pl" } });
async function press(button = "setup.install") {
	const began = Date.now(), steps = []; let bar = 0;
	await host.call(button, {});
	const status = await until("the setup", async () => {
		const s = await host.call("setup.status", {});
		if (s.step && steps.at(-1)?.[0] !== s.step) steps.push([s.step, Date.now()]);
		if (s.progress) bar = Math.max(bar, s.progress);
		return s.state !== "installing" && s;
	}, 15 * 60_000);
	const end = Date.now();
	console.log(`     ${steps.map(([name, at], i) => `${name} ${(((steps[i + 1]?.[1] ?? end) - at) / 1000).toFixed(1)} s`).join(", ")}; bar up to ${Math.round(bar * 100)} %; ${((end - began) / 1000).toFixed(1)} s in all`);
	return status;
}
let status = await press();
if (process.env.MFC_NO_OPENGL) {
	const p = status.problem;
	console.log(`     without OpenGL: ${JSON.stringify(p)}`);
	check("without OpenGL 3.3 the learner is told so in Polish, with something to do", status.state === "failed" && /OpenGL 3\.3/.test(p?.message ?? "") && /sterownik/.test(p?.fix ?? ""), p?.message);
	const [a, b] = await Promise.all(["board.boxes", "board.show"].map((op) => host.call(op, op === "board.show" ? { scope: "home", steps: [{ box: "orbit" }] } : {}).then(() => "worked", (e) => e.problem?.message)));
	console.log(`     asked for a picture all the same: ${a} / ${b}`);
	if (check("drawing without a graphics driver is offered, with its size and sources", status.softwareGl?.state === "offered" && status.softwareGl.megabytes > 0 && status.softwareGl.from.length === 2, JSON.stringify(status.softwareGl))) {
		status = await press("setup.softwareGl");
		check("software drawing works from the plugin's own folder", status.state === "ready" && status.softwareGl?.state === "on", status.problem?.message);
		check("only the two files stay", fs.readdirSync(path.join(data, "engine", "gl")).sort().join() === "libgallium_wgl.dll,opengl32.dll" && !fs.existsSync(path.join(data, "engine", "gl.new")));
	}
}
if (!check("the button leaves a working private engine", status.state === "ready" && status.python.origin === "private", status.problem?.message ?? `Python ${status.python.version} at ${status.python.path}, manimgl ${status.manim}, ${status.boxes} boxes`)) {
	console.log(status.log.join("\n")); await host.close(); process.exit(1);
}
fs.writeFileSync(path.join(out, "python.txt"), envPython(data));
if (status.softwareGl?.state === "on") fs.writeFileSync(path.join(out, "gl.txt"), path.join(data, "engine", "gl"));
check("the downloads are gone", !fs.existsSync(path.join(data, "engine", "cache")));
console.log(`     engine folder: ${Math.round(megabytes(path.join(data, "engine")))} MB (${fs.readdirSync(path.join(data, "engine"), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => `${e.name} ${Math.round(megabytes(path.join(data, "engine", e.name)))}`).join(", ")})`);

const { boxes } = await host.call("board.boxes", {});
await wait(3000);
const first = [], film = [], named = [], drags = [], bad = [];
for (const box of boxes) {
	const b = await show(host, box.id), step = b.steps[0];
	if (b.phase === "failed" || step.films.wide.state !== "ready") { bad.push(`${box.id}: ${b.problem?.message ?? step.films.wide.error}`); continue; }
	first.push(b.timing.firstFrame);
	let took = b.timing.video;
	if (took > 6000) { // the box, or something else on this machine at that moment? A slow box is slow twice.
		const again = await show(host, box.id);
		console.log(`     ${box.id}: film after ${took} ms, and ${again.timing.video} ms when asked again`);
		took = Math.min(took, again.timing.video ?? took);
	}
	film.push(took); named.push([took, box.id]);
	fs.writeFileSync(path.join(out, `${box.id}.jpg`), Buffer.from((await host.call("board.still", { boardId: b.id, stepId: step.id })).jpeg, "base64"));
	fs.writeFileSync(path.join(out, `${box.id}.mp4`), Buffer.from((await host.call("board.video", { boardId: b.id, stepId: step.id })).mp4, "base64"));
	const slider = Object.entries(box.params).find(([, p]) => p.type === "number") ?? Object.entries(box.params).find(([, p]) => p.type === "int");
	if (slider) for (let i = 1; i <= 5; i++) {
		const [name, p] = slider, at = performance.now();
		const f = await host.call("board.frame", { boardId: b.id, stepId: step.id, params: { ...step.params, [name]: p.min + (p.max - p.min) * i / 6 }, width: 854 });
		if (f.jpeg) drags.push(performance.now() - at);
	}
}
check("every box draws and films", !bad.length, bad.join("; ") || boxes.length);
// The objectives name four cores with software GL.
console.log(`     first frame p50 ${quantile(first, 0.5)} / max ${Math.max(...first)} ms (O7: 1000), film p50 ${quantile(film, 0.5)} / max ${Math.max(...film)} ms (O7: 6000), slider p50 ${quantile(drags, 0.5)} / p95 ${quantile(drags, 0.95)} ms (O8: 150)`);
console.log(`     slowest films: ${named.sort(([a], [b]) => b - a).slice(0, 6).map(([ms, id]) => `${id} ${ms}`).join(", ")}`);
check("O7 and O8 times", Math.max(...first) <= 1000 && Math.max(...film) <= 6000 && quantile(drags, 0.5) <= 150);

const b = await show(host, "orbit");
await host.call("board.render", { boardId: b.id, stepId: b.steps[0].id, quality: "good" });
await wait(400);
check("the engine runs", engines(data).length > 0, `${engines(data).length} processes`);
await host.close();
check("switched off in the middle of a film: no Python left", await until("", () => engines(data).length === 0, 6000).catch(() => false), JSON.stringify(engines(data)));

fs.renameSync(path.join(plugin, "dist"), path.join(plugin, "dist.old")); fs.renameSync(path.join(plugin, "dist.old"), path.join(plugin, "dist"));
check("switched off, the installed package can be replaced", true); // Windows refuses that while a file is open
const again = Date.now();
host = await open(plugin);
const cold = await show(host, "orbit");
console.log(`     next start of the app: first picture ${cold.timing.firstFrame} ms, film ${cold.timing.video} ms after the ask, ${Date.now() - again} ms in all`);
await host.close();
const compiled = files(path.join(data, "engine")).filter((f) => f.endsWith(".pyc"));
console.log(`     ${compiled.length} compiled files, longest path ${Math.max(0, ...compiled.map((f) => f.length))} characters; longest path of all ${Math.max(...files(plugin).map((f) => f.length))}`);
check("compiled files are kept for the next start", compiled.length > 500 && compiled.some((f) => f.includes("manimlib")) && compiled.some((f) => f.includes("matplotlib")), `${compiled.length}`);
check("nothing written into the installed package", files(path.join(plugin, "dist")).length === files(path.join(root, "dist")).length);

// The desktop app on Windows ends its server without a goodbye.
const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "--child", plugin], { stdio: ["ignore", "pipe", "inherit"] });
await new Promise((ok, no) => { child.stdout.on("data", (d) => String(d).includes("filming") && ok()); child.once("exit", () => no(new Error("the child ended early"))); });
const before = engines(data);
child.kill("SIGKILL");
const killed = Date.now();
const gone = await until("", () => engines(data).length === 0, 30_000).catch(() => false);
check("the app killed in the middle of a film: the engine ends by itself", before.length > 0 && gone, `${before.length} processes, gone after ${Date.now() - killed} ms`);
for (const p of engines(data)) process.kill(p.pid, "SIGKILL");

console.log(failed.length ? `\n${failed.length} FAILED:\n  ${failed.join("\n  ")}` : "\nall passed");
process.exit(failed.length ? 1 : 0);
