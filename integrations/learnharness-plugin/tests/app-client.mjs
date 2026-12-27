/** Drive an app started by scripts/dev-app.mjs. Used by checks in the real app, not by npm test.
 *
 *   import { connect } from "./app-client.mjs";
 *   const app = connect(process.env.LH_PROFILE);
 *   await app.op("settings.get");                       // our ops; a Problem throws ProblemError
 *   const chat = await app.newSession("Insulin");
 *   await app.say(chat, "Teach me about insulin");       // waits until every turn has settled
 *   await app.requests();                               // exact prompts the fake model received
 *   const { page, close } = await app.browser(`/chat/${chat}`);   // needs Chrome */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { ProblemError } from "../src/shared/problem.ts";
import { chromePath } from "./platform.mjs";

const { id } = JSON.parse(fs.readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Press what `selector` finds. While a page loads, the app may rebuild a button between finding and pressing it. Then nothing was
 * pressed, so it is looked for again, as a person would. A button that never holds still, and every other error, is a failure. */
export async function press(page, selector, limit = 5000) {
	for (const end = Date.now() + limit; ; await wait(100)) {
		try {
			await page.$eval(selector, (n) => n.scrollIntoView({ block: "center" }));
			return await page.click(selector);
		} catch (error) {
			if (Date.now() > end || !/not clickable or not an Element|detached|failed to find element|No element found/i.test(error.message)) throw error;
		}
	}
}

export function connect(profile) {
	const run = JSON.parse(fs.readFileSync(path.join(profile, "run.json"), "utf8"));
	// One connection per call: the server closes an idle one after a few seconds, and a call that is just then on its way is lost.
	async function api(method, where, body) {
		const res = await fetch(run.url + where, { method, headers: { origin: run.url, "content-type": "application/json", connection: "close" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
		const value = await res.json();
		if (!res.ok) throw new Error(`${method} ${where}: ${res.status} ${JSON.stringify(value)}`);
		return value;
	}
	const chatRow = async (chat) => (await api("GET", "/api/chats")).chats.find((c) => c.id === chat);
	return {
		run, api,
		async op(operation, input = {}) {
			const { result } = await api("POST", `/api/plugins/${id}/call`, { operation, input });
			if (!result.ok) throw new ProblemError(result.problem);
			return result.value;
		},
		newSession: async (title, kind) => (await api("POST", "/api/chats", { title, ...(kind ? { kind } : {}) })).id,
		/** Quiet for `quiet` ms: the hand-over from prober to teacher starts a second turn by itself. */
		async say(chat, text, { timeout = 60_000, quiet = 1500 } = {}) {
			await api("POST", "/api/chat", { chatId: chat, input: { type: "text", text } });
			const end = Date.now() + timeout;
			for (let calmSince = Date.now(); Date.now() - calmSince < quiet; await wait(100)) {
				if (Date.now() > end) throw new Error("the session did not settle");
				if ((await chatRow(chat))?.busy) calmSince = Date.now();
			}
			return chatRow(chat);
		},
		messages: (chat) => JSON.parse(fs.readFileSync(path.join(run.data, "chats", `${chat}.json`), "utf8")).messages,
		plugin: async () => (await api("GET", "/api/plugins")).plugins.find((p) => p.id === id),
		enable: (enabled) => api("PUT", `/api/plugins/${id}`, { enabled }),
		requests: async () => (await fetch(`${run.provider}/__requests`)).json(),
		forget: async () => { await fetch(`${run.provider}/__requests`, { method: "DELETE" }); },
		/** A picture the model was sent, by `at` of requests()[n].images[m]. */
		image: async (at) => Buffer.from(await (await fetch(`${run.provider}/__images/${at}`)).arrayBuffer()),
		/** New rules come before the ones already there. */
		rules: async (rules) => { await fetch(`${run.provider}/__rules`, { method: "POST", body: JSON.stringify({ rules }) }); },
		async browser(where = "/", { width = 1400, height = 900, lang = "en-US" } = {}) {
			const puppeteer = createRequire(path.join(process.env.LEARNHARNESS_DIR ?? "", "package.json"))("puppeteer-core");
			const chrome = await puppeteer.launch({ executablePath: chromePath(), args: ["--no-sandbox", `--lang=${lang}`, `--accept-lang=${lang}`], defaultViewport: { width, height } });
			const page = await chrome.newPage(), problems = [];
			page.on("pageerror", (e) => problems.push(`error: ${e.message}`));
			page.on("console", (m) => { if (m.type() === "error") problems.push(`console: ${m.text()}`); });
			// Windows servers have animations switched off, and then a film rightly waits for the play button.
			await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);
			await page.goto(run.url + where, { waitUntil: "load" });
			return { page, problems, close: () => chrome.close() };
		},
	};
}
