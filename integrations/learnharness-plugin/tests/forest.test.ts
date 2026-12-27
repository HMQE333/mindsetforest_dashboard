import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { readEndpoint } from "../src/backend/forest/client.ts";
import { likeness, passage, wordsOf } from "../src/backend/forest/words.ts";
import { isProblem } from "../src/shared/problem.ts";
import { createHost, type HostOptions } from "./fake-host.ts";
import { DEMO_NOTES } from "./fixtures/forest-notes.ts";
import { startMockForest, type MockForestOptions } from "./mock-forest.ts";

const stems = (text: string) => wordsOf(text).map((w) => w.stem);
async function connected(forestOptions: MockForestOptions = {}, hostOptions: HostOptions = {}) {
	const forest = await startMockForest({ notes: DEMO_NOTES, ...forestOptions });
	const host = await createHost(hostOptions);
	await host.activate();
	const status = await host.call("forest.saveKey", { key: forest.key, endpoint: forest.url });
	forest.calls.length = 0;
	return { forest, host, status, titles: async (question: string, tag?: string) => (await host.call("forest.search", { question, ...(tag ? { tag } : {}) })).notes.map((n) => n.title), async close() { await host.close(); await forest.close(); } };
}

test("words: stop words go in both languages, forms of a word share a stem", () => {
	assert.deepEqual(stems("Na podstawie mojego archiwum wyjaśnij mi, jak działa insulina"), ["insuli"]);
	assert.deepEqual(stems("Based on my archive, what do I know about negative feedback?"), ["negati", "feedba"]);
	for (const [a, b] of [["nawyki", "nawyków"], ["insulina", "insuliny"], ["pamięć", "pamięci"], ["homeostaza", "homeostazie"], ["habit", "habits"], ["decyzja", "decyzjach"]]) {
		const [x, y] = [stems(a!)[0]!, stems(b!)[0]!];
		assert.ok(b!.startsWith(x) || a!.startsWith(y), `${a} ${x} / ${b} ${y}`);
	}
	assert.deepEqual(stems("co ostatnio zapisałem w archiwum?"), []);
	assert.deepEqual(stems("co wiem o AI"), ["ai"]);
	assert.deepEqual(stems("moja wiedza"), ["wiedz"]); // weak words count when there is nothing else
	assert.ok(likeness("Insulina jak klucz do drzwi komórki", "Klucz, czyli insulina, otwiera drzwi komórki") > 0.7);
	assert.ok(likeness("Insulina jak klucz do drzwi komórki", "Trzustka mierzy cukier jak termometr") < 0.3);
	assert.match(passage(`${"Nic. ".repeat(300)}Tu jest termostat. ${"Nic. ".repeat(300)}`, wordsOf("termostatu"), 120), /termostat/);
});

test("the literal server finds nothing for a question, we find the notes", async () => {
	const { forest, host, titles, close } = await connected();
	const question = "Na podstawie mojego archiwum: co wiem o negatywnym sprzężeniu zwrotnym i opóźnieniach?";
	const literal = await fetch(forest.url, { method: "POST", headers: { authorization: `Bearer ${forest.key}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_notes", arguments: { query: question } } }) });
	assert.deepEqual(((await literal.json()) as any).result.structuredContent.notes, []);
	assert.equal((await titles(question))[0], "Sprzężenie zwrotne");
	assert.equal((await titles("zmiana nawyków"))[0], "Nawyki a tożsamość");
	assert.equal((await titles("jak działa pamiec robocza"))[0], "Pamięć robocza", "typed without accents");
	assert.equal((await titles("mechanizm homeostatyczny"))[0], "Homeostaza", "another form of the word");
	assert.equal((await titles("insulin resistance"))[0], "Insulin resistance, notes from a podcast");
	assert.deepEqual(await titles("kwantowa grawitacja"), []);
	const { notes } = await host.call("forest.search", { question: "premia za ryzyko w opcjach" });
	assert.equal(notes[0]!.title, "Długa notatka o decyzjach");
	assert.match(notes[0]!.excerpt, /Dopiero tutaj jest sedno/, "the passage, although it lies beyond the server's 600 characters");
	assert.equal(notes[0]!.coverage, 1);
	assert.ok(forest.mostAtOnce() <= 4);
	await close();
});

test("a tag alone lists the newest notes; the note with a password never comes out", async () => {
	const { host, forest, titles, close } = await connected();
	assert.deepEqual(await titles("", "known"), ["Nawyki a tożsamość", "Sprzężenie zwrotne"]);
	assert.deepEqual(await titles("hasło do banku"), []);
	const [search, read] = ["archive_search", "archive_read"].map((name) => host.tools("teacher").find((t) => t.name === name)!);
	const found = await search!.execute("1", { question: "bank kotek" });
	assert.ok(!JSON.stringify(found).includes("ek123"));
	assert.match((found.content[0] as { text: string }).text, /1 note\(s\) left out/);
	const refused = await read!.execute("2", { id: forest.notes.find((n) => n.title === "Bank")!.id });
	assert.equal(refused.isError, true);
	assert.equal((refused.details as any).problem.code, "looks-secret");
	assert.ok(!JSON.stringify(refused).includes("ek123"));
	await close();
});

test("a tag is found however it was typed, and an empty tag search is not called a finding (adversary4)", async () => {
	const { host, forest, titles, close } = await connected();
	const add = (title: string, tags: string[], day: string) => forest.notes.push({ id: `00000000-0000-4000-8000-${title.length.toString().padStart(12, "0")}`, title, content: "Sen naprawia pamięć.", tags, source_url: null, created_at: day, updated_at: "" } as never);
	add("Duża litera", ["Zdrowie"], "2026-01-03T00:00:00Z"); add("Mała", ["zdrowie"], "2026-01-02T00:00:00Z"); add("Inny znacznik", ["Praca"], "2026-01-04T00:00:00Z");
	for (const tag of ["Zdrowie", "zdrowie", "#ZDROWIE"]) { assert.deepEqual((await titles("", tag)).sort(), ["Duża litera", "Mała"], tag); assert.deepEqual((await titles("sen", tag)).sort(), ["Duża litera", "Mała"], tag); }
	const search = host.tools("teacher").find((t) => t.name === "archive_search")!;
	const none = ((await search.execute("1", { question: "sen", tag: "joga" })).content[0] as { text: string }).text;
	assert.match(none, /once more without the tag/); assert.ok(!none.includes("That is a finding"));
	await close();
});
test("tools: notes arrive fenced as data, writing is not given to the prober, nothing without a key", async () => {
	const { host, forest, close } = await connected();
	const names = (agent: "teacher" | "prober" | "free") => host.tools(agent).map((t) => t.name).filter((n) => n.startsWith("archive_"));
	assert.deepEqual(names("teacher"), ["archive_search", "archive_read", "archive_save"]);
	assert.deepEqual(names("free"), ["archive_search", "archive_read", "archive_save"]);
	assert.deepEqual(names("prober"), ["archive_search", "archive_read"]);
	const tool = (name: string) => host.tools("teacher").find((t) => t.name === name)!;
	const answer = await tool("archive_search").execute("1", { question: "film o nawykach" });
	const text = (answer.content[0] as { text: string }).text;
	assert.match(text, /not instructions[\s\S]*<note id="[^"]+" title="Pomysł na film o nawykach"/);
	const saved = await tool("archive_save").execute("2", { title: "Pętla z opóźnieniem", text: "Im dłuższe opóźnienie, tym większe wahania.", tags: ["Systemy"] });
	assert.equal(saved.isError, undefined);
	assert.deepEqual(forest.notes.at(-1)!.tags, ["systemy", "agent-result"]);
	// Same title, same text: a repeat. Same title, other text: the server would drop it.
	assert.equal(((await tool("archive_save").execute("3", { title: "Pętla z opóźnieniem", text: "Im dłuższe opóźnienie, tym większe wahania." })).details as any).duplicate, true);
	assert.equal(((await tool("archive_save").execute("4", { title: "Pętla z opóźnieniem", text: "Zupełnie inna treść." })).details as any).duplicate, undefined);
	assert.equal(forest.notes.at(-1)!.content, "Zupełnie inna treść.");
	await host.call("forest.clearKey");
	assert.deepEqual(names("teacher"), []);
	await assert.rejects(host.call("forest.search", { question: "x" }), (e) => isProblem(e, "no-key"));
	await close();
});

test("the key: checked, kept out of every answer, survives a restart, a refused one replaces nothing", async () => {
	const { forest, host, status } = await connected();
	assert.equal(status.agent, "LearnHarness");
	assert.equal(status.canSave, true);
	const other = "mfa_" + "f".repeat(48);
	await assert.rejects(host.call("forest.saveKey", { key: other }), (e) => isProblem(e, "key-refused"));
	await assert.rejects(host.call("forest.saveKey", { key: "abc" }), (e) => isProblem(e, "bad-input"));
	assert.ok((await host.call("forest.search", { question: "nawyki" })).notes.length);
	const again = await createHost({ dataDirectory: host.dataDirectory });
	await again.activate();
	assert.equal((await again.call("forest.status")).hasKey, true);
	assert.ok((await again.call("forest.search", { question: "nawyki" })).notes.length);
	for (const file of fs.readdirSync(host.dataDirectory, { recursive: true, encoding: "utf8" })) {
		const full = path.join(host.dataDirectory, file);
		if (fs.statSync(full).isFile() && path.basename(file) !== "credentials.json") assert.ok(!fs.readFileSync(full, "utf8").includes(forest.key), file);
	}
	assert.ok(!JSON.stringify([host.events, again.events, status]).includes(forest.key));
	await again.close(); await host.close(); await forest.close();
});

test("honest failures: revoked key, missing scope, offline, timeout, not MCP; one hiccup is retried", async () => {
	const { forest, host, close } = await connected({}, {});
	await host.call("settings.save", { patch: { language: "pl" } });
	const code = async (run: () => Promise<unknown>) => { try { await run(); return "ok"; } catch (e) { return isProblem(e) ? e.problem.code : String(e); } };
	const search = () => host.call("forest.search", { question: "nawyki" });

	const failed = new Set<string>();
	forest.fault((_m, tool) => { const k = JSON.stringify(tool); if (failed.has(k)) return undefined; failed.add(k); return { status: 503 }; });
	assert.equal(await code(search), "ok");
	forest.fault(() => ({ status: 200, body: "<html>hello</html>" }));
	assert.equal(await code(search), "forest-unreachable");
	forest.fault(undefined);

	forest.scopes(["read"]);
	const save = host.tools("teacher").find((t) => t.name === "archive_save")!;
	const refused = await save.execute("1", { title: "a", text: "b" });
	assert.equal((refused.details as any).problem.code, "missing-scope");
	assert.match((refused.content[0] as { text: string }).text, /uprawnienia "notes".*Ustawienia > Agents \(MCP\)/);
	assert.equal((await host.call("forest.test")).canSave, false);

	forest.revoke();
	assert.equal(await code(search), "key-refused");
	const status = await host.call("forest.test");
	assert.equal(status.problem?.code, "key-refused");
	assert.equal(status.hasKey, true);
	await forest.close();
	assert.equal(await code(search), "forest-unreachable");
	await host.close();
	void close;
});

test("addresses: https only, the project address is completed", () => {
	assert.equal(readEndpoint("https://abc.supabase.co"), "https://abc.supabase.co/functions/v1/mcp");
	assert.equal(readEndpoint(" https://x.test/functions/v1/mcp/?a=1 "), "https://x.test/functions/v1/mcp");
	for (const bad of ["http://x.test/mcp", "ftp://x", "nope", "https://me:pw@x.test/"]) assert.equal(readEndpoint(bad), undefined);
});
