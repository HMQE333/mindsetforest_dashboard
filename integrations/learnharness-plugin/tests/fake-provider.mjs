/** A fake OpenAI-compatible model on loopback, so that agents, workers and inference run in the
 * real app without a key. Answers are scripted: the FIRST rule whose every condition holds wins.
 *
 *   node tests/fake-provider.mjs [--port 0] [--rules tests/fixtures/rules.json]
 *
 * Rule = { name?, when, reply | replies, times?, delayMs? }
 *   when   text conditions; a string is a case-insensitive substring, "/.../i" a regular expression:
 *            model   the model id
 *            system  the system prompt
 *            user    the last user message
 *            all     everything in the request, including tool results
 *            after   the last message, only when it is a tool result (so: "the tool X has run")
 *          and   images    how many pictures go along; true = at least one, false = none
 *                tool      a tool with this exact name is offered in the request
 *                toolsRun  number of tool results after the last user message (0 = first step)
 *   reply  { text } | { json } (sent as text) | { tool, args } | { result } (a worker's submit_result)
 *          | { tools: [{ tool, args }] } | { error: { status, message } }; `text` may join a tool call.
 *          `cut: true` beside `text`: the answer ends at a length limit; `stall: true`: it begins and then nothing comes.
 *          "{{user}}" inside strings becomes the last user message.
 *   replies  a list used one after another; the last one repeats.
 *   times  the rule stops matching after so many uses.
 *
 * Besides /v1/models and /v1/chat/completions:
 *   GET    /__requests           what the app sent (system prompt, messages, tools, matched rule); of a picture type, size and `at`
 *   GET    /__images/<at>        that picture as it came
 *   DELETE /__requests           forget it
 *   POST   /__rules  {rules}     put rules BEFORE the current ones, while running
 *   PUT    /__rules  {rules}     replace all rules
 * Models: fake-strong and fake-cheap are listed as taking pictures and take them. fake-blind is listed without pictures.
 * fake-refuses is listed as taking them and answers with an error when one comes, as some servers do.
 * In tests: const fake = await startFakeProvider({ rules }); fake.url; fake.requests; await fake.close(); */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

const MODELS = ["fake-strong", "fake-cheap", "fake-blind", "fake-refuses"];
/** What was really sent in a data URL: its declared type, and the size that the bytes of the JPEG tell. */
function pictureIn(url) {
	const [, type, data] = /^data:([^;,]*);base64,(.*)$/s.exec(url) ?? [], bytes = Buffer.from(data ?? "", "base64");
	const found = { type, bytes: bytes.length, jpeg: bytes[0] === 0xff && bytes[1] === 0xd8, whole: bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9 };
	for (let at = 2; found.jpeg && at + 9 < bytes.length && bytes[at] === 0xff; at += 2 + bytes.readUInt16BE(at + 2)) {
		if (bytes[at + 1] >= 0xc0 && bytes[at + 1] <= 0xc2) { found.height = bytes.readUInt16BE(at + 5); found.width = bytes.readUInt16BE(at + 7); break; }
	}
	return { found, data: bytes };
}
const textOf = (content) => (typeof content === "string" ? content : Array.isArray(content) ? content.flatMap((p) => (typeof p.text === "string" ? [p.text] : [])).join("\n") : "");

function holds(condition, text) {
	const pattern = /^\/([\s\S]+)\/([a-z]*)$/.exec(condition);
	return pattern ? new RegExp(pattern[1], pattern[2]).test(text) : text.toLowerCase().includes(condition.toLowerCase());
}
/** The parts of a request that rules look at. */
export function describe(body) {
	const messages = body.messages ?? [], last = messages.at(-1);
	const isSystem = (m) => m.role === "system" || m.role === "developer";
	const user = messages.findLastIndex((m) => m.role === "user");
	return {
		model: body.model ?? "",
		system: messages.filter(isSystem).map((m) => textOf(m.content)).join("\n\n"),
		user: textOf(messages[user]?.content),
		all: messages.map((m) => textOf(m.content) + (m.tool_calls ? JSON.stringify(m.tool_calls) : "")).join("\n\n"),
		after: last?.role === "tool" ? textOf(last.content) : undefined,
		toolsRun: messages.slice(user + 1).filter((m) => m.role === "tool").length,
		tools: (body.tools ?? []).map((t) => t.function?.name),
		images: messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((p) => p.type === "image_url").length,
	};
}
export function matches(when = {}, seen) {
	for (const [key, want] of Object.entries(when)) {
		if (key === "tool") { if (!seen.tools.includes(want)) return false; }
		else if (key === "images") { if (typeof want === "number" ? seen.images !== want : !!seen.images !== want) return false; }
		else if (key === "toolsRun") { if (seen.toolsRun !== want) return false; }
		else if (!["model", "system", "user", "all", "after"].includes(key)) throw new Error(`Unknown rule condition: ${key}`);
		else if (seen[key] === undefined || !holds(want, seen[key])) return false;
	}
	return true;
}
const fillIn = (value, user) => JSON.parse(JSON.stringify(value), (_k, v) => (typeof v === "string" ? v.replaceAll("{{user}}", () => user) : v));

/** `sizes: false`: a server like Ollama that lists its models without a context size. */
export async function startFakeProvider({ rules = [], port = 0, log, sizes = true } = {}) {
	let active = rules.map((rule) => ({ rule, used: 0 }));
	const requests = [], pictures = [];
	let calls = 0;

	function answer(body) {
		const seen = describe(body);
		const hit = active.find(({ rule, used }) => used < (rule.times ?? Infinity) && matches(rule.when, seen));
		// The pictures themselves are kept apart: the list is read again and again.
		const images = [], messages = (body.messages ?? []).map((m) => (Array.isArray(m.content) ? { ...m, content: m.content.map((part) => {
			if (part.type !== "image_url") return part;
			const { found, data } = pictureIn(part.image_url?.url ?? "");
			images.push({ ...found, at: pictures.push(data) - 1 });
			return { type: "image_url", ...images.at(-1) };
		}) } : m));
		requests.push({ at: new Date().toISOString(), matched: hit ? hit.rule.name ?? "(unnamed)" : null, ...seen, images, messages, toolSchemas: body.tools });
		if (requests.length > 500) requests.shift();
		log?.(`${body.model} -> ${hit ? hit.rule.name ?? "(unnamed)" : "NO RULE"}${images.length ? ` | ${images.length} pictures` : ""} | ${seen.user.slice(0, 80).replace(/\s+/g, " ")}`);
		if (seen.images && seen.model === "fake-refuses") return { reply: { error: { status: 400, message: "This model does not support image input" } } };
		if (!hit) return { reply: { text: `FAKE MODEL: no rule matched. Last user message: ${seen.user.slice(0, 200)}` } };
		const { rule } = hit, list = rule.replies ?? [rule.reply];
		return { reply: fillIn(list[Math.min(hit.used++, list.length - 1)] ?? { text: "" }, seen.user), delayMs: rule.delayMs };
	}
	const server = http.createServer(async (req, res) => {
		const send = (status, value) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(value)); };
		try {
			const url = new URL(req.url, "http://x").pathname;
			let raw = "";
			for await (const chunk of req.setEncoding("utf8")) raw += chunk;
			const body = raw ? JSON.parse(raw) : {};
			if (url === "/__requests") { if (req.method === "DELETE") requests.length = 0; return send(200, requests); }
			if (url.startsWith("/__images/")) { const data = pictures[Number(url.slice(10))]; if (!data) return send(404, {}); res.writeHead(200, { "content-type": "image/jpeg" }); return res.end(data); }
			if (url === "/__rules" && (req.method === "POST" || req.method === "PUT")) {
				const added = body.rules.map((rule) => ({ rule, used: 0 }));
				active = req.method === "PUT" ? added : [...added, ...active];
				return send(200, { rules: active.length });
			}
			if (req.method === "GET" && url === "/v1/models") return send(200, { object: "list", data: MODELS.map((id) => ({ id, object: "model", owned_by: "fake", ...(sizes ? { context_length: 200000, max_output_tokens: 32000 } : {}), capabilities: id === "fake-blind" ? [] : ["vision"] })) });
			if (req.method !== "POST" || url !== "/v1/chat/completions") return send(404, { error: { message: `Not found: ${req.method} ${url}` } });

			const { reply, delayMs } = answer(body);
			if (delayMs) await new Promise((done) => setTimeout(done, delayMs));
			if (res.destroyed) return;
			if (reply.error) return send(reply.error.status ?? 500, { error: { message: reply.error.message ?? "scripted failure", type: "fake_error" } });
			const text = reply.json !== undefined ? JSON.stringify(reply.json) : reply.text ?? "";
			const wanted = reply.tools ?? (reply.result !== undefined ? [{ tool: "submit_result", args: { result: reply.result } }] : reply.tool ? [{ tool: reply.tool, args: reply.args ?? {} }] : []);
			const id = `chatcmpl-fake-${++calls}`;
			const tool_calls = wanted.map((w, index) => ({ index, id: `call_${calls}_${index}`, type: "function", function: { name: w.tool, arguments: JSON.stringify(w.args ?? {}) } }));
			const finish = tool_calls.length ? "tool_calls" : reply.cut ? "length" : "stop";
			const size = (s) => Math.max(1, Math.ceil(s.length / 4));
			const usage = { prompt_tokens: size(raw), completion_tokens: size(text + JSON.stringify(tool_calls)) };
			usage.total_tokens = usage.prompt_tokens + usage.completion_tokens;
			const base = { id, created: 1, model: body.model };
			if (!body.stream) {
				return send(200, { ...base, object: "chat.completion", usage, choices: [{ index: 0, finish_reason: finish, message: { role: "assistant", content: text || null, ...(tool_calls.length ? { tool_calls: tool_calls.map(({ index: _i, ...call }) => call) } : {}) } }] });
			}
			res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
			const chunk = (delta, finish_reason = null, extra = {}) => res.write(`data: ${JSON.stringify({ ...base, object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason }], ...extra })}\n\n`);
			chunk({ role: "assistant" });
			if (reply.stall) { chunk({ content: text.slice(0, 5) }); return; }
			for (const piece of text.match(/[\s\S]{1,60}/g) ?? []) chunk({ content: piece });
			if (tool_calls.length) chunk({ tool_calls });
			chunk({}, finish, { usage });
			res.end("data: [DONE]\n\n");
		} catch (error) { if (!res.headersSent) send(400, { error: { message: error.message } }); else res.destroy(); }
	});
	await new Promise((ready, failed) => { server.once("error", failed); server.listen(port, "127.0.0.1", ready); });
	const origin = `http://127.0.0.1:${server.address().port}`;
	return {
		/** The base URL for the app's custom endpoint. */
		url: `${origin}/v1`, origin, requests,
		addRules: (more) => { active = [...more.map((rule) => ({ rule, used: 0 })), ...active]; },
		close: () => new Promise((done) => { server.close(() => done()); server.closeAllConnections(); }),
	};
}
export const readRules = (file) => { const value = JSON.parse(fs.readFileSync(file, "utf8")); return Array.isArray(value) ? value : value.rules; };

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	const flag = (name) => { const at = process.argv.indexOf(name); return at === -1 ? undefined : process.argv[at + 1]; };
	const file = flag("--rules") ?? path.join(import.meta.dirname, "fixtures", "rules.json");
	const fake = await startFakeProvider({ port: Number(flag("--port") ?? 0), rules: readRules(file), log: console.log });
	console.log(`[fake-provider] ${fake.url}  rules: ${file}`);
	for (const name of ["SIGINT", "SIGTERM"]) process.once(name, async () => { await fake.close(); process.exit(0); });
}
