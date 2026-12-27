/** What a learner's hands and eyes need, checked in the real app with fake-backend.ts instead of our
 * backend: keys reach every control, text can be read in every theme, wider is never smaller, nothing
 * jumps while a change is planned, large views keep the sliders, voice has no dead end.
 *
 *   LH_PROFILE=<folder of a running dev app> LEARNHARNESS_DIR=<checkout> node tests/frontend/page-checks.mjs [name filter] */
import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { connect } from "../app-client.mjs";

/** Every light theme of the app, and the dark one with the least contrast. */
const themes = ["catppuccin-latte", "rose-pine-dawn", "ivory", "pastel", "nvchad-onedark"];
const only = new RegExp(process.argv[2] ?? "."), here = path.dirname(new URL(import.meta.url).pathname), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fake = (await build({ entryPoints: [path.join(here, "fake-backend.ts")], bundle: true, write: false, format: "iife", target: "es2022" })).outputFiles[0].text;
const mp4 = process.env.MFC_FILM ? fs.readFileSync(process.env.MFC_FILM).toString("base64") : undefined;
const app = connect(process.env.LH_PROFILE);
let chat = (await app.api("GET", "/api/chats")).chats.find((c) => c.title === "Insulina")?.id;
if (!chat) { chat = await app.newSession("Insulina"); await app.say(chat, "Teach me about insulin"); await app.say(chat, "ok"); await app.say(chat, "next"); }
let bad = 0;
const check = (what, ok, fact = "") => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${fact === "" ? "" : `: ${fact}`}`); };

async function open(where, scenario, run, { width = 1440, height = 900, calm = false } = {}) {
	const { page, problems, close } = await app.browser("/", { lang: "pl-PL", width, height });
	try {
		if (calm) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
		await page.evaluateOnNewDocument(`window.__mfcScenario=${JSON.stringify({ lang: "pl", ...(mp4 ? { mp4 } : {}), ...scenario })};${fake}`);
		await page.goto(app.run.url + (where === "panel" ? `/chat/${chat}` : where === "settings" ? "/" : `/plugins/mindsetforest-companion/${where}`), { waitUntil: "load" });
		if (where === "panel") { await page.waitForSelector('[data-id="companion"]'); await page.click('[data-id="companion"]'); await page.waitForSelector(".mfc-panel"); if (!scenario.keepTab) await page.click('[data-tab="board"]'); }
		if (where === "settings") { await wait(1200); await page.evaluate(() => window.dispatchEvent(new CustomEvent("lh:open-plugin-settings", { detail: "mindsetforest-companion" }))); await page.waitForSelector(".mfc-settings"); }
		await wait(900);
		await run(page);
		if (problems.length) check("no errors in the console", false, [...new Set(problems)].join(" | "));
	} finally { await close(); }
}
const tests = {
	async keys() {
		await open("panel", { startWithBoard: true }, async (page) => {
			await page.focus('.mfc-panel [data-tab="board"]');
			const seen = []; let stuck = 0;
			for (let i = 0; i < 40; i++) {
				const now = await page.evaluate(() => { const n = document.activeElement; return n.dataset.id ?? n.dataset.tab ?? n.getAttribute("aria-label") ?? (n.isContentEditable || n.tagName === "TEXTAREA" ? "composer" : n.textContent.trim().slice(0, 30)); });
				if (now === seen.at(-1)) { if (++stuck > 1) break; } else { stuck = 0; seen.push(now); }
				if (now === "speak") break;
				const typing = await page.evaluate(() => document.activeElement.isContentEditable || document.activeElement.tagName === "TEXTAREA");
				await page.keyboard.press(typing ? "Tab" : "ArrowDown"); await wait(30);
			}
			check("down from the first tab reaches the microphone", seen.at(-1) === "speak" && ["keep", "again", "history", "bigger", "full"].every((id) => seen.includes(id)), seen.join(" > "));
			check("the closed settings are walked over", !(await page.$eval(".mfc-more", (n) => n.open)));
		});
	},
	async contrast() {
		const all = await app.api("GET", "/api/settings"), before = (all.settings ?? all)?.appearance ?? {};
		for (const theme of ["default", ...themes]) {
			try { await app.api("PUT", "/api/settings/appearance", { ...before, theme }); } catch (error) { check(`theme ${theme}`, false, error.message.slice(0, 120)); continue; }
			await open("panel", { startWithBoard: true, steps: 2, oldBoards: 4 }, async (page) => {
				for (const tab of ["board", "context", "byproduct"]) {
					await page.click(`[data-tab="${tab}"]`); await wait(300);
					await page.evaluate(() => { for (const d of document.querySelectorAll(".mfc details")) d.open = true; });
					const low = await page.evaluate(() => {
						const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
						const rgba = (value) => { c.clearRect(0, 0, 1, 1); c.fillStyle = "#000"; c.fillStyle = value; c.fillRect(0, 0, 1, 1); const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255]; };
						const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3]));
						const light = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
						const ground = (n) => { const stack = []; for (; n; n = n.parentElement) { const b = rgba(getComputedStyle(n).backgroundColor); if (b[3] > 0) stack.push(b); if (b[3] === 1) break; } return stack.reduceRight((under, top) => over(top, under), [255, 255, 255]); };
						const found = [];
						for (const root of document.querySelectorAll(".mfc")) for (const n of root.querySelectorAll("*")) {
							const text = [...n.childNodes].filter((x) => x.nodeType === 3).map((x) => x.textContent.trim()).join("");
							if (!text || !n.checkVisibility?.({ opacityProperty: true }) || n.closest(".mfc-screen, .mfc-mic-host, :disabled, svg, option, .mfc-param-row button")) continue;
							const style = getComputedStyle(n), under = ground(n), a = light(over(rgba(style.color), under)), b = light(under), ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
							if (ratio < 4.5 || parseFloat(style.fontSize) < 12 && !n.closest("[data-testid]") && n.closest("[class*=mfc-]") === n) found.push(`${text.slice(0, 24)} ${ratio.toFixed(2)} ${style.fontSize}`);
						}
						return [...new Set(found)];
					});
					check(`${theme}, ${tab}: every text at least 4.5:1 and 12 px`, !low.length, low.slice(0, 6).join(" | "));
				}
			});
		}
		await app.api("PUT", "/api/settings/appearance", { ...before, theme: before.theme ?? "default" }).catch(() => {});
	},
	async width() {
		await open("board", { startWithBoard: true }, async (page) => {
			const sizes = [];
			for (let width = 620; width <= 1700; width += 40) { await page.setViewport({ width, height: 1400 }); await wait(60); sizes.push(await page.$eval(".mfc-screen", (n) => [n.closest(".mfc-board").clientWidth, n.clientWidth])); }
			const smaller = sizes.filter(([place, picture], i) => i && place > sizes[i - 1][0] && picture < sizes[i - 1][1] - 1);
			check("wider never makes the picture smaller", !smaller.length, sizes.filter((_, i) => i % 5 === 0).map((s) => s.join("->")).join(", "));
		});
		await open("panel", { startWithBoard: true }, async (page) => {
			const views = async () => page.evaluate(() => [document.querySelector(".mfc-screen").clientWidth, document.querySelector(".mfc-screen").dataset.view, window.__mfc.calls.filter((c) => c.op === "board.still").at(-1)?.input.view]);
			const small = await views(), edge = await page.$eval(".mfc-panel", (n) => n.getBoundingClientRect().left);
			await page.mouse.move(edge - 1, 400); await page.mouse.down(); await page.mouse.move(edge - 380, 400, { steps: 8 }); await page.mouse.up(); await wait(700);
			const large = await views();
			check("a narrow panel asks for the compact picture, a wide one for the wide", small[1] === "compact" && small[2] === "compact" && large[1] === "wide" && large[2] === "wide", `${small.join(" ")} / ${large.join(" ")}`);
		});
	},
	async change() {
		await open("panel", { startWithBoard: true, speed: { plan: 2500, still: 50, film: 100, frame: 45 } }, async (page) => {
			const place = () => page.evaluate(() => Object.fromEntries([".mfc-screen", ".mfc-front", ".mfc-words"].map((s) => [s, Math.round(document.querySelector(s).getBoundingClientRect().top)])));
			const before = await place();
			await page.click(".mfc-composer-shell [contenteditable], .mfc-composer-shell textarea"); await page.keyboard.type("a gdyby później"); await page.keyboard.press("Enter"); await wait(900);
			const during = await place(), alive = await page.$$eval(".mfc-front input[type=range]", (all) => all.length && all.every((n) => !n.disabled && !n.closest("[inert]")));
			check("while a change is planned the picture, sliders and words stay where they are", JSON.stringify(before) === JSON.stringify(during) && alive, JSON.stringify(during));
			await wait(2500);
			check("then it can be taken back and compared", await page.$eval('[data-id="back"]', (n) => !n.hidden) && await page.$eval('[data-id="compare"]', (n) => !n.hidden));
			await page.click(".mfc-composer-shell [contenteditable], .mfc-composer-shell textarea"); await page.keyboard.type("cofnij"); await page.keyboard.press("Enter"); await wait(500);
			const calls = await page.evaluate(() => window.__mfc.calls.map((c) => c.op));
			check('"cofnij" goes back and asks no model', calls.includes("board.back") && calls.filter((c) => c === "board.ask").length === 1);
			await page.keyboard.type("wolniej"); await page.keyboard.press("Enter"); await wait(300);
			check('"wolniej" slows the film, not the subject', await page.$eval(".mfc-film", (n) => n.playbackRate) === 0.5 && (await page.evaluate(() => window.__mfc.calls.filter((c) => c.op === "board.ask").length)) === 1);
		});
	},
	async large() {
		await open("panel", { startWithBoard: true }, async (page) => {
			await page.click('[data-id="bigger"]'); await wait(1200);
			const w = await page.evaluate(() => { const root = document.querySelector(".mfc-window"), s = root.querySelector(".mfc-screen"); return { width: Math.round(root.getBoundingClientRect().width), view: s.dataset.view, sliders: root.querySelectorAll(".mfc-front input[type=range]").length, speak: !!root.querySelector('[data-id="speak"]'), play: !!root.querySelector('[data-id="play"]'), lesson: !document.querySelector("main")?.closest("[inert]"), panel: document.querySelector(".mfc-panel .mfc-away").innerText, fits: root.scrollHeight <= root.clientHeight + 1 }; });
			check("the window is larger than the panel, has sliders, transport and microphone, and leaves the lesson usable", w.width > 600 && w.view === "wide" && w.sliders === 2 && w.speak && w.play && w.lesson && w.fits, JSON.stringify(w));
			await page.click("[data-floating-window-close]"); await wait(400);
			check("closed, the board is back in the panel", !(await page.$(".mfc-window")) && await page.$eval(".mfc-panel .mfc-screen", (n) => n.clientWidth > 300));
			await page.click('[data-id="full"]'); await wait(600);
			const f = await page.evaluate(() => { const n = document.fullscreenElement; return { sliders: n?.querySelectorAll(".mfc-front input[type=range]").length, play: !!n?.querySelector('[data-id="play"]'), speak: !!n?.querySelector('[data-id="speak"]') }; });
			check("full screen keeps sliders, transport and microphone", f.sliders === 2 && f.play && f.speak, JSON.stringify(f));
			await page.evaluate(() => document.exitFullscreen()); await wait(400);
			check("and gives the line back", await page.$eval(".mfc-board-panel > .mfc-dock", (n) => n.getClientRects().length > 0));
		});
	},
	async voice() {
		await open("panel", {}, async (page) => {
			await page.click('[data-id="speak"]'); await page.waitForSelector("[data-voice]", { timeout: 5000 });
			const words = await page.$eval("[data-voice]", (n) => n.innerText);
			check("without an engine the board explains in Polish what to do", /włącz dyktowanie/.test(words) && /Parakeet/.test(words) && !/Choose a dictation/.test(words));
			await page.click('[data-id="voice-settings"]'); await wait(700);
			check("and its button opens the right place in the app", await page.evaluate(() => !!document.querySelector('[data-testid="dictation-engine"]')?.getClientRects().length));
		});
	},
	async finds() {
		await open("panel", { keepTab: true }, async (page) => check("the number in the top bar opens the finds", await page.$eval(".mfc-panel .mfc-tab[aria-selected=true]", (n) => n.dataset.tab) === "byproduct"));
	},
	async calm() {
		if (!mp4) return;
		await open("panel", { speed: { plan: 50, still: 50, film: 50, frame: 45 } }, async (page) => {
			await page.click(".mfc-example"); await wait(1200);
			const s = await page.evaluate(() => ({ film: document.querySelector(".mfc-film").hidden, says: document.querySelector(".mfc-begin").innerText, shown: !document.querySelector(".mfc-begin").hidden }));
			check("with animations off the film waits and says why", s.film && s.shown && /wyłączone/.test(s.says), s.says.replace(/\n/g, " "));
			await page.click(".mfc-begin"); await wait(300);
			check("one click plays it", await page.$eval(".mfc-film", (n) => !n.hidden && n.currentTime > 0));
		}, { calm: true });
	},
	async forest() {
		await open("settings", {}, async (page) => {
			await page.click('[data-field="key"]'); await page.keyboard.type(`mfa_${"9".repeat(48)}`); await page.click('[data-id="connect"]'); await wait(300);
			const s = await page.evaluate(() => ({ focus: document.activeElement.dataset.field, sent: window.__mfc.calls.some((c) => c.op === "forest.saveKey"), text: document.querySelector('[data-field="key"]').closest(".mfc-section").innerText }));
			check("without an address the form asks for it instead of failing", s.focus === "endpoint" && !s.sent && /Brakuje adresu/.test(s.text));
		});
	},
};
for (const [name, run] of Object.entries(tests)) if (only.test(name)) { try { await run(); } catch (error) { check(name, false, error.message); } }
console.log(bad ? `\n${bad} failed` : "\nall passed"); process.exit(bad ? 1 : 0);
