import assert from "node:assert/strict";
import test from "node:test";
import { readRules, startFakeProvider } from "./fake-provider.mjs";

test("scripted answers by prompt, tool and step", async () => {
	const fake = await startFakeProvider({ rules: [
		{ name: "after", when: { after: "42" }, reply: { text: "done" } },
		{ name: "tool", when: { user: "/^calc/i", tool: "add" }, reply: { tool: "add", args: { q: "{{user}}" } } },
		{ name: "task", when: { tool: "submit_result" }, reply: { result: [1] } },
		{ name: "once", when: { system: "json" }, times: 1, reply: { json: { a: 1 } } },
		{ name: "cut", when: { user: "too long" }, reply: { text: "half", cut: true } },
		{ name: "fail", when: { user: "boom" }, reply: { error: { status: 429, message: "slow down" } } },
	] });
	const ask = async (body) => { const r = await fetch(`${fake.url}/chat/completions`, { method: "POST", body: JSON.stringify({ model: "fake-cheap", ...body }) }); return { status: r.status, value: await r.json() }; };
	const tool = (name) => ({ type: "function", function: { name } });
	const user = (content) => ({ role: "user", content });
	try {
		const first = (await ask({ messages: [user("Calc it")], tools: [tool("add")] })).value.choices[0];
		assert.equal(first.finish_reason, "tool_calls");
		assert.deepEqual(JSON.parse(first.message.tool_calls[0].function.arguments), { q: "Calc it" });
		assert.equal((await ask({ messages: [user("Calc it"), { role: "tool", content: "42" }], tools: [tool("add")] })).value.choices[0].message.content, "done");
		assert.equal((await ask({ messages: [user("x")], tools: [tool("submit_result")] })).value.choices[0].message.tool_calls[0].function.arguments, '{"result":[1]}');
		const json = { messages: [{ role: "system", content: "Answer in JSON" }, user("x")] };
		assert.equal((await ask(json)).value.choices[0].message.content, '{"a":1}');
		assert.match((await ask(json)).value.choices[0].message.content, /no rule matched/);
		assert.equal((await ask({ messages: [user("boom")] })).status, 429);
		assert.equal((await ask({ messages: [user("too long")] })).value.choices[0].finish_reason, "length");
		const stream = await (await fetch(`${fake.url}/chat/completions`, { method: "POST", body: JSON.stringify({ stream: true, messages: [user("hi")] }) })).text();
		assert.match(stream, /data: \[DONE\]/);
		assert.deepEqual(fake.requests.map((r) => r.matched), ["tool", "after", "task", "once", null, "fail", "cut", null]);
	} finally { await fake.close(); }
});
test("a picture is counted, measured and handed back; a model that takes none says so", async () => {
	const fake = await startFakeProvider({ rules: [{ name: "eyes", when: { images: 1 }, reply: { text: "seen" } }, { name: "words", when: { images: false }, reply: { text: "read" } }] });
	// The frame of a JPEG 1416 x 560, without a picture in it.
	const jpeg = Buffer.from("ffd8ffe000040000ffc0000b080230058801011100ffd9", "hex");
	const ask = (model, images) => fetch(`${fake.url}/chat/completions`, { method: "POST", body: JSON.stringify({ model, messages: [{ role: "user", content: [{ type: "text", text: "look" }, ...images.map((b) => ({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${b.toString("base64")}` } }))] }] }) });
	try {
		assert.equal((await (await ask("fake-strong", [jpeg])).json()).choices[0].message.content, "seen");
		assert.equal((await (await ask("fake-refuses", [])).json()).choices[0].message.content, "read");
		assert.equal((await ask("fake-refuses", [jpeg])).status, 400);
		const [first] = fake.requests;
		assert.deepEqual(first.images, [{ type: "image/jpeg", bytes: jpeg.length, jpeg: true, whole: true, height: 560, width: 1416, at: 0 }]);
		assert.ok(!JSON.stringify(first).includes(jpeg.toString("base64")));
		assert.deepEqual(Buffer.from(await (await fetch(`${fake.origin}/__images/0`)).arrayBuffer()), jpeg);
		const listed = (await (await fetch(`${fake.url}/models`)).json()).data;
		assert.deepEqual(listed.filter((m) => !m.capabilities.includes("vision")).map((m) => m.id), ["fake-blind"]);
	} finally { await fake.close(); }
});
test("the shared rules file is valid", () => assert.ok(readRules(new URL("./fixtures/rules.json", import.meta.url)).every((r) => r.name && r.when && (r.reply || r.replies))));
