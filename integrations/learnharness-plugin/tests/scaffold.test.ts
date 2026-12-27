import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { serve } from "../src/backend/wire.ts";
import { OP_NAMES } from "../src/backend/op-names.ts";
import { createServices } from "../src/backend/services/index.ts";
import { jsonIn } from "../src/backend/services/models.ts";
import { looksLikeCredential, redact } from "../src/backend/services/redact.ts";
import { createApi } from "../src/frontend/api.ts";
import { isProblem } from "../src/shared/problem.ts";
import { createHost } from "./fake-host.ts";

test("every op of the contract is served and answers in an envelope", async () => {
	const host = await createHost();
	await host.activate();
	assert.deepEqual(host.operations().sort(), [...OP_NAMES].sort());
	const view = await host.call("settings.get", { browserLang: "pl-PL" });
	assert.equal(view.lang, "pl");
	assert.equal(view.models.author?.from, "strong");
	assert.equal(view.models.planner?.from, "strong");
	await host.close();
});

test("settings: saved, kept over a restart, wrong values ignored", async () => {
	const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-restart-"));
	try {
		const first = await createHost({ dataDirectory });
		await first.activate();
		await first.call("settings.save", { patch: { language: "en", board: { quality: "good" }, models: { planner: { provider: "p", id: "m" } }, python: 5 } as never });
		assert.equal(first.events.at(-1)?.topic, "settings.changed");
		await first.close();
		const second = await createHost({ dataDirectory });
		await second.activate();
		const { settings, models } = await second.call("settings.get");
		assert.equal(settings.board.quality, "good");
		assert.equal(settings.board.tutorDraws, true);
		assert.equal(settings.python, "");
		assert.deepEqual(models.planner, { provider: "p", id: "m", from: "settings" });
		assert.equal((await second.call("settings.save", { clearModels: ["planner"] })).models.planner?.from, "strong");
		await second.close();
	} finally { fs.rmSync(dataDirectory, { recursive: true, force: true }); }
});

test("store: one step at a time, newer files are refused, damaged ones are kept aside", async () => {
	const host = await createHost();
	const s = await createServices(host.ctx, {});
	const store = s.store<{ n: number }>({ file: "a/count.json", version: 2, empty: () => ({ n: 0 }), migrate: (d) => ({ n: Number((d as { n?: number })?.n ?? 0) }) });
	await Promise.all(Array.from({ length: 20 }, () => store.update((d) => { d.n++; })));
	assert.equal((await store.read()).n, 20);

	const file = path.join(host.dataDirectory, "a", "count.json");
	fs.writeFileSync(file, '{"version":3,"data":{"n":1}}');
	await assert.rejects(store.update(() => ({ n: 5 })), (e) => isProblem(e, "newer-data"));
	assert.equal(fs.readFileSync(file, "utf8"), '{"version":3,"data":{"n":1}}');

	fs.writeFileSync(file, "{half");
	assert.equal((await store.update((d) => { d.n = 7; })).n, 7);
	const kept = fs.readdirSync(path.dirname(file)).find((f) => f.includes("unreadable"));
	assert.equal(fs.readFileSync(path.join(path.dirname(file), kept!), "utf8"), "{half");
	await host.close();
});

test("secrets go to credentials.json only, readable by the owner only", async () => {
	const host = await createHost();
	const s = await createServices(host.ctx, {});
	assert.equal(s.secrets.get("forest"), undefined);
	s.secrets.set("forest", "value-1");
	assert.equal(s.secrets.get("forest"), "value-1");
	const file = path.join(host.dataDirectory, "credentials.json");
	if (process.platform !== "win32") assert.equal(fs.statSync(file).mode & 0o777, 0o600);
	assert.deepEqual(fs.readdirSync(host.dataDirectory), ["credentials.json"]);
	fs.writeFileSync(file, "{broken");
	assert.equal(s.secrets.get("forest"), undefined);
	assert.throws(() => s.secrets.set("forest", "x"));
	assert.equal(fs.readFileSync(file, "utf8"), "{broken");
	await host.close();
});

test("contribute: added, removed without a trace, and the released app without free sessions is fine", async () => {
	for (const release of [false, true]) {
		const host = await createHost({ release });
		const s = await createServices(host.ctx, {});
		const off = s.contribute({ agents: ["teacher", "free"], text: "hello", tools: () => [{ name: "x" } as never] });
		assert.deepEqual(host.instructions("teacher"), ["hello"]);
		assert.equal(host.tools("teacher").length, 1);
		assert.equal(host.instructions("free").length, release ? 0 : 1);
		off(); off();
		for (const agent of ["teacher", "free", "prober"] as const) { assert.deepEqual(host.instructions(agent), []); assert.deepEqual(host.tools(agent), []); }
		await host.close();
	}
});

test("models: failures become problems", async () => {
	const none = await createHost({ model: false });
	await assert.rejects((await createServices(none.ctx, {})).models.ask({ use: "planner", system: "", prompt: "", purpose: "user" }), (e) => isProblem(e, "no-model"));
	await none.close();
	let answer: () => string = () => "fine";
	const host = await createHost({ ask: () => answer() });
	const { models } = await createServices(host.ctx, {});
	const ask = (signal?: AbortSignal) => models.ask({ use: "planner", system: "s", prompt: "p", purpose: "background", ...(signal ? { signal } : {}) });
	assert.equal(await ask(), "fine");
	assert.equal(host.requests[0]?.purpose, "background");
	answer = () => { throw new Error("overloaded"); };
	await assert.rejects(ask(), (e) => isProblem(e, "model-failed") && e.message.includes("overloaded"));
	answer = () => " ";
	await assert.rejects(ask(), (e) => isProblem(e, "model-failed"));
	const stop = new AbortController(); answer = () => { stop.abort(); return "late"; };
	await assert.rejects(ask(stop.signal), (e) => isProblem(e, "cancelled"));
	await host.close();
});

test("jsonIn finds the object in what models write", () => {
	assert.deepEqual(jsonIn('Sure!\n```json\n{"a": "}\\"{", "b": [1]}\n```'), { a: '}"{', b: [1] });
	assert.deepEqual(jsonIn('I use {curly} words. {"a":1} {"b":2}'), { a: 1 });
	assert.equal(jsonIn("nothing here"), undefined);
	assert.equal(jsonIn('{"cut": "off'), undefined);
});

test("unexpected errors reach the page without secrets, and the frontend call throws them", async () => {
	const host = await createHost();
	const s = await createServices(host.ctx, {});
	const secret = "mfa_" + "a1b2c3d4e5f6";
	const lines: string[] = [];
	const warn = console.warn; console.warn = (line: string) => { lines.push(line); };
	try {
		const served = new Map<string, (i: unknown) => unknown>();
		serve({ handle: (name, fn) => { served.set(name, fn); return () => {}; } }, { "forest.test": () => { throw new Error(`401 for ${secret}`); } }, s);
		const api = createApi({ call: async (name: string, input: unknown) => served.get(name)!(input) as never, onNotification: () => () => {}, onResync: () => () => {} });
		await assert.rejects(api.call("forest.test"), (e) => isProblem(e, "internal") && !JSON.stringify(e.problem).includes(secret));
	} finally { console.warn = warn; }
	assert.equal(lines.length, 1);
	assert.ok(!lines[0]!.includes(secret) && lines[0]!.includes("[hidden]"));
	await host.close();
});

test("credentials are recognised, ordinary notes are not", () => {
	// Put together here so that no scanner takes this file for a leak.
	const secrets = [
		"key: " + "mfa_" + "Zx81kQpL0a", "sk-" + "or-v1-0123456789abcdef0123", "gh" + "p_" + "A".repeat(36), "AK" + "IA" + "ABCDEFGHIJKLMNOP",
		"Hasło do banku: Kot" + "ek123!", "**Password:** hunter" + "22", "| password | s3cr" + "et! |", "PIN: 48" + "21", "api key = 9f8e7d" + "6c5b",
		"-----BEGIN " + "PRIVATE KEY-----\nabc", "postgres://me:pw" + "d1@host/db",
	];
	for (const text of secrets) { assert.ok(looksLikeCredential({ text }), text); assert.ok(!redact(text).includes("Kotek123"), text); }
	for (const name of ["Hasła.md", "API keys.md", "my passwords.md", "seed phrase.md"]) assert.ok(looksLikeCredential({ name, text: "" }), name);
	const notes = [
		"Password managers: why everyone should use one", "Password: something you know, token: something you have", "Hasło: jedność",
		"The secret: practise daily", "Secret - consistency", "API key concepts: feedback, delay", "Homeostasis keeps blood sugar near 90 mg/dl", "pin: https://example.com/pin/1",
		"tokenization splits text", "Zasada 80/20", "sk-learn has a nice API",
	];
	for (const text of notes) assert.ok(!looksLikeCredential({ name: "Notatka.md", text }), text);
	assert.ok(!looksLikeCredential({ name: "Secretary problem.md", text: "" }));
});
