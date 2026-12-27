import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { mock } from "node:test";
import { isProblem } from "../src/shared/problem.ts";
import { installerEnv } from "../src/backend/board/setup.ts";
import { fetchSoftwareGl, glEnv, present } from "../src/backend/board/software-gl.ts";
import { boardHost, plan } from "./board-kit.ts";

test("a start that fails once is tried again by itself, and nobody notices", async () => {
	const host = await boardHost({ ask: () => plan() });
	const pids = host.sent("start").map((r) => r.pid);
	for (const pid of pids) process.kill(pid, "SIGKILL");
	fs.writeFileSync(`${host.log}.dead`, "1");
	await host.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
	assert.equal((await host.settled("home")).phase, "ready");
	assert.equal((await host.call("setup.status")).state, "ready");
	assert.equal(host.sent("dead").length, 1);
	assert.equal(host.tools("teacher").length, 1);
	await host.close();
});

for (const mute of [false, true]) test(`an engine that does not start${mute ? " and dies without a word" : ""} switches the board off for a while, not for good`, async () => {
	const host = await boardHost({ ask: () => plan() });
	if (mute) fs.writeFileSync(`${host.log}.mute`, "");
	try {
		for (const { pid } of host.sent("start")) process.kill(pid, "SIGKILL");
		fs.writeFileSync(`${host.log}.dead`, "");
		await host.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
		const failed = await host.settled("home");
		assert.equal(failed.phase, "failed");
		assert.equal((await host.call("setup.status")).state, "failed");
		assert.deepEqual(host.tools("teacher"), [], "withdrawn after the second failure");
		await assert.rejects(host.call("board.ask", { scope: "home", text: "insulin", source: "typed" }), (e) => isProblem(e, "engine-failed"));
		// The cause is gone. Nobody presses anything.
		fs.rmSync(`${host.log}.dead`);
		mock.timers.enable({ apis: ["Date"], now: Date.now() + 21_000 });
		await host.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
		assert.equal((await host.settled("home")).phase, "ready");
		assert.equal((await host.call("setup.status")).state, "ready");
		assert.equal(host.tools("teacher").length, 1, "the tutor has it back");
	} finally { mock.timers.reset(); }
	await host.close();
});

test("when only films cannot be made, pictures and sliders go on", async () => {
	const host = await boardHost();
	await host.call("board.show", { scope: "home", steps: [{ box: "growth_curve" }] });
	await host.settled("home");
	fs.writeFileSync(`${host.log}.dead`, "");
	// The film worker is the one that got the render.
	const filming = host.sent("render").at(-1).pid;
	process.kill(filming, "SIGKILL");
	const { id: boardId, steps: [step] } = await host.board("home");
	await host.call("board.set", { boardId, stepId: step!.id, params: { rate: 0.7 } });
	const board = await host.until(async () => { const b = await host.board("home"); return b.steps[0]!.films.wide.state === "failed" && b; });
	assert.equal(board.phase, "ready");
	assert.equal(board.problem, undefined);
	assert.equal((await host.call("setup.status")).state, "ready");
	assert.ok("jpeg" in await host.call("board.frame", { boardId, stepId: step!.id, params: { rate: 0.2 } }));
	await host.close();
});

test("disabling does not wait for an engine that hangs, drawing or starting", async () => {
	const drawing = await boardHost();
	await drawing.call("board.show", { scope: "home", steps: [{ box: "growth_curve", params: { title: "hang" } }] });
	await drawing.until(() => drawing.sent("frame").some((r) => r.params.title === "hang"));
	let began = Date.now();
	await drawing.close();
	assert.ok(Date.now() - began < 5000, `${Date.now() - began} ms`);

	const starting = await boardHost({ ready: false });
	fs.writeFileSync(`${starting.log}.stuck`, "");
	await starting.call("settings.save", { patch: { python: starting.shim } });
	await starting.until(() => starting.sent("start").length > 0);
	const { pid } = starting.sent("start")[0];
	assert.equal((await starting.call("setup.status")).state, "installing");
	began = Date.now();
	await starting.close();
	assert.ok(Date.now() - began < 5000, `${Date.now() - began} ms`);
	assert.throws(() => process.kill(pid, 0), "no process left");
});

test("stopping the setup ends a Python that hangs", async () => {
	const host = await boardHost({ ready: false });
	fs.writeFileSync(`${host.log}.stuck`, "");
	await host.call("settings.save", { patch: { python: host.shim } });
	await host.until(() => host.sent("start").length > 0);
	await host.call("setup.cancel");
	assert.equal((await host.until(async () => { const st = await host.call("setup.status"); return st.state !== "installing" && st; }, 5000)).problem!.code, "cancelled");
	await host.close();
});

test("what was downloaded is removed once the engine draws, whichever button made it draw", async () => {
	const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-cache-")), cache = path.join(dataDirectory, "engine", "cache");
	const host = await boardHost({ ready: false, dataDirectory });
	fs.mkdirSync(cache, { recursive: true }); fs.writeFileSync(path.join(cache, "wheel"), "x");
	await host.call("settings.save", { patch: { python: host.shim } });
	await host.until(async () => (await host.call("setup.status")).state === "ready");
	assert.equal(fs.existsSync(cache), false);
	await host.close();
});

test("the installer sees how to reach the internet, and no keys", () => {
	const env = installerEnv({ PATH: "/bin", HTTPS_PROXY: "http://proxy", SSL_CERT_FILE: "/ca", OPENROUTER_API_KEY: "k", OPENAI_API_KEY: "k", AWS_SECRET_ACCESS_KEY: "k", GITHUB_TOKEN: "t", UV_PUBLISH_TOKEN: "t" });
	assert.deepEqual([env.PATH, env.HTTPS_PROXY, env.SSL_CERT_FILE], ["/bin", "http://proxy", "/ca"]);
	assert.deepEqual(Object.keys(env).filter((k) => /KEY|TOKEN|SECRET/.test(k)), []);
});

test("every engine package has checksums, and the shipped wheel is the one named there", async () => {
	const { createHash } = await import("node:crypto");
	const folder = path.join(import.meta.dirname, "../engine"), text = fs.readFileSync(path.join(folder, "requirements.txt"), "utf8");
	const entries = text.replace(/\\\r?\n/g, " ").split(/\r?\n/).filter((line) => /^[a-z]/i.test(line));
	assert.ok(entries.length > 50);
	for (const entry of entries) assert.match(entry, /==.*--hash=sha256:[0-9a-f]{64}/);
	for (const wheel of fs.readdirSync(path.join(folder, "wheels"))) assert.ok(text.includes(createHash("sha256").update(fs.readFileSync(path.join(folder, "wheels", wheel))).digest("hex")), wheel);
});

test("software OpenGL: fetched, unpacked, the rest removed; half a job leaves nothing in use", async () => {
	const home = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-gl-"));
	const asked: string[] = [];
	const download = async (url: string, sha256: string) => { asked.push(url); assert.match(sha256, /^[0-9a-f]{64}$/); return Buffer.from("x"); };
	assert.deepEqual(glEnv(home), {});
	await assert.rejects(fetchSoftwareGl(home, { download, run: async (_c, args) => { fs.writeFileSync(path.join(args.find((a) => a.startsWith("-o"))!.slice(2), "opengl32.dll"), "1"); } }), /libgallium_wgl/);
	assert.equal(present(home), false);
	assert.deepEqual(fs.readdirSync(home), []);
	await fetchSoftwareGl(home, { download, run: async (command, args) => { assert.ok(fs.existsSync(command)); for (const name of ["opengl32.dll", "libgallium_wgl.dll"]) fs.writeFileSync(path.join(args.find((a) => a.startsWith("-o"))!.slice(2), name), "1"); } });
	assert.deepEqual(fs.readdirSync(path.join(home, "gl")).sort(), ["libgallium_wgl.dll", "opengl32.dll"]);
	assert.deepEqual(glEnv(home), { LH_SOFTWARE_GL: path.join(home, "gl"), GALLIUM_DRIVER: "llvmpipe" });
	assert.ok(asked.every((url) => /^https:\/\/github\.com\/(?:pal1000|ip7z)\//.test(url)));
	fs.rmSync(home, { recursive: true, force: true });
	if (process.platform === "win32") return;
	const host = await boardHost();
	await assert.rejects(host.call("setup.softwareGl"), (e) => isProblem(e, "bad-input"));
	await host.close();
});
