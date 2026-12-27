/** Pictures of every state of the interface, in the real app, with fake-backend.ts instead of our
 * backend. Needs a running dev app (scripts/dev-app.mjs start) and Chrome.
 *
 *   LH_PROFILE=<folder> LEARNHARNESS_DIR=<checkout> node tests/frontend/shots.mjs <out folder> [name filter]
 *        [--theme light] [--width 352] [--lang en] [--size 1440x900]
 * Prints console and page errors of each scene; a scene with any fails the run. */
import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { connect } from "../app-client.mjs";

const [out, only = ""] = process.argv.slice(2).filter((a, i, all) => !a.startsWith("--") && !all[i - 1]?.startsWith("--"));
const flag = (name, or) => { const at = process.argv.indexOf(`--${name}`); return at === -1 ? or : process.argv[at + 1]; };
const theme = flag("theme", "default"), lang = flag("lang", "pl"), panelWidth = Number(flag("width", 0)), [W, H] = flag("size", "1440x900").split("x").map(Number);
const here = path.dirname(new URL(import.meta.url).pathname);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(out, { recursive: true });

const fake = (await build({ entryPoints: [path.join(here, "fake-backend.ts")], bundle: true, write: false, format: "iife", target: "es2022" })).outputFiles[0].text;
const film = process.env.MFC_FILM ? fs.readFileSync(process.env.MFC_FILM).toString("base64") : undefined;
const app = connect(process.env.LH_PROFILE);
const chats = (await app.api("GET", "/api/chats")).chats;
let chat = chats.find((c) => c.title === "Insulina")?.id;
if (!chat) { chat = await app.newSession("Insulina"); await app.say(chat, "Teach me about insulin"); await app.say(chat, "ok"); await app.say(chat, "next"); }
{ const all = await app.api("GET", "/api/settings"); await app.api("PUT", "/api/settings/appearance", { ...(all.settings ?? all).appearance, theme }).catch((e) => console.log("theme:", e.message.slice(0, 200))); }

const tab = (name) => async (page) => { await page.click(`[data-tab="${name}"]`); await wait(300); };
const type = (text) => async (page) => { await page.click('.mfc-composer-shell [contenteditable], .mfc-composer-shell textarea'); await page.keyboard.type(text); await page.keyboard.press("Enter"); };
const pause = (ms) => () => wait(ms);
const click = (selector) => async (page) => { await page.waitForSelector(selector, { timeout: 5000 }); await page.click(selector); await wait(250); };
const drag = (n, settle) => async (page) => {
	const box = await (await page.$$('.mfc-controls input[type="range"]'))[n].boundingBox();
	await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2); await page.mouse.down();
	for (let i = 0; i <= 20; i++) { await page.mouse.move(box.x + box.width * (0.5 + i * 0.02), box.y + box.height / 2); await wait(16); }
	if (settle) { await page.mouse.up(); await wait(settle); }
};
const bottom = (selector) => async (page) => { await page.$eval(selector, (n) => { n.scrollTop = n.scrollHeight; }); await wait(150); };
const long = { plan: 60_000, still: 350, film: 60_000, frame: 45 };

/** where: "panel" (beside a lesson), "home" (own page), "settings". */
const scenes = {
	"board-empty": { where: "panel", s: {} },
	"board-thinking": { where: "panel", s: { speed: long }, do: [type("jak działa insulina"), pause(400)] },
	"board-first-frame": { where: "panel", s: { speed: { ...long, plan: 50 } }, do: [type("jak działa insulina"), pause(900)] },
	"board-ready": { where: "panel", s: {}, do: [type("jak działa insulina"), pause(3200)] },
	"board-ready-low": { where: "panel", s: { startWithBoard: true }, do: [pause(600), bottom(".mfc-board-scroll")] },
	"board-words-open": { where: "panel", s: { startWithBoard: true }, do: [pause(400), click(".mfc-controls summary"), bottom(".mfc-board-scroll")] },
	"board-chain": { where: "panel", s: { startWithBoard: true, steps: 3 }, do: [pause(500), click(".mfc-step:nth-child(2)"), pause(600)] },
	"board-drag": { where: "panel", s: { startWithBoard: true }, do: [pause(400), drag(1, 0)] },
	"board-after-drag": { where: "panel", s: { startWithBoard: true }, do: [pause(400), drag(1, 700)] },
	"board-making-box": { where: "panel", s: { startWithBoard: true, fit: "stretch", author: "repairing" }, do: [pause(400)] },
	"board-stopgap": { where: "panel", s: { startWithBoard: true, words: true, author: "writing" }, do: [pause(400)] },
	"board-box-ready": { where: "panel", s: { startWithBoard: true, fit: "none", author: "ready" }, do: [pause(400)] },
	"board-box-failed": { where: "panel", s: { startWithBoard: true, fit: "none", author: "failed" }, do: [pause(400)] },
	"board-stretch": { where: "panel", s: { startWithBoard: true, fit: "stretch" }, do: [pause(400)] },
	"board-changing": { where: "panel", s: { startWithBoard: true, thinksFor: 7 }, do: [pause(400)] },
	"board-changing-long": { where: "panel", s: { startWithBoard: true, thinksFor: 31 }, do: [pause(400)] },
	"board-change-failed": { where: "panel", s: { startWithBoard: true, changeFailed: true }, do: [pause(400), click(".mfc-failed-ask summary")] },
	"board-undo": { where: "panel", s: { startWithBoard: true }, do: [pause(400), type("a gdyby trzustka spóźniała się bardziej"), pause(2600)] },
	"board-compare-wide": { where: "panel", s: { startWithBoard: true }, do: [pause(400), type("a gdyby trzustka spóźniała się bardziej"), pause(2600), click('[data-id="compare"]'), click('[data-id="bigger"]'), pause(700)] },
	"board-compare": { where: "panel", s: { startWithBoard: true }, do: [pause(400), type("a gdyby trzustka spóźniała się bardziej"), pause(2600), click('[data-id="compare"]'), pause(300)] },
	"board-tutor-drew": { where: "panel", s: { startWithBoard: true, tutorDrew: true }, do: [pause(500)] },
	"board-history": { where: "panel", s: { startWithBoard: true, oldBoards: 30 }, do: [pause(400), click('[data-id="history"]'), pause(900)] },
	"board-history-search": { where: "panel", s: { startWithBoard: true, oldBoards: 30 }, do: [pause(400), click('[data-id="history"]'), pause(200), async (page) => { await page.keyboard.type("ruletk"); }, pause(700)] },
	"board-wide": { where: "panel", s: { startWithBoard: true }, do: [pause(400), click('[data-id="bigger"]'), pause(1200)] },
	"board-corrected": { where: "panel", s: { startWithBoard: true, corrects: 300 }, do: [pause(1400)] },
	"board-full": { where: "panel", s: { startWithBoard: true }, do: [pause(400), click('[data-id="full"]'), pause(700)] },
	"board-voice-setup": { where: "panel", s: { startWithBoard: true }, do: [pause(400), click('[data-id="speak"]'), pause(900)] },
	"board-slow": { where: "panel", s: { startWithBoard: true }, do: [pause(400), type("wolniej"), pause(300)] },
	"board-no-model": { where: "panel", s: { noModel: true }, do: [type("jak działa insulina"), pause(500)] },
	"board-failed": { where: "panel", s: { boardFails: { code: "bad-plan", message: "Model nie zaproponował obrazu, który da się narysować.", fix: "Spróbuj powiedzieć to innymi słowami." }, speed: { plan: 100, still: 1, film: 1, frame: 1 } }, do: [type("jak działa insulina"), pause(500)] },
	"board-dead": { where: "panel", s: { dead: "all" }, do: [pause(300)] },
	"setup-missing": { where: "panel", s: { setup: "missing" } },
	"setup-installing": { where: "panel", s: { setup: "installing" }, do: [click(".mfc-setup summary")] },
	"setup-failed": { where: "panel", s: { setup: "failed" } },
	"setup-no-opengl": { where: "panel", s: { setup: "failed", offerGl: true } },
	"context-empty": { where: "panel", s: { packs: "none" }, do: [tab("context")] },
	"context-editor": { where: "panel", s: { packs: "none" }, do: [tab("context"), click('[data-id="new-pack"]')] },
	"context-editor-source": { where: "panel", s: { packs: "on" }, do: [tab("context"), click(".mfc-pack .mfc-icon-only"), click('[data-id="check-folder"]'), pause(200), bottom(".mfc-page-context")] },
	"context-on": { where: "panel", s: {}, do: [tab("context")] },
	"context-on-low": { where: "panel", s: {}, do: [tab("context"), bottom(".mfc-page-context")] },
	"context-digest": { where: "panel", s: { briefing: "none" }, do: [tab("context"), click(".mfc-pack summary")] },
	"context-nothing": { where: "panel", s: { emptyBriefing: true }, do: [tab("context")] },
	"context-off": { where: "panel", s: { packs: "off", briefing: "none" }, do: [tab("context")] },
	"context-making": { where: "panel", s: { packs: "making", briefing: "making" }, do: [tab("context")] },
	"context-failed": { where: "panel", s: { packs: "failed", briefing: "failed" }, do: [tab("context")] },
	"count-opens-finds": { where: "panel", s: {} },
	"byproduct-off": { where: "panel", s: { wishes: false, finds: 0 }, do: [tab("byproduct")] },
	"byproduct-empty": { where: "panel", s: { finds: 0 }, do: [tab("byproduct")] },
	"byproduct-list": { where: "panel", s: {}, do: [tab("byproduct")] },
	"byproduct-low": { where: "panel", s: {}, do: [tab("byproduct"), bottom(".mfc-page-byproduct")] },
	"byproduct-held": { where: "panel", s: {}, do: [tab("byproduct"), async (page) => { await page.evaluate(() => window.__mfc.addFind()); }, pause(300)] },
	"byproduct-dismissed": { where: "panel", s: {}, do: [tab("byproduct"), async (page) => { const all = await page.$$(".mfc-find:first-of-type .mfc-find-end button"); await all[3].click(); }, pause(300)] },
	"byproduct-choose-vault": { where: "panel", s: { noVault: true }, do: [tab("byproduct"), async (page) => { const all = await page.$$(".mfc-find-end button"); await all[2].click(); await wait(200); await page.evaluate(() => [...document.querySelectorAll("button, [role=menuitem]")].find((n) => n.textContent.trim() === "Obsidian")?.click()); }, pause(300)] },
	"byproduct-save": { where: "panel", s: {}, do: [tab("byproduct"), async (page) => { const all = await page.$$(".mfc-find-end button"); await all[2].click(); }, pause(300)] },
	"home-empty": { where: "home", s: {}, do: [pause(900)] },
	"home-board": { where: "home", s: { startWithBoard: true, steps: 2 }, do: [pause(900)] },
	"home-context": { where: "context", s: {}, do: [pause(300)] },
	"home-failed": { where: "home", s: { startWithBoard: true, failedAsk: "now" }, do: [pause(600)] },
	"home-setup": { where: "home", s: { setup: "missing", emptyLibrary: true }, do: [pause(300)] },
	"home-graph": { where: "home", s: {}, do: [pause(200), tab("graph")] },
	"home-graph-chosen": { where: "home", s: {}, do: [pause(200), tab("graph"), click('[data-node="c0"]'), async (page) => { await page.$eval(".mfc-graph", (n) => n.scrollIntoView()); }] },
	"home-graph-empty": { where: "home", s: { emptyLibrary: true }, do: [pause(200), tab("graph")] },
	"home-earlier": { where: "home", s: {}, do: [pause(200), tab("earlier")] },
	"home-panel": { where: "home", s: {}, do: [pause(300), click('[data-id="companion"]'), pause(500), tab("byproduct")] },
	"settings-top": { where: "settings", s: {} },
	"settings-setup": { where: "settings", s: { setup: "installing" } },
	"settings-forest": { where: "settings", s: { forest: "key" }, do: [async (page) => { await page.evaluate(() => document.querySelectorAll(".mfc-section")[2].scrollIntoView()); }, pause(200)] },
	"settings-forest-bad": { where: "settings", s: { forest: "bad" }, do: [async (page) => { await page.evaluate(() => document.querySelectorAll(".mfc-section")[2].scrollIntoView()); }, pause(200)] },
	"settings-forest-new": { where: "settings", s: {}, do: [async (page) => { await page.evaluate(() => document.querySelectorAll(".mfc-section")[1].scrollIntoView()); }, pause(300), click('[data-field="key"]'), async (page) => { await page.keyboard.type("mfa_x"); }, click('[data-id="connect"]')] },
	"settings-model-note": { where: "settings", s: { smallContext: true }, do: [async (page) => { await page.evaluate(() => document.querySelectorAll(".mfc-section")[5].scrollIntoView()); }, pause(300)] },
	"settings-low": { where: "settings", s: {}, do: [async (page) => { await page.evaluate(() => document.querySelectorAll(".mfc-section")[5].scrollIntoView()); }, pause(300)] },
};

let bad = 0;
for (const [name, scene] of Object.entries(scenes)) {
	if (only && !new RegExp(only).test(name)) continue;
	const { page, problems, close } = await app.browser("/", { lang: lang === "pl" ? "pl-PL" : "en-US", width: W, height: H });
	try {
		await page.evaluateOnNewDocument(`window.__mfcScenario=${JSON.stringify({ lang, ...(film ? { mp4: film } : {}), ...scene.s })};${fake}`);
		await page.goto(app.run.url + (scene.where === "home" || scene.where === "context" ? `/plugins/mindsetforest-companion/${scene.where === "home" ? "board" : "context"}` : scene.where === "panel" ? `/chat/${chat}` : "/"), { waitUntil: "load" });
		if (scene.where === "panel") { await page.waitForSelector('[data-id="companion"]', { timeout: 15000 }); await page.click('[data-id="companion"]'); await page.waitForSelector(".mfc-panel", { timeout: 5000 }); if (!name.startsWith("count")) await tab("board")(page); }
		else if (scene.where === "home" || scene.where === "context") await page.waitForSelector(scene.where === "home" ? ".mfc-home" : ".mfc-context-page", { timeout: 15000 });
		else { await wait(1200); await page.evaluate(() => window.dispatchEvent(new CustomEvent("lh:open-plugin-settings", { detail: "mindsetforest-companion" }))); await page.waitForSelector(".mfc-settings", { timeout: 8000 }); }
		await wait(600);
		if (panelWidth && scene.where === "panel") {
			const edge = await page.$eval(".mfc-panel", (n) => n.getBoundingClientRect().left);
			await page.mouse.move(edge - 1, 400); await page.mouse.down(); await page.mouse.move(W - panelWidth, 400, { steps: 5 }); await page.mouse.up(); await wait(200);
		}
		for (const act of scene.do ?? []) await act(page);
		const overflow = await page.evaluate(() => [...document.querySelectorAll(".mfc")].flatMap((root) => [...root.querySelectorAll("*")].filter((n) => n.getClientRects().length && !n.closest(".mfc-mic-host") && !n.closest("svg") && n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflowX === "visible" && n.clientWidth > 0).map((n) => `${n.tagName}.${n.className} ${n.scrollWidth}>${n.clientWidth}`)).slice(0, 5));
		if (overflow.length) console.log(`  ${name} overflow: ${overflow.join(" | ")}`);
	} catch (error) { problems.push(`scene: ${error.message}`); }
	await page.screenshot({ path: path.join(out, `${name}.png`) });
	const real = problems.filter((p) => !(scene.s.dead && /500|did not answer/.test(p)));
	console.log(`${real.length ? "BAD" : "ok "} ${name}${real.length ? `\n    ${[...new Set(real)].join("\n    ")}` : ""}`); if (real.length) bad++;
	await close();
}
process.exitCode = bad ? 1 : 0;
