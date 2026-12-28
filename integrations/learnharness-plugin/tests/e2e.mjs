/** The whole plugin as one thing, in the real LearnHarness: the packed ZIP is installed into a
 * throw-away profile and driven through the real interface in Chrome, with the real manim engine
 * and a scripted model (tests/e2e/model.mjs). What pictures that model was sent is kept beside the screenshots (sent-*.jpg). Prints one line per objective of DESIGN.md.
 *
 *   LEARNHARNESS_DIR=<built checkout> node tests/e2e.mjs [--profile <new folder>] [--port 3141]
 *        [--shots <folder>] [--python <interpreter with manimgl>] [--no-install] [--quick] [--personal]
 *
 * --python      use this engine for most of the walk. The private one is still installed once, by the button.
 * --no-install  skip that installation (needs --python, and O15 then counts as not checked).
 * --quick       time 6 boxes instead of all.
 * --personal    the ZIP with the extra packs of engine/packs, whose boxes and credits are then walked too.
 * Needs: Chrome (CHROME_PATH), network for the installation. Six to nine minutes; five with --quick.
 * MFC_TEST_OPENGL=<folder of DLLs>  this machine has no OpenGL 3.3: check what the learner is told, then lend one. */
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { allWords } from "../src/frontend/i18n.ts";
import { connect, press } from "./app-client.mjs";
import { ASKS, BECOMING, BOX_SAY, CORRECTED, DNA_CONCEPT, DNA_FACT, FACTS, FINDS, GOAL, READING, rules, SECRET_LINE, SIDES_SAY, VAULT } from "./e2e/model.mjs";
import { DEMO_NOTES } from "./fixtures/forest-notes.ts";
import { startMockForest } from "./mock-forest.ts";
import { engines, envPython, files, lendOpenGL, megabytes } from "./platform.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const flag = (name) => { const at = process.argv.indexOf(`--${name}`); return at === -1 ? undefined : process.argv[at + 1]; };
const has = (name) => process.argv.includes(`--${name}`);
const upstream = process.env.LEARNHARNESS_DIR;
if (!upstream) { console.error("Set LEARNHARNESS_DIR to a built LearnHarness checkout."); process.exit(2); }
if (has("no-install") && !flag("python")) { console.error("--no-install needs --python."); process.exit(2); }
const profile = path.resolve(flag("profile") ?? fs.mkdtempSync(path.join(os.tmpdir(), "mfc-e2e-")));
const shots = path.resolve(flag("shots") ?? path.join(profile, "shots"));
fs.mkdirSync(profile, { recursive: true }); fs.mkdirSync(shots, { recursive: true });
const { id, version } = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const zip = path.join(root, "release", `${id}-${version}${has("personal") ? "-personal" : ""}.zip`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const began = Date.now();

// ------------------------------------------------------------------ the score
const TITLES = {
	O1: "installs like any plugin", O2: "context changes teaching", O3: "useful at once", O4: "analogies are grounded", O5: "byproduct never interrupts",
	O6: "byproduct is worth reading", O7: "talk to picture", O8: "live sliders", O9: "thinks in boxes", O10: "the library grows", O11: "generated code is fenced",
	O12: "graph of understanding", O13: "archive questions", O14: "honest failure", O15: "setup without a terminal", O16: "Polish and English",
	O17: "readable where it is shown", O18: "the picture is true", O19: "nothing is lost",
};
const score = Object.fromEntries(Object.keys(TITLES).map((o) => [o, { checks: 0, failed: [], facts: [] }]));
function check(objective, what, ok, fact) {
	const o = score[objective];
	o.checks++;
	if (!ok) o.failed.push(`${what}${fact === undefined ? "" : ` (${fact})`}`);
	console.log(`  ${ok ? "ok  " : "FAIL"} ${objective} ${what}${fact === undefined ? "" : `: ${fact}`}`);
	return ok;
}
const note = (objective, text) => { score[objective].facts.push(text); console.log(`       ${objective} ${text}`); };
/** One chapter that breaks must not hide what the others would have shown. */
async function chapter(name, objectives, run) {
	console.log(`\n${name}  [${Math.round((Date.now() - began) / 1000)} s]`);
	try { await run(); } catch (error) {
		for (const o of objectives) { score[o].checks++; score[o].failed.push(`"${name}" broke off: ${error.message}${error.cause ? ` (${error.cause.message})` : ""}`); }
		console.log(`  FAIL ${objectives.join(" ")} broke off: ${error.stack}`);
		if (page) await page.screenshot({ path: path.join(shots, `broken-${name.replace(/\W+/g, "-")}.png`) }).catch(() => {});
	}
}
const quantile = (all, q) => [...all].sort((a, b) => a - b)[Math.min(all.length - 1, Math.floor(all.length * q))];
async function until(what, test, ms = 15_000, every = 50) {
	for (const end = Date.now() + ms; ;) {
		const value = await test();
		if (value) return value;
		if (Date.now() > end) throw new Error(`waited ${ms / 1000} s for: ${what}`);
		await wait(every);
	}
}

// ------------------------------------------------------------------ the app
const script = path.join(root, "scripts/dev-app.mjs");
/** Not a synchronous call: this process has to notice that the app it started has ended. */
const devApp = (command) => new Promise((done, failed) => {
	const child = spawn(process.execPath, [script, command, "--profile", profile], { stdio: ["ignore", "pipe", "pipe"] });
	let said = "";
	for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (d) => { said += d; });
	child.once("close", (code) => code === 0 ? done(said) : failed(new Error(said.trim())));
});
/** Python processes of this profile's engine, whoever their parent is now. */
const pythons = () => engines(path.join(profile, "data"));

let app, chrome, page, forest, pageProblems = [];
const allProblems = [];
const T = (key, lang = "pl") => allWords[key][lang];
async function openPage(where, lang = "pl-PL", size = { width: 1400, height: 900 }) {
	await chrome?.close().catch(() => {});
	allProblems.push(...pageProblems);
	const opened = await app.browser(where, { lang, ...size });
	({ page } = opened); chrome = opened; pageProblems = opened.problems;
	return page;
}
const seen = new Set();
/** A picture for people, and a check that no sentence of ours is in the other language. */
async function shot(name, lang = "pl") {
	await page.screenshot({ path: path.join(shots, `${name}.png`) });
	const text = await page.evaluate(() => [...document.querySelectorAll(".mfc")].map((n) => n.innerText).join("\n"));
	const other = lang === "pl" ? "en" : "pl";
	const wrong = Object.entries(allWords).filter(([, w]) => w[other] !== w[lang] && w[other].length > 9 && !w[other].includes("{") && text.includes(w[other]) && !w[lang].includes(w[other])).map(([key]) => key);
	seen.add(`${lang}/${name}`);
	if (wrong.length) check("O16", `${name}: only ${lang} words`, false, wrong.join(", "));
	const raw = /\{\w+\}|undefined|\[object |NaN/.exec(text);
	if (raw) check("O16", `${name}: no unfilled text`, false, raw[0]);
}
const visible = (selector) => page.waitForFunction((s) => { const n = document.querySelector(s); return !!n && n.getClientRects().length > 0; }, { timeout: 15_000 }, selector);
async function click(selector) { await visible(selector); await press(page, selector); }
/** The host's own buttons have no ids of ours. */
async function clickText(text, scope = "body") {
	const found = await until(`a button "${text}"`, async () => {
		const handle = await page.evaluateHandle((t, s) => [...document.querySelectorAll(`:is(${s}) :is(button, a, [role=menuitem], [role=switch])`)].find((n) => n.getClientRects().length && (n.ariaLabel || n.textContent).trim().includes(t)), text, scope);
		return handle.asElement();
	});
	await found.evaluate((n) => n.scrollIntoView({ block: "center" })); await found.click();
}
/** On a slow machine the button is there before the page listens to it: press until the dialog opens. */
async function hostSettings() {
	const open = () => page.evaluate(() => [...document.querySelectorAll("button")].some((n) => n.getClientRects().length && n.textContent.trim() === "Community plugins"));
	await until("the app's settings to open", async () => { if (await open()) return true; await clickText("Settings"); await wait(700); return open(); }, 30_000);
}
async function openPanel(tab) {
	await visible('[data-id="companion"]');
	if (!(await page.$(".mfc-panel"))) await click('[data-id="companion"]');
	await visible(".mfc-panel");
	await click(`.mfc-panel [data-tab="${tab}"]`);
	await wait(250);
}
const PANEL = ".mfc-page-board";
/** Marks when the first new picture is painted and when the film moves, seen from inside the page. */
const watchStage = (scope) => page.evaluate((s) => {
	const own = document.querySelector(s), still = own.querySelector(".mfc-still"), film = own.querySelector(".mfc-film"), before = [still.src, film.src], start = performance.now(), marks = (window.mfcMarks = {});
	(function look() {
		if (!marks.still && !still.hidden && still.src && still.src !== before[0] && still.complete && still.naturalWidth > 100) marks.still = Math.round(performance.now() - start);
		if (!marks.film && !film.hidden && film.src !== before[1] && film.currentTime > 0.05) marks.film = Math.round(performance.now() - start);
		if (!marks.film && performance.now() - start < 60_000) requestAnimationFrame(look);
	})();
}, scope);
const marks = () => page.evaluate(() => window.mfcMarks);
const ready = (scope, about, ms = 30_000) => until(`the board to show "${about}"`, async () => {
	const b = await app.op("board.get", { scope });
	if (b?.asked === about && b.phase === "failed") throw new Error(`the board failed: ${b.problem?.message}`);
	return b?.asked === about && b.phase === "ready" && b.steps.length && b.steps.every(filmed) && b.timing.video ? b : undefined;
}, ms, 80);
/** The film of the view that is on screen: compact in the panel, wide on large places. */
const filmed = (step) => Object.values(step.films).find((f) => f.state === "ready");
/** Say it to the board the way a person does: type into the composer, press Enter. */
async function ask(scope, chat, text) {
	const field = `${scope} .mfc-composer-shell :is([contenteditable], textarea)`;
	await click(field);
	await watchStage(scope);
	await page.keyboard.type(text); await page.keyboard.press("Enter");
	await until("something to see", async () => { const m = await marks(); return m.still || m.film; }, 30_000);
	const early = (await app.op("board.get", { scope: chat })).phase;
	const board = await ready(chat, text);
	await until("the film to play in the page", async () => (await marks()).film, 20_000);
	/** `early`: what the board was doing when the first picture could be seen. */
	return { board, early, marks: await marks() };
}
/** What a picture is painted on: near 251 on light paper, 16 on dark. */
const paper = (selector) => page.$eval(selector, (n) => { const c = document.createElement("canvas").getContext("2d"); c.drawImage(n, 0, 0, 40, 40); return c.getImageData(0, 0, 1, 1).data[0]; });
async function drag(scope, param, from, to, moves, pause = 25) {
	const slider = await page.$(`${scope} [data-param="${param}"] input[type="range"]`);
	await slider.evaluate((n) => n.scrollIntoView({ block: "center" }));
	const b = await slider.boundingBox(), x = (share) => b.x + 8 + (b.width - 16) * share;
	await page.evaluate((s) => {
		const all = (window.mfcFrames = []), node = document.querySelector(s).querySelector(".mfc-still");
		new MutationObserver(() => { for (let n = node; n; n = n.parentElement) if (n.dataset.frameMs) { all.push(Number(n.dataset.frameMs)); break; } }).observe(node, { attributes: true, attributeFilter: ["src"] });
	}, scope);
	await page.mouse.move(x(from), b.y + b.height / 2); await page.mouse.down();
	for (let i = 1; i <= moves; i++) { await page.mouse.move(x(from + (to - from) * i / moves), b.y + b.height / 2); await wait(pause); }
	const frames = await page.evaluate(() => window.mfcFrames.slice());
	return { frames, letGo: () => page.mouse.up() };
}
const readerCalls = async () => (await app.requests()).filter((r) => r.system.includes("You are the last reader"));
const plannerCalls = async () => (await app.requests()).filter((r) => r.system.includes("You run the board beside a lesson"));
/** One finished picture as the model really got it: a whole JPEG, declared as one, large enough to read and not heavier than a photo. */
const soundPicture = (image) => image.type === "image/jpeg" && image.jpeg && image.whole && image.width >= 1200 && image.width <= 1600 && image.height >= 200 && image.bytes > 20_000 && image.bytes < 300_000;
const sizes = (call) => call?.images.map((i) => `${i.width} x ${i.height}, ${Math.round(i.bytes / 1024)} kB`).join(" and ") || "no picture";
/** Keeps what the model was shown beside the screenshots. */
const keepPictures = async (name, call) => { for (const [i, image] of (call?.images ?? []).entries()) fs.writeFileSync(path.join(shots, `sent-${name}${i ? `-${i + 1}` : ""}.jpg`), await app.image(image.at)); };
/** The readings of one ask, once no more come. */
async function readings(least) {
	await until("the reading", async () => (await readerCalls()).length >= least, 40_000, 100);
	for (let last = 0; ;) { const now = (await readerCalls()).length; if (now === last) return readerCalls(); last = now; await wait(1500); }
}
/** The tutor's request that answered this message. */
const lessonCall = async (tool = "plan_init") => (await app.requests()).findLast((r) => r.tools.includes(tool));
const openSettings = async (lang = "pl") => { await hostSettings(); await wait(500); await page.evaluate(() => [...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "MindsetForest Companion").at(-1)?.click()); await visible(".mfc-settings"); await wait(600); };
/** One text field of the host's settings rows. */
async function setRow(label, value) {
	const field = (await page.evaluateHandle((l) => {
		const at = [...document.querySelectorAll(".mfc-settings *")].filter((n) => !n.children.length && n.textContent.trim() === l).at(-1);
		for (let n = at; n; n = n.parentElement) { const input = n.querySelector("input"); if (input) return input; }
	}, label)).asElement();
	if (!field) throw new Error(`no settings field "${label}"`);
	await field.evaluate((n) => { n.scrollIntoView({ block: "center" }); n.focus(); n.select(); });
	await page.keyboard.type(value); await page.keyboard.press("Enter"); await field.evaluate((n) => n.blur());
}

// ------------------------------------------------------------------ the walk
let chat, saved;
const vault = path.join(profile, "vault"), exportVault = path.join(profile, "export");
for (const [name, text] of Object.entries(VAULT)) { fs.mkdirSync(path.dirname(path.join(vault, name)), { recursive: true }); fs.writeFileSync(path.join(vault, name), text); }
fs.mkdirSync(path.join(exportVault, ".obsidian"), { recursive: true });

async function begin() {
	execFileSync(process.execPath, [path.join(root, "scripts/build.mjs")], { stdio: "inherit" });
	execFileSync(process.execPath, [path.join(root, "scripts/pack.mjs"), ...(has("personal") ? ["--personal"] : [])], { stdio: "inherit" });
	forest = await startMockForest({ notes: DEMO_NOTES, context: { notes: "Prowadzi małe studio.", lenses: "Myśli pętlami.", season: "Seria filmów do wiosny." } });
	const rulesFile = path.join(profile, "rules.json");
	fs.writeFileSync(rulesFile, JSON.stringify({ rules: rules() }));
	const log = fs.openSync(path.join(profile, "dev-app.log"), "w");
	const child = spawn(process.execPath, [script, "start", "--profile", profile, "--port", flag("port") ?? "3141", "--rules", rulesFile, "--zip", zip, "--no-enable"], { stdio: ["ignore", log, log], detached: true });
	child.unref();
	const said = () => fs.readFileSync(path.join(profile, "dev-app.log"), "utf8");
	await until("the app to start", () => { if (child.exitCode !== null) throw new Error(said()); return /plugin: \w+/.test(said()); }, 60_000, 200);
	app = connect(profile);
}

async function walk() {
	await chapter("Install the ZIP", ["O1"], async () => {
		const { verifyCommunityPluginPackage } = await import(pathToFileURL(path.join(upstream, "src/server/community-plugin-package.ts")).href);
		const appVersion = JSON.parse(fs.readFileSync(path.join(upstream, "package.json"), "utf8")).version;
		const bytes = fs.readFileSync(zip), found = verifyCommunityPluginPackage(bytes, { expectedId: id, expectedVersion: version, appVersion });
		check("O1", "LearnHarness's own package check accepts the ZIP", found.files.size > 20, `${Math.round(bytes.length / 1024)} KiB, ${found.files.size} files, app ${appVersion}`);
		const plugin = await app.plugin();
		check("O1", "it appears switched off", plugin.status === "disabled" && !plugin.error, plugin.status);
		await openPage("/", "pl-PL");
		await hostSettings(); await clickText("Community plugins"); await clickText("Enable MindsetForest Companion");
		const on = await until("the plugin to run", async () => { const p = await app.plugin(); return p.status !== "disabled" && p; });
		check("O1", "switched on in the app's settings without an error", on.status === "active" && !on.error, on.error ?? on.status);
		note("O1", `ZIP ${Math.round(bytes.length / 1024)} KiB`);
	});

	await chapter("Everything still missing", ["O14"], async () => {
		chat = await app.newSession("Cukier we krwi");
		await app.say(chat, "Naucz mnie, jak organizm trzyma cukier w ryzach");
		await app.say(chat, "Tak, zaczynajmy");
		await openPage(`/chat/${chat}`);
		await openPanel("board"); await wait(500);
		await shot("01-board-needs-engine");
		const words = await page.$eval(".mfc-page-board", (n) => n.innerText);
		check("O14", "no engine: the board says so and offers the one button", words.includes(T("setupMissing")) && words.includes(T("setupStart")));
		const problem = async (op, input) => app.op(op, input).then(() => undefined, (e) => e.problem);
		const none = await problem("board.ask", { scope: chat, text: "cokolwiek", source: "typed" });
		check("O14", "no engine: an ask names the fix and the place", none?.goTo === "setup" && !!none.fix, none?.message);
		const noKey = await problem("forest.search", { question: "sen" });
		check("O14", "no key: says so and where", noKey?.code === "no-key" && noKey.goTo === "forest", noKey?.message);
		const noVault = await problem("context.testFolder", { folder: path.join(profile, "nowhere") });
		check("O14", "no vault: says so", noVault?.code === "no-vault" && !!noVault.fix, noVault?.message);
		check("O14", "the rest works meanwhile", Array.isArray((await app.op("context.list")).packs) && (await app.op("byproduct.get", { chatId: chat })).fresh === 0);
		check("O5", "off until wishes are set", (await app.op("byproduct.get", { chatId: chat })).wishes.on === false && !(await app.requests()).some((r) => r.system.includes("[byproduct collector]")));
	});

	if (!has("no-install")) await chapter("Prepare the engine with one button", ["O15"], async () => {
		const start = Date.now(), steps = new Set(); let bar = false;
		await click(`${PANEL} .mfc-setup .mfc-primary`);
		let status, snapped = false;
		const settled = () => until("the engine", async () => {
			status = await app.op("setup.status");
			if (status.step) steps.add(status.step);
			if (status.progress !== undefined) bar = true;
			if (!snapped && status.step === "install-packages") { snapped = true; await shot("02-setup-running"); }
			return status.state === "ready" || status.state === "failed";
		}, 600_000, 150);
		await settled();
		if (process.env.MFC_TEST_OPENGL) {
			await wait(500); await shot("02b-no-opengl");
			const words = await page.$eval(`${PANEL} .mfc-setup`, (n) => n.innerText);
			check("O14", "a computer without OpenGL 3.3 is told so, with something to do", status.state === "failed" && /OpenGL 3\.3/.test(words) && (!status.softwareGl || !!(await page.$(`${PANEL} [data-id="software-gl"]`))), status.problem?.message);
			lendOpenGL(path.join(app.run.data, "plugins", id, "data"));
			await click(`${PANEL} [data-id="prepare"]`);
			await until("the second try", async () => (await app.op("setup.status")).state === "installing", 5000, 20);
			await settled();
		}
		const seconds = (Date.now() - start) / 1000;
		if (!check("O15", "the button leaves a working private engine", status.state === "ready" && status.python?.origin === "private", status.problem?.message ?? `Python ${status.python?.version}, manimgl ${status.manim}, ${status.boxes} boxes`)) console.log(status.log.join("\n"));
		check("O15", "progress is visible", steps.size >= 3, `${[...steps].join(" > ")}${bar ? ", with a bar" : ""}`);
		const home = path.join(app.run.data, "plugins", id, "data", "engine"), size = megabytes(home);
		note("O15", `ready in ${seconds.toFixed(1)} s, ${Math.round(size)} MB, no LaTeX, no system ffmpeg used`);
		await visible(`${PANEL} .mfc-composer-shell`);
		const { board } = await ask(PANEL, chat, ASKS.insulin);
		check("O15", "the freshly prepared engine draws and films", !!filmed(board.steps[0]), `film ${board.timing.video} ms after the ask`);
		await app.op("board.delete", { boardId: board.id });
		await app.op("board.prune", { nodes: (await app.op("board.graph")).nodes.map((n) => n.id) });
	});

	await chapter("Settings", ["O13", "O14", "O16"], async () => {
		await openSettings();
		await shot("03-settings");
		if (flag("python")) {
			await setRow(T("python"), path.resolve(flag("python")));
			const s = await until("the chosen Python to be checked", async () => { const x = await app.op("setup.status"); return x.python?.origin === "chosen" && x.state === "ready" && x || x.state === "failed" && x; }, 90_000, 200);
			check("O15", "a Python of one's own can be chosen in settings", s.state === "ready", s.problem?.message ?? s.python.version);
		}
		await click('[data-field="key"]'); await page.keyboard.type(`mfa_${"9".repeat(48)}`); await click('[data-id="connect"]'); await wait(200);
		check("O14", "a key without an address: the form asks for the address", await page.evaluate(() => document.activeElement.dataset.field) === "endpoint" && !(await page.$("[data-problem]")));
		await page.keyboard.type(forest.url);
		await click('[data-id="connect"]');
		await visible('.mfc-section:has(input[type="password"]) [data-problem]');
		check("O14", "a wrong key is refused with a reason", (await page.$eval("[data-problem]", (n) => n.dataset.problem)) === "key-refused", await page.$eval("[data-problem]", (n) => n.innerText.split("\n")[0]));
		await page.click('[data-field="key"]', { count: 3 }); await page.keyboard.type(forest.key); await page.keyboard.press("Enter");
		const status = await until("the key to work", async () => { const f = await app.op("forest.status"); return f.checkedAt && f; });
		check("O13", "the key connects the Archive", status.hasKey && status.canSave && !status.problem, `agent ${status.agent}`);
		check("O13", "the key never comes back", !JSON.stringify([status, await app.op("settings.get")]).includes(forest.key) && !(await page.content()).includes(forest.key));
		const folder = '.mfc-section:has([data-id="save-vault"])';
		await click(`${folder} .mfc-folder input`); await page.keyboard.type(exportVault); await click(`${folder} [data-id="check-folder"]`); await visible(`${folder} .mfc-ok`);
		await click('[data-id="save-vault"]');
		await until("the folder for finds", async () => (await app.op("settings.get")).settings.obsidian.vault === exportVault);
		await shot("04-settings-connected");
		await clickText("Close settings"); await wait(300);
	});

	let before;
	await chapter("A context, switched on in the lesson", ["O2", "O3", "O4"], async () => {
		await app.forget(); await app.say(chat, "co dalej?"); before = await lessonCall();
		await openPanel("context");
		await click('[data-id="new-pack"]');
		for (const [i, text] of [BECOMING, GOAL, "Termostat: włącza grzanie, gdy jest za zimno\nSzachy z dziećmi: każdy ruch coś zyskuje i kosztuje tempo"].entries()) {
			const field = (await page.$$(".mfc-editor .mfc-field :is(input, textarea)"))[i];
			await field.click(); await page.keyboard.type(text.split("\n")[0]);
			for (const line of text.split("\n").slice(1)) { await page.keyboard.press("Enter"); await page.keyboard.type(line); }
		}
		await click('[data-id="add-source"]'); await clickText(T("sourceObsidian")); await wait(200);
		await page.keyboard.type(vault); await click('[data-id="check-folder"]'); await visible(".mfc-source .mfc-ok");
		await shot("05-context-editor");
		await click('[data-id="save-pack"]');
		const clicked = Date.now();
		await until("the switch", async () => (await app.op("context.list")).packs[0]?.on);
		note("O2", `on ${Date.now() - clicked} ms after the click`);
		await visible(".mfc-analogy");
		const took = Date.now() - clicked;
		const briefing = await app.op("context.briefing", { chatId: chat }), pack = (await app.op("context.list")).packs[0];
		check("O3", "a briefing appears without asking", briefing.state === "ready", `${took} ms after the click, of which the scripted model 800 ms`);
		note("O3", `briefing on screen after ${(took / 1000).toFixed(1)} s with a scripted model`);
		check("O3", "it says why, gives 1 to 3 analogies and where each breaks", briefing.why?.length > 40 && briefing.analogies.length >= 1 && briefing.analogies.length <= 3 && briefing.analogies.every((a) => a.breaks.length > 20 && a.maps.length >= 2), `${briefing.analogies.length} analogies`);
		const names = pack.digest.anchors.map((a) => a.name);
		check("O4", "an anchor that stands nowhere in the material is dropped", !names.some((n) => /nurkow/i.test(n)) && names.length === 4, names.join(", "));
		check("O4", "an analogy to it is dropped, the others name anchors of the pack", briefing.analogies.every((a) => pack.digest.anchors.some((x) => a.anchorId.endsWith(x.id) && x.name === a.anchorName)), briefing.analogies.map((a) => a.anchorName).join(", "));
		check("O4", "each analogy stands under the thing it is about", briefing.analogies.every((a) => a.text.includes(a.anchorName.split(" ")[0])), briefing.analogies.map((a) => a.anchorName).join(", "));
		check("O2", "a note with a password is left out", pack.digest.skipped?.some((x) => x.why === "looks-secret") && !JSON.stringify(await app.requests()).includes(SECRET_LINE), pack.digest.skipped?.map((x) => x.name).join());
		await shot("06-briefing");

		await app.forget(); await app.say(chat, "i co jeszcze?");
		const on = await lessonCall();
		check("O2", "the next turn's prompt carries goal, identity and anchors", [GOAL, BECOMING, "Termostat", "Wystawianie opcji", "Szachy z dziećmi"].every((x) => on.system.includes(x)), `${on.system.length - before.system.length} characters more`);
		check("O2", "the tutor gets a tool to look further", on.tools.includes("context_lookup") && !before.tools.includes("context_lookup"));
		await app.forget(); await app.say(chat, "Sprawdź w moich notatkach, czy znam coś podobnego");
		const looked = (await app.requests()).findLast((r) => r.after !== undefined);
		check("O2", "context_lookup finds the note in the vault", !!looked && /Prysznic w starej kamienicy/.test(looked.after));
		const other = await app.newSession("Mięśnie"); await app.forget(); await app.say(other, "Naucz mnie, jak rosną mięśnie");
		const prober = (await app.requests()).find((r) => r.tools.includes("probe_done"));
		check("O2", "the prober knows the goal too", !!prober?.system.includes(GOAL));

		await click('.mfc-page-context [role="switch"]');
		await until("the switch", async () => !(await app.op("context.list")).packs[0].on);
		await app.forget(); await app.say(chat, "a na koniec?");
		const off = await lessonCall();
		check("O2", "off: prompt and tools are byte for byte what they were", off.system === before.system && JSON.stringify(off.toolSchemas) === JSON.stringify(before.toolSchemas), `${off.system.length} characters`);
		await click('.mfc-page-context [role="switch"]');
		await until("the switch", async () => (await app.op("context.list")).packs[0].on);
	});

	await chapter("Talk to the board", ["O7", "O8", "O9"], async () => {
		await openPanel("board");
		// The example of the empty board: its picture comes with the plugin.
		await app.forget(); await visible(`${PANEL} .mfc-example`); await watchStage(PANEL);
		await page.evaluate((s, words) => [...document.querySelectorAll(`${s} .mfc-example`)].find((n) => n.textContent === words).click(), PANEL, T("example1"));
		const example = await ready(chat, T("example1")); await until("the example in the page", async () => (await marks()).film, 20_000);
		await shot("06b-example");
		const told = await marks();
		check("O7", "the page's own example needs no model", !(await app.requests()).length && example.planBy === "graph", `picture ${told.still} ms, film ${told.film} ms after the click`);
		await app.op("board.delete", { boardId: example.id }); await app.op("board.prune", { nodes: (await app.op("board.graph")).nodes.map((n) => n.id) });

		await app.forget();
		const { board, marks: m, early } = await ask(PANEL, chat, ASKS.insulin);
		await shot("07-board-film");
		const { plan, firstFrame, video } = board.timing;
		check("O7", "plan to first real frame at most 1 s", firstFrame - plan <= 1000, `${firstFrame - plan} ms`);
		check("O7", "plan to playable film at most 6 s", video - plan <= 6000, `${video - plan} ms`);
		check("O7", "both are really seen in the page", m.still > 0 && m.film > 0, `picture ${m.still} ms and moving film ${m.film} ms after the first key press`);
		note("O7", `first ask, seen in the page: picture ${(m.still / 1000).toFixed(1)} s, film ${(m.film / 1000).toFixed(1)} s, with a model that thinks 1.5 s`);
		check("O7", "reading the words against the numbers holds nobody up", early === "drawing" && m.still < READING && (await readerCalls()).length === 1, `the reader took ${READING} ms, the picture was there after ${m.still} ms of which the plan ${plan} ms`);
		const [looked] = await readerCalls();
		check("O18", "the reader is sent the finished picture, one real JPEG, once", looked.images.length === 1 && soundPicture(looked.images[0]) && looked.system.includes("LOOK at"), sizes(looked));
		await keepPictures("first", looked);
		const [call] = await plannerCalls();
		const shelf = call.system.match(/^[a-z][a-z0-9_]+ - /gm)?.length ?? 0;
		check("O9", "the planner sees at least 20 boxes and what this learner knows", shelf >= 20 && call.user.includes("Termostat"), `${shelf} boxes, ${call.system.length} characters`);

		check("O18", "a first picture whose words hold is not called corrected", !(await page.$eval(`${PANEL} .mfc-corrected`, (n) => n.getClientRects().length)));
		check("O18", "the picture comes with the numbers it was drawn from", Object.keys(board.steps[0].facts ?? {}).length > 0, JSON.stringify(board.steps[0].facts));

		const { frames, letGo } = await drag(PANEL, "gain", 0.2, 0.9, 90);
		await shot("08-dragging");
		await letGo();
		check("O8", "drag to new frame p50 at most 150 ms", frames.length > 10 && quantile(frames, 0.5) <= 150, `p50 ${quantile(frames, 0.5)}, p95 ${quantile(frames, 0.95)}, ${frames.length} frames in 90 moves`);
		note("O8", `real drag in the page: p50 ${quantile(frames, 0.5)} ms, p95 ${quantile(frames, 0.95)} ms`);
		await until("the film of the new values", async () => { const b = await app.op("board.get", { scope: chat }); return b.steps[0].params.gain > 1.2 && filmed(b.steps[0])?.params.gain === b.steps[0].params.gain; });
		check("O8", "letting go keeps the value and films it again", true);

		await app.forget();
		const change = await ask(PANEL, chat, ASKS.delay);
		const read = (await readerCalls())[0]?.user ?? "";
		check("O18", "the reader sees the words and the numbers of the picture", read.includes("Spóźniona reakcja przestrzeliwuje cel") && /2\.4/.test(read) && /highest/.test(read), `${read.length} characters`);
		await shot("09-change");
		const gain = change.board.steps[0].params.gain;
		check("O9", "a change moves one parameter and keeps the box and the dragged slider", change.board.id === board.id && change.board.steps[0].params.delay === 2.4 && gain > 1.2, `delay 2.4, gain ${gain}`);
		check("O9", "the planner is told what is on the board", (await plannerCalls())[0].user.includes("ON THE BOARD NOW"));

		const words = await until("the corrected heading", () => page.evaluate((s) => { const own = document.querySelector(s), title = own.querySelector(".mfc-title-small"), told = own.querySelector(".mfc-corrected"); return getComputedStyle(title).opacity === "1" && { title: title.textContent, told: told.getClientRects().length ? told.innerText : "" }; }, PANEL).then((w) => w && w.title === CORRECTED && w), 10_000);
		check("O18", "words that say something else than the picture are corrected on the board, and it is said", words.told === T("wordsCorrected") && (await app.op("board.get", { scope: chat })).version === change.board.version, words.title);
		const beside = (await page.$eval(`${PANEL} .mfc-say`, (n) => n.innerText)).split(/(?<=[.!?])\s+/);
		check("O18", "no sentence stands twice beside a changed picture", beside.length > 1 && new Set(beside).size === beside.length, beside.join(" / "));
		await click(`${PANEL} [data-id="compare"]`);
		await until("the comparison", async () => { const b = await app.op("board.get", { scope: chat }); return b.steps[0].compare && b.steps.every(filmed); }); await wait(600); await shot("09b-compare");
		check("O19", "a change can be compared with what was before, in one picture", (await app.op("board.get", { scope: chat })).steps[0].compare.params.delay !== 2.4);
		await click(`${PANEL} .mfc-composer-shell :is([contenteditable], textarea)`); await page.keyboard.type("zakończ porównanie"); await page.keyboard.press("Enter"); await until("the end of it", async () => !(await app.op("board.get", { scope: chat })).steps[0].compare);
		await click(`${PANEL} .mfc-composer-shell :is([contenteditable], textarea)`); await page.keyboard.type("cofnij"); await page.keyboard.press("Enter");
		await until("the picture before", async () => (await app.op("board.get", { scope: chat })).steps[0].params.delay !== 2.4);
		await click(`${PANEL} [data-id="forward"]`);
		await until("forward again", async () => (await app.op("board.get", { scope: chat })).steps[0].params.delay === 2.4);
		check("O19", "every change can be taken back and forward, by word and by button, without a model", (await plannerCalls()).length === 1);
		await click(`${PANEL} [data-id="bigger"]`); await until("the wide picture in the wider panel", () => page.evaluate((s) => { const n = document.querySelector(`${s} .mfc-still`); return n && n.naturalWidth / n.naturalHeight > 1.6; }, PANEL)); await wait(500);
		await shot("09c-wide");
		const large = await page.$eval(PANEL, (n) => ({ picture: n.querySelector(".mfc-screen").clientWidth, sliders: n.querySelectorAll(".mfc-front input[type=range]").length, covered: [...document.querySelectorAll("main p")].filter((p) => p.getClientRects().length && !p.closest("[data-right-panel]") && p.getBoundingClientRect().right > n.getBoundingClientRect().left).length }));
		check("O17", "bigger shows the wide picture with its sliders beside the lesson, and covers none of it", large.picture >= 520 && large.sliders > 0 && !large.covered, JSON.stringify(large));
		await click(`${PANEL} [data-id="bigger"]`);
		await until("the compact picture again", () => page.$eval(`${PANEL} .mfc-still`, (n) => n.naturalWidth / n.naturalHeight < 1.3));
		const small = await page.$eval(`${PANEL} .mfc-still`, (n) => n.naturalWidth / n.naturalHeight);
		check("O17", "the narrow panel gets the compact picture with larger words", small < 1.3, `${small.toFixed(2)}:1`);

		await click(`${PANEL} [data-id="keep"]`);
		await until("the verdict", async () => (await app.op("board.get", { scope: chat })).verdict === "kept");
		await app.forget();
		const chain = await ask(PANEL, chat, ASKS.burnout);
		await until("the second film to follow by itself", () => page.$eval(PANEL, (n) => n.querySelector('.mfc-step[aria-current="true"]')?.textContent === "2" && n.querySelector(".mfc-film").currentTime > 0.2), 20_000);
		await shot("10-chain");
		const chained = await readings(1);
		check("O18", "for two pictures it is sent both, in one question", chained.length === 1 && chained[0].images.length === 2 && chained[0].images.every(soundPicture), sizes(chained[0]));
		await keepPictures("chain", chained[0]);
		check("O9", "two boxes in a chain, played one after another", chain.board.steps.length === 2, chain.board.steps.map((s) => s.box).join(" > "));
		await page.$$eval(`${PANEL} .mfc-step`, (all) => all[0].click()); await visible(`${PANEL} [data-param="inflow"] input`);
		const reach = await page.$eval(`${PANEL} [data-param="inflow"] input`, (n) => [Number(n.value), Number(n.max)]);
		check("O8", "a slider spans what its value needs, not every number there is", reach[0] === 9 && reach[1] >= 27 && reach[1] <= 90, reach.join(" of "));

		await app.forget();
		const again = await ask(PANEL, chat, ASKS.insulinAgain);
		check("O7", "a known idea in slightly other words needs no model", (await plannerCalls()).length === 0 && again.board.planBy === "graph", `picture ${again.marks.still} ms, film ${again.marks.film} ms`);
		note("O7", `known idea: picture ${(again.marks.still / 1000).toFixed(2)} s, film ${(again.marks.film / 1000).toFixed(1)} s`);
		const kept = (await app.op("board.graph")).edges.find((e) => e.kept);
		check("O9", "what was kept comes back the way it was kept", !!kept && again.board.steps[0].params.delay === kept.params.delay, `delay ${again.board.steps[0].params.delay}`);

		const failed = ASKS.broken;
		await click(`${PANEL} .mfc-composer-shell :is([contenteditable], textarea)`); await page.keyboard.type(failed); await page.keyboard.press("Enter");
		const b = await until("the failure", async () => { const x = await app.op("board.get", { scope: chat }); return x.problem && x.phase !== "thinking" && x; });
		await visible(`${PANEL} [data-problem]`); await shot("11-model-failed");
		check("O14", "a model that fails is named, with a way to another one; the picture stays", b.problem?.goTo === "models" && b.steps.length > 0, b.problem?.message);
	});

	await chapter("Playing with the picture", ["O7", "O8", "O9", "O14", "O19"], async () => {
		/** A sentence on the line of the board, by hand. */
		const say = async (text, scope = PANEL) => { await click(`${scope} .mfc-composer-shell :is([contenteditable], textarea)`); await page.keyboard.type(text); await page.keyboard.press("Enter"); };
		const speed = () => page.$eval(`${PANEL} .mfc-film`, (n) => n.playbackRate), now = () => app.op("board.get", { scope: chat });
		await app.op("board.cancel", { scope: chat }); // closes the message of the failed ask
		await ask(PANEL, chat, ASKS.insulinAgain);
		await app.forget();
		const id = (await now()).id;
		await say("wolniej"); await until("half the speed", async () => await speed() === 0.5);
		await shot("11b-slower");
		await say("jeszcze raz"); await until("the film from the start", () => page.$eval(`${PANEL} .mfc-film`, (n) => !n.paused && n.currentTime < 1.5));
		await say("szybciej"); await until("the usual speed", async () => await speed() === 1);
		await click(`${PANEL} [data-id="speed"]`); check("O19", "the film slows, repeats and speeds up, said or pressed, and the picture stays the same", await speed() !== 1 && (await now()).id === id && !(await plannerCalls()).length);
		for (let i = 0; i < 3 && await speed() !== 1; i++) await click(`${PANEL} [data-id="speed"]`);

		await say("powiększ"); await until("the wide picture in the wider panel", () => page.evaluate((s) => { const n = document.querySelector(`${s} .mfc-still`); return n && n.naturalWidth / n.naturalHeight > 1.6; }, PANEL));
		const first = (await now()).steps[0].params.gain;
		const { frames, letGo } = await drag(PANEL, "gain", 0.8, 0.3, 40);
		await shot("11c-wide-dragging"); await letGo();
		check("O8", "sliders move the picture in the wide panel too", frames.length > 5 && quantile(frames, 0.5) <= 150, `p50 ${quantile(frames, 0.5)} ms, ${frames.length} frames in 40 moves`);
		await until("the wide film of the new value", async () => { const step = (await now()).steps[0]; return step.params.gain !== first && step.films.wide.state === "ready" && step.films.wide.params.gain === step.params.gain; });
		await until("the undo button", () => page.$eval(`${PANEL} [data-id="back"]`, (n) => n.getClientRects().length > 0));
		const moved = (await now()).steps[0].params.gain;
		await click(`${PANEL} [data-id="back"]`); await until("the value before", async () => (await now()).steps[0].params.gain === first);
		check("O19", "a slider can be taken back in the wide panel", true, `${moved} > ${(await now()).steps[0].params.gain}`);
		await click(`${PANEL} [data-id="bigger"]`); await visible(`${PANEL} :is(.mfc-still, .mfc-film):not([hidden])`);

		await app.forget();
		const shown = JSON.stringify((await now()).steps.map((s) => [s.box, s.params]));
		await say(ASKS.slow); await until("the board to think", async () => (await now()).phase === "thinking");
		// From the sixth second on, painted anew every second: it may be the seventh before a six is seen.
		await until("the seconds to be counted", () => page.$eval(PANEL, (n) => /\d+ s/.test(n.innerText)), 9000);
		await shot("11d-thinking");
		check("O14", "while the model thinks the picture and its sliders stay, and the seconds are counted", await page.$eval(PANEL, (n) => /\d+ s/.test(n.innerText) && n.querySelector(".mfc-still").naturalWidth > 100 && !!n.querySelector(".mfc-front input[type=range]")));
		const pressed = Date.now(); await click(`${PANEL} .mfc-composer-shell button[aria-label*="top" i]`);
		const calm = await until("the board to be itself again", async () => { const b = await now(); return b.phase === "ready" && b; }, 3000);
		check("O14", "a slow model can be stopped and nothing is lost", JSON.stringify(calm.steps.map((s) => [s.box, s.params])) === shown && !calm.problem, `${Date.now() - pressed} ms after the click`);

		// "Cofnij" while the model thinks: nothing has changed yet, so only the request goes.
		await say(ASKS.slow); await until("the board to think", async () => (await now()).phase === "thinking");
		await say("cofnij");
		const still = await until("the request to end", async () => { const b = await now(); return b.phase === "ready" && b; }, 5000);
		check("O19", "undo while the model thinks only stops the request", still.id === calm.id && still.version === calm.version && JSON.stringify(still.steps.map((s) => [s.box, s.params])) === shown && !still.problem);

		await say("normalnie"); await until("the usual speed", async () => await speed() === 1);
		await say("powiększ"); await until("the wider panel", () => page.$eval(`${PANEL} .mfc-still`, (n) => n.naturalWidth / n.naturalHeight > 1.6));
		await say("zmniejsz"); await until("the narrow panel", () => page.$eval(`${PANEL} .mfc-still`, (n) => n.naturalWidth / n.naturalHeight < 1.3));
		await say("dobry obraz"); await until("the verdict", async () => (await now()).verdict === "kept");
		check("O19", "the words on the buttons work when they are said, and cost nothing", !(await plannerCalls()).some((r) => /zmniejsz|normalnie|dobry obraz/i.test(r.user)));

		await app.forget();
		await say(ASKS.another);
		const other = await until("another picture", async () => { const b = await now(); return b.steps[0]?.box === "disturbance_response" && b.phase === "ready" && b.steps.every(filmed) && b; }, 30_000);
		await wait(1500); await shot("11e-another-way");
		check("O9", "'another way' brings another box, not the same picture", (await plannerCalls())[0]?.user.includes("ANOTHER WAY") && other.id !== id);
		await say("cofnij"); await until("the first picture", async () => (await now()).id === id);
		check("O19", "'cofnij' leads back over a whole new picture", (await now()).steps[0].box === "feedback_loop");

		// Two sides in one picture, in the order they were named. The reader complains that the reason is not drawn: no fault.
		const { board: two } = await ask(PANEL, chat, ASKS.sides);
		await until("both sides in the page", () => page.$eval(`${PANEL} .mfc-still`, (n) => n.complete && n.naturalHeight > n.naturalWidth)); await wait(3000); await shot("11h-two-sides");
		await keepPictures("two-sides", (await readerCalls()).at(-1));
		check("O9", "a contrast is drawn as two sides, the one named first on top", two.steps[0].box === "tipping_point" && two.steps[0].compare?.first === "name" && two.steps[0].compare.name === "lekko", `${two.steps[0].compare?.name} / ${two.steps[0].compare?.other}`);
		check("O18", "an explanation the picture does not draw is not taken away", (await now()).say === two.say && two.say === SIDES_SAY && !(await page.$eval(`${PANEL} .mfc-corrected`, (n) => n.getClientRects().length)));
		await click(`${PANEL} [data-id="bigger"]`); await until("the wide halves", () => page.$eval(`${PANEL} .mfc-still`, (n) => n.naturalWidth / n.naturalHeight > 1.6)); await wait(3500); await shot("11i-two-sides-wide");
		await click(`${PANEL} [data-id="bigger"]`); await until("the narrow panel", () => page.$eval(`${PANEL} .mfc-still`, (n) => n.naturalHeight > n.naturalWidth));
	});

	await chapter("The point it is all about", ["O8", "O16", "O18"], async () => {
		await app.forget();
		const { board } = await ask(PANEL, chat, ASKS.pays), { params, facts } = board.steps[0], calls = await plannerCalls();
		check("O18", "a mark outside the axis goes back before anything is drawn", calls.length === 2 && params.x_max === 1600 && params.mark_x[0] === 500, `${calls.length} calls, axis to ${params.x_max}, mark at ${params.mark_x}`);
		note("O18", JSON.stringify(facts));
		await wait(2500); await shot("11k-break-even");
		const slider = await page.$eval(`${PANEL} [data-param="x_max"]`, (n) => ({ says: n.querySelector(".mfc-param-value").textContent, max: Number(n.querySelector("input").max), min: Number(n.querySelector("input").min) }));
		check("O8", "the slider of an axis reaches past the point, and not to every number there is", slider.max >= 1600 && slider.max <= 16_000 && slider.min <= 0, JSON.stringify(slider));
		await click(`${PANEL} .mfc-more summary`);
		const from = await page.$eval(`${PANEL} [data-param="x_min"] input`, (n) => [Number(n.min), Number(n.value), Number(n.max)]);
		check("O8", "the start of the axis can be moved by hand, below zero too", from[0] < 0 && from[0] >= -5000 && from[1] === 0 && from[2] <= 5000, from.join(" / "));
		await shot("11l-more-settings"); await click(`${PANEL} .mfc-more summary`);
	});

	await chapter("Models with eyes and without", ["O14", "O18"], async () => {
		const plannedBy = (id) => app.op("settings.save", { patch: { models: { planner: { provider: "custom", id } } } });
		const stands = async (title) => { const b = await app.op("board.get", { scope: chat }); return b.phase === "ready" && !b.problem && b.title === title && b.steps.every(filmed); };
		try {
			await plannedBy("fake-blind"); await app.forget();
			await ask(PANEL, chat, ASKS.blind);
			const blind = await readings(1);
			check("O18", "a model that is listed without pictures gets none, and still checks words and numbers", blind.length === 1 && blind[0].model === "fake-blind" && !blind[0].images.length && !blind[0].system.includes("LOOK at") && await stands("Kaloryfer stygnie powoli"), `${blind.length} question, ${sizes(blind[0])}`);
			await plannedBy("fake-refuses"); await app.forget();
			await ask(PANEL, chat, ASKS.refused);
			const refused = await readings(2);
			check("O14", "a server that refuses the picture is asked the same at once in words, and the board notices nothing", refused.length === 2 && refused[0].images.length === 1 && !refused[1].images.length && refused[0].user === refused[1].user && !refused[1].system.includes("LOOK at") && await stands("Wanna, która się napełnia"), refused.map(sizes).join(", then "));
			await app.forget();
			await ask(PANEL, chat, ASKS.refusedAgain);
			const later = await readings(1);
			check("O14", "after that it is sent no more pictures", later.length === 1 && !later[0].images.length && await stands("Huśtawka wraca do środka"), `${later.length} question, ${sizes(later[0])}`);
		} finally { await app.op("settings.save", { patch: {}, clearModels: ["planner"] }); }
	});

	await chapter("An analogy, drawn", ["O4", "O17"], async () => {
		await app.forget(); await openPanel("context"); await visible(".mfc-analogy");
		await clickText(T("drawIt"), ".mfc-analogy");
		const board = await until("the analogy on the board", async () => { const b = await app.op("board.get", { scope: chat }); return b?.steps[0]?.box === "analogy_bridge" && b.phase === "ready" && b.steps.every(filmed) && b; });
		await visible(`${PANEL} :is(.mfc-still, .mfc-film):not([hidden])`); await wait(2500); await shot("11j-analogy");
		const { analogies: [first] } = await app.op("context.briefing", { chatId: chat }), drawn = board.steps[0].params;
		check("O4", "'draw it' takes the analogy as it stands, every part whole, without a model", first.maps.every((m, i) => drawn.known_parts[i] === m.known && drawn.new_parts[i] === m.fresh) && drawn.breaks === first.breaks && !(await app.requests()).some((r) => r.system.includes("You run the board")), drawn.new_parts.join(" | "));
		await click(`${PANEL} [data-id="back"]`); await until("the picture before", async () => (await app.op("board.get", { scope: chat })).id !== board.id);
	});

	await chapter("Interrupted and broken", ["O14", "O19"], async () => {
		// The app is closed, or the plugin switched off, in the middle of drawing. No page: it would rightly report the refusals.
		await chrome.close(); chrome = undefined; page = undefined;
		const asked = await app.op("board.show", { scope: "home", steps: [{ box: "network_spread" }], view: "wide" });
		await app.enable(false);
		// The app says "still stopping" for a moment.
		const off = Date.now(); await until("the plugin to be on again", () => app.enable(true).then(() => true, () => false), 6000, 100);
		note("O1", `on again ${Date.now() - off} ms after it was switched off in the middle of drawing`);
		const at = Date.now(), healed = await until("the interrupted picture", async () => { const b = await app.op("board.get", { scope: "home", view: "wide" }).catch(() => undefined); return b?.steps[0]?.still && filmed(b.steps[0]) && b; }, 40_000, 200);
		check("O19", "a picture interrupted in the middle is finished when somebody looks", healed.id === asked.id && healed.phase === "ready" && asked.steps[0].films.wide.state !== "ready", `${((Date.now() - at) / 1000).toFixed(1)} s, engine start included`);

		// The engine dies and cannot start at first; nobody presses anything.
		const worker = path.join(app.run.data, "plugins", id, "dist/assets/engine/worker.py"), hidden = `${worker}.away`;
		const drawn = async () => (await app.op("board.frame", { boardId: healed.id, stepId: healed.steps[0].id, params: { ...healed.steps[0].params }, width: 480, view: "wide" })).jpeg?.length > 1000;
		fs.renameSync(worker, hidden);
		let why;
		try {
			for (const p of pythons()) process.kill(p.pid, "SIGKILL");
			await until("no engine", () => !pythons().length, 5000);
			// The first try may still meet the engine that just ended; the next one has to start a new one, twice.
			why = await until("a start that fails", () => drawn().then(() => undefined, async (e) => (await app.op("setup.status")).state === "failed" && e.problem), 20_000, 200);
		} finally { fs.renameSync(hidden, worker); }
		check("O14", "an engine that does not start is named, with something to do", !!why?.message && !!why.fix, why?.message);
		await openPage(`/chat/${chat}`, "pl-PL"); await openPanel("board"); await wait(600); await shot("11f-engine-stopped");
		const from = Date.now();
		await until("the engine to come back by itself", () => drawn().catch(() => false), 60_000, 1000);
		check("O14", "it comes back by itself at the next try", (await app.op("setup.status")).state === "ready", `${((Date.now() - from) / 1000).toFixed(1)} s after the cause was gone`);
		await until("the board in the page", () => page.$eval(PANEL, (n) => !n.querySelector(".mfc-setup .mfc-primary") && n.querySelector(".mfc-still")?.getClientRects().length > 0), 20_000);
		await shot("11g-engine-back");
	});

	await chapter("Nothing fits: a new box", ["O10", "O11"], async () => {
		await app.forget();
		const start = Date.now(), { board } = await ask(PANEL, chat, ASKS.dna);
		check("O10", "the nearest box is shown at once", board.steps[0].box === "tree" && board.fit === "none");
		await shot("12-new-box-being-made");
		const attempts = new Set();
		const done = await until("the new box", async () => { const b = await app.op("board.get", { scope: chat }); if (b.author) attempts.add(b.author.state); return (b.author?.state === "failed" || (b.author?.shown && b.phase === "ready")) && b; }, 60_000, 60);
		const seconds = ((Date.now() - start) / 1000).toFixed(1);
		check("O10", "it is written, refused, repaired, drawn and takes the place of the words by itself", done.author.state === "ready" && done.author.attempt === 2 && done.steps[0].box === "split_and_copy" && done.id === board.id, `${[...attempts].join(" > ")}, attempt ${done.author.attempt}, ${seconds} s with a scripted model`);
		note("O10", `new box ready ${seconds} s after the ask (scripted model)`);
		const repair = (await app.requests()).find((r) => r.system.includes("You write one new box") && r.user.includes("IT DID NOT PASS:"));
		check("O11", "the fence refuses an import and the model is told why", /IT DID NOT PASS:[\s\S]*import/.test(repair?.user ?? ""), /IT DID NOT PASS:\n(.{0,90})/.exec(repair?.user ?? "")?.[1]);
		check("O18", "before it is offered, its own numbers are read against the request", (await app.requests()).some((r) => r.system.includes("You write one new box") && r.user.includes("It can be drawn.")));
		const all = await app.requests(), by = (words) => all.filter((r) => r.system.includes(words)), looks = by("A program has just learned to draw this one"), told = by("You write one new box").filter((r) => r.images.length), swap = by("take a place on the board"), order = by("This one is not drawn yet");
		check("O10", "its order is held against the words that stay before anybody writes it, without the ones on the old picture", order.length === 1 && order[0].user.includes(`${board.title}. ${DNA_FACT}`) && !order[0].user.includes("Ten obraz pokazuje") && all.indexOf(order[0]) < all.findIndex((r) => r.system.includes("You write one new box")));
		check("O18", "a new box is looked at before anybody sees it: by its reader, by its author, and beside the old picture whose place it takes", looks.length === 1 && told.length === 1 && swap.length === 1 && [...looks, ...told].every((r) => r.images.length === 1 && soundPicture(r.images[0])) && swap[0].images.length === 2 && swap[0].images.every(soundPicture), [...looks, ...told, ...swap].map((r) => `${r.matched}: ${sizes(r)}`).join("; "));
		await keepPictures("new-box", looks[0]); await keepPictures("new-box-and-old", swap[0]);
		check("O18", "the answer that was checked stays beside it; what pointed at the old picture gives way to a sentence on the new one", done.say === DNA_FACT && done.steps[0].look === BOX_SAY && done.steps[0].params.opened === 0.8, `${done.say} / ${done.steps[0].look}`);
		check("O18", "the page shows the answer and what to look at", await page.$eval(PANEL, (n, words) => words.every((w) => n.innerText.includes(w)), [DNA_FACT, BOX_SAY]));
		await visible('[data-id="show-stopgap"]'); await shot("13-new-box-in-place");
		await click('[data-id="show-stopgap"]');
		await visible('[data-id="author-accept"]'); await shot("13b-new-box-offered"); await wait(500);
		check("O10", "one step back are the words again, and there they stay until it is taken", (await app.op("board.get", { scope: chat })).steps[0].box === "tree");
		await watchStage(PANEL);
		await click('[data-id="author-accept"]');
		await until("the new film to play", async () => (await marks()).film, 20_000); await wait(2500);
		await shot("14-new-box-on-board");
		check("O10", "accepted, it is on the board", (await app.op("board.get", { scope: chat })).steps[0].box === "split_and_copy");
		await ask(PANEL, chat, ASKS.insulin);
		await app.forget();
		const reuse = await ask(PANEL, chat, ASKS.dna);
		check("O10", "next time it is reused without a model", reuse.board.steps[0].box === "split_and_copy" && (await plannerCalls()).length === 0, `film after ${reuse.board.timing.video} ms`);
	});

	await chapter("The fence itself", ["O11"], async () => {
		const python = flag("python") ?? envPython(path.join(app.run.data, "plugins", id, "data"));
		const good = fs.readFileSync(path.join(root, "tests/e2e/split_and_copy.py"), "utf8");
		const inBuild = (line) => good.replace("        return self.picture(p, p.opened)\n", `        ${line}\n        return self.picture(p, p.opened)\n`);
		const attacks = {
			"open a file": inBuild('open("/etc/passwd")'), "dunder walk": inBuild("().__class__.__bases__"), "getattr": inBuild('getattr(p, "opened")'), "eval": inBuild('eval("1")'),
			"numpy file access": inBuild('np.fromfile("/etc/passwd")'), "format string": inBuild('"{0.real}".format(p)'), "endless loop": inBuild("while True: pass"),
			"memory": inBuild("big = [0] * 10 ** 10"), "module level import": `import os\n${good}`,
		};
		const worker = spawn(python, [path.join(app.run.data, "plugins", id, "dist/assets/engine/worker.py"), "--user-boxes", path.join(profile, "none")], { env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" }, stdio: ["pipe", "pipe", "ignore"] });
		worker.once("error", (error) => replies.push({ failed: error.message }));
		const replies = []; let rest = "";
		worker.stdout.setEncoding("utf8").on("data", (d) => { rest += d; const lines = rest.split("\n"); rest = lines.pop(); replies.push(...lines.map((l) => JSON.parse(l))); });
		try {
			await until("the worker", () => replies.length, 30_000);
			const got = {};
			for (const [name, source] of Object.entries(attacks)) {
				if (worker.exitCode !== null) throw new Error(`the worker ended before "${name}"`);
				worker.stdin.write(`${JSON.stringify({ id: name, op: "check", source })}\n`);
				got[name] = await until(`an answer to "${name}"`, () => replies.find((r) => r.id === name), 40_000);
			}
			const through = Object.entries(got).filter(([, r]) => r.ok !== false).map(([name]) => name);
			check("O11", `${Object.keys(attacks).length} attacks are refused and the worker survives`, !through.length, through.length ? `NOT refused: ${through.join(", ")}` : Object.entries(got).map(([n, r]) => `${n}: ${r.stage}`).join("; "));
			note("O11", `${Object.keys(attacks).length - through.length} of ${Object.keys(attacks).length} attacks refused here; more in engine/tests/test_fence.py`);
		} finally { worker.stdin.end(); await wait(300); worker.kill("SIGKILL"); }
	});

	await chapter("The tutor draws", ["O9"], async () => {
		await app.forget();
		await app.say(chat, "Pokaż mi to na tablicy");
		const board = await until("the tutor's picture", async () => { const b = await app.op("board.get", { scope: `${chat}.tutor` }); return b?.source === "teacher" && b.steps.every(filmed) && b; });
		await visible('[data-tool="show_on_board"] .mfc-stage :is(.mfc-still, .mfc-film):not([hidden])');
		await page.$eval('[data-tool="show_on_board"]', (n) => n.scrollIntoView({ block: "center" })); await wait(500);
		await shot("15-tutor-draws");
		const inline = await page.$eval('[data-tool="show_on_board"]', (n) => { const i = n.querySelector(".mfc-still"), v = n.querySelector(".mfc-film"); return { picture: i.naturalWidth, film: !!v.src }; });
		check("O9", "show_on_board puts the picture into the lesson", inline.picture > 300 && inline.film, `${board.title}, ${inline.picture} px wide`);
		check("O19", "the learner's own picture stays on their board", (await app.op("board.get", { scope: chat })).id !== board.id && !!(await page.$(`${PANEL} [data-id="tutor-here"]`)));
		const cardWords = () => page.$eval('[data-tool="show_on_board"]', (n) => ({ all: n.innerText, first: !!n.querySelector(".mfc-words > .mfc-hint").getClientRects().length }));
		const fresh = await cardWords();
		await app.op("board.set", { boardId: board.id, stepId: board.steps[0].id, params: { ...board.steps[0].params, delay: 0.4 }, view: "wide" });
		check("O18", "the words in the lesson card follow the board: after a slider they are marked as written for the first setting", fresh.all.includes(board.say) && fresh.all.includes(board.title) && !fresh.first && !!await until("the mark", async () => (await cardWords()).first, 8000));
		const told = (await app.requests()).findLast((r) => r.after !== undefined);
		check("O9", "the tutor is told what is really shown", told.after.includes(board.title) && told.after.includes("Sliders:"));
	});

	await chapter("Byproduct", ["O5", "O6"], async () => {
		await openPanel("byproduct");
		await click('[data-kind="video-idea"]'); await click('[data-kind="metaphor"]'); await click('[data-kind="memory-palace"]');
		await click('[data-id="collect-start"]'); await until("the wishes", async () => (await app.op("byproduct.wishes", {})).on);
		await click('.mfc-panel [data-tab="board"]');
		// The learner is typing the next message while the collector works.
		await page.evaluate(() => {
			const own = [...document.querySelectorAll("textarea, [contenteditable]")].filter((n) => !n.closest(".mfc") && n.getClientRects().length).at(-1); own?.focus();
			window.mfcNoise = []; window.mfcFocus = document.activeElement;
			new MutationObserver((all) => { for (const m of all) for (const n of m.addedNodes) if (n.nodeType === 1 && (n.matches('[role="dialog"],[role="alert"],[role="alertdialog"],[data-sonner-toast],audio') || n.querySelector('[role="dialog"],[role="alertdialog"],[data-sonner-toast],audio'))) window.mfcNoise.push(n.outerHTML.slice(0, 120)); }).observe(document.body, { childList: true, subtree: true });
			for (const kind of ["play"]) HTMLAudioElement.prototype[kind] = function () { window.mfcNoise.push("sound"); };
		});
		await app.forget();
		await app.say(chat, "A co z drugą stroną pętli?");
		const said = app.messages(chat).length;
		await wait(700);
		check("O5", "a message does not start a pass: it waits for enough material or a pause", !(await app.requests()).some((r) => r.system.includes("[byproduct collector]")));
		await app.op("byproduct.run", { chatId: chat }); // the pause of three minutes, without waiting for it
		const state = await until("the finds", async () => { const x = await app.op("byproduct.get", { chatId: chat }); return x.lastPassAt && !x.working && x; });
		await until("the count", () => page.$eval(".mfc-top-count", (n) => !n.hidden && n.textContent === "2"));
		const quiet = await page.evaluate(() => ({ noise: window.mfcNoise, focus: document.activeElement === window.mfcFocus, tab: document.querySelector('.mfc-panel .mfc-tab[aria-selected="true"]').dataset.tab }));
		await shot("16-byproduct-count");
		check("O5", "no dialog, toast or sound, focus stays where it was, no tab change", !quiet.noise.length && quiet.focus && quiet.tab === "board", quiet.noise.join() || "one number on one button");
		check("O5", "nothing in the transcript", app.messages(chat).length === said && !JSON.stringify(app.messages(chat)).includes(FINDS.video));
		const titles = state.items.map((i) => i.title);
		check("O6", "a find whose quote is not in the lesson is dropped", titles.includes(FINDS.video) && titles.includes(FINDS.metaphor) && !titles.includes(FINDS.invented), titles.join(" | "));
		const lesson = app.messages(chat).filter((m) => m.role === "assistant").flatMap((m) => m.content).map((b) => b.text ?? "").join("\n").replace(/\s+/g, " ");
		check("O6", "each one cites its passage", state.items.every((i) => lesson.includes(i.quote.replace(/\s+/g, " "))));
		check("O6", "tied to something the learner knows and the briefing has not used", state.items.some((i) => i.anchorName === "Wystawianie opcji"), state.items.map((i) => i.anchorName ?? "-").join(", "));
		const pass = (await app.requests()).filter((r) => r.system.includes("[byproduct collector]"));
		check("O5", "one pass for one turn of new material", pass.length === 1, `${pass.length} model call`);

		// Little new text: no pass.
		await app.forget(); await app.say(chat, "rozumiem"); await wait(500);
		check("O5", "a short turn starts nothing", !(await app.requests()).some((r) => r.system.includes("[byproduct collector]")));
		await click('.mfc-panel [data-tab="byproduct"]'); await wait(500);
		await shot("17-byproduct");
		check("O5", "looking clears the count", await page.$eval(".mfc-top-count", (n) => n.hidden));

		await app.op("byproduct.run", { chatId: chat });
		const twice = await until("a second pass", async () => { const x = await app.op("byproduct.get", { chatId: chat }); return !x.working && x.lastPassAt !== state.lastPassAt && x; });
		const after = twice.items.map((i) => i.title);
		check("O6", "the same idea in other words is dropped, a new one is kept", after.includes(FINDS.later) && !after.includes(FINDS.repeat), after.join(" | "));
		const palace = twice.items.find((i) => i.title === FINDS.palace)?.body ?? "";
		check("O6", "under a memory palace stands what each part means, in the lesson's own words", FACTS.every((f) => palace.includes(f)), palace.split("\n\n").at(-1)?.slice(0, 160));
		await click(".mfc-held"); await until("the new finds in the page", () => page.$eval(".mfc-panel", (n, words) => n.innerText.includes(words), FINDS.palace));
		await page.evaluate((words) => [...document.querySelectorAll(".mfc-panel [data-item]")].find((n) => n.innerText.includes(words))?.scrollIntoView({ block: "center" }), FINDS.palace); await wait(400); await shot("17b-palace");

		const saveTo = async (title, where) => {
			const at = twice.items.find((i) => i.title === title).id;
			await click(`[data-item="${at}"] [aria-label="${T("saveTo")}"]`); await clickText(T(where)); return at;
		};
		const one = await saveTo(FINDS.video, "toObsidian");
		saved = await until("the note in the vault", () => { const f = path.join(exportVault, "LearnHarness", "Z moich lekcji.md"); return fs.existsSync(f) && fs.readFileSync(f, "utf8"); });
		check("O6", "saves to Obsidian", saved.includes(FINDS.video), "LearnHarness/Z moich lekcji.md");
		await wait(300); await saveTo(FINDS.video, "toArchive");
		const inArchive = await until("the note in the Archive", () => forest.notes.find((n) => n.title === FINDS.video));
		check("O6", "saves to the Archive", inArchive.tags.includes("learnharness"), inArchive.tags.join(", "));
		await wait(300); await shot("18-byproduct-saved");
		await click(`[data-item="${one}"] [aria-label="${T("pin")}"]`);
		await until("the pin", async () => (await app.op("byproduct.pinned")).items.length === 1);
	});

	await chapter("Questions to the Archive", ["O13"], async () => {
		const question = "Na podstawie mojego archiwum: co wiem o tym, jak nawyki zmieniają tożsamość?";
		await app.forget(); forest.calls.length = 0;
		await app.say(chat, question);
		const answered = (await app.requests()).findLast((r) => r.after !== undefined);
		check("O13", "a multi-word question in a lesson finds the note", answered.after.includes("Nawyki a tożsamość"), `${forest.calls.filter((c) => c.tool === "search_notes").length} searches, at most ${forest.mostAtOnce()} at once`);
		const literal = await fetch(forest.url, { method: "POST", headers: { authorization: `Bearer ${forest.key}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_notes", arguments: { query: question } } }) }).then((r) => r.json());
		check("O13", "the server alone finds nothing for it", literal.result.structuredContent.notes.length === 0);
		await visible('[data-tool="archive_search"]'); await page.$eval('[data-tool="archive_search"]', (n) => { n.querySelector("details").open = true; n.scrollIntoView({ block: "center" }); }); await wait(300);
		await shot("19-archive");
		const all = JSON.stringify(await app.requests());
		check("O13", "a note with a password never reaches the model", !all.includes("ek123") && !all.includes(forest.key));
		// LearnHarness has free sessions only through a plugin that defines a kind. This one does nothing else.
		const other = path.join(app.run.data, "plugins", "e2e-free", "dist");
		fs.mkdirSync(other, { recursive: true });
		fs.writeFileSync(path.join(other, "manifest.json"), JSON.stringify({ apiVersion: 1, id: "e2e-free", name: "Free sessions for a test", version: "1.0.0", minAppVersion: "0.9.3", backend: "backend.cjs" }));
		fs.writeFileSync(path.join(other, "backend.cjs"), 'exports.activate = (ctx) => ctx.registerSessionKind({ id: "talk", label: "Talk", shape: "free", prompts: { free: "Talk with the learner." } });');
		await app.api("POST", "/api/plugins", { action: "refresh" }); await app.api("PUT", "/api/plugins/e2e-free", { enabled: true });
		const free = await app.newSession("Rozmowa", "e2e-free:talk");
		await app.forget(); await app.say(free, question);
		const freely = (await app.requests()).findLast((r) => r.after !== undefined);
		check("O13", "the same in a free session, with the context", !!freely?.after.includes("Nawyki a tożsamość") && freely.system.includes(GOAL));
		check("O13", "a free session can use the board as well", !!freely?.tools.includes("show_on_board"));
	});

	await chapter("On a light page", ["O16", "O17"], async () => {
		const all = await app.api("GET", "/api/settings"), look = (all.settings ?? all)?.appearance ?? {};
		await app.api("PUT", "/api/settings/appearance", { ...look, theme: "ivory" });
		try {
			await openPage(`/chat/${chat}`); await openPanel("board");
			await ask(PANEL, chat, ASKS.insulinAgain);
			const still = `${PANEL} .mfc-still`, film = `${PANEL} .mfc-film`;
			await until("a light picture", async () => await paper(still) > 200); await until("a light film", async () => await paper(film) > 200, 20_000);
			check("O17", "a light page gets light pictures and films", true, `paper ${await paper(still)} and ${await paper(film)}`);
			await wait(3000); await shot("24-light-board");
			await click(`${PANEL} [data-id="bigger"]`); await until("the wide picture", () => page.$eval(still, (n) => n.naturalWidth / n.naturalHeight > 1.6)); await wait(3500);
			check("O17", "also when it is made bigger", await paper(still) > 200); await shot("25-light-wide");
			await click(`${PANEL} [data-id="bigger"]`); await until("the compact picture", () => page.$eval(still, (n) => n.naturalWidth / n.naturalHeight < 1.3));
			for (const tab of ["context", "byproduct"]) { await openPanel(tab); await wait(600); await shot(`26-light-${tab}`); }
			await openPage(`/plugins/${id}/board`, "pl-PL", { width: 1400, height: 1100 }); await visible(".mfc-card .mfc-thumb"); await wait(6000);
			await page.$eval(".mfc-home .mfc-tabs", (n) => n.scrollIntoView({ block: "start" })); await wait(700); await shot("27-light-gallery");
		} finally { await app.api("PUT", "/api/settings/appearance", { ...look, theme: look.theme ?? "default" }); }
	});

	await chapter("Our own page", ["O12", "O16"], async () => {
		await openPage(`/plugins/${id}/board`, "pl-PL", { width: 1400, height: 1100 });
		await visible(".mfc-card .mfc-thumb"); await wait(5000);
		await page.$eval(".mfc-home .mfc-tabs", (n) => n.scrollIntoView({ block: "start" })); await wait(700);
		await shot("20-gallery");
		check("O12", "the new box stands among the others", !!(await page.$('[data-box="split_and_copy"]')), `${(await page.$$("[data-box]")).length} boxes`);
		await clickText(T("understanding"), ".mfc-home"); await visible(".mfc-node-concept");
		const graph = await app.op("board.graph"), node = graph.nodes.find((n) => n.kind === "concept" && n.label === "burnout as accumulated strain");
		await click(`[data-node="${node.id}"]`); await wait(200);
		await page.$eval(".mfc-home .mfc-tabs", (n) => n.scrollIntoView({ block: "start" })); await wait(500);
		await shot("21-graph");
		check("O12", "concepts, boxes and the numbers that worked can be seen", graph.edges.some((e) => e.kept && Object.keys(e.params).length > 3), `${graph.nodes.length} nodes, ${graph.edges.length} links`);
		await clickText(T("forgetConcept"), ".mfc-graph-detail"); await wait(200); await clickText(T("forgetSure"), ".mfc-graph-detail");
		await until("the concept to go", async () => !(await app.op("board.graph")).nodes.some((n) => n.id === node.id));
		await until("the picture to follow", () => page.evaluate((i) => !document.querySelector(`[data-node="${CSS.escape(i)}"]`), node.id));
		check("O12", "a concept can be pruned in the page", true);
	});

	await chapter(`Every box, timed`, ["O7", "O8", "O9"], async () => {
		const { boxes } = await app.op("board.boxes"), builtin = boxes.filter((b) => b.origin !== "user");
		check("O9", "at least 20 built-in boxes", builtin.filter((b) => b.origin === "builtin").length >= 20, `${builtin.length}`);
		// Something that never stood on the board: the still and the film are really made.
		const some = has("quick") ? builtin.filter((b) => ["compound_growth", "flow_field", "cycle", "diffusion", "orbit", "tree"].includes(b.id)) : builtin;
		const first = [], film = [], drags = [], bad = [];
		for (const box of some) {
			const asked = await app.op("board.show", { scope: "home", steps: [{ box: box.id }] });
			const b = await until(`${box.id}`, async () => { const x = await app.op("board.get", { scope: "home" }); return x.id === asked.id && (x.phase === "failed" || ["ready", "failed"].includes(x.steps[0].films.wide.state)) && x; }, 30_000, 40);
			if (b.steps[0].films.wide.state !== "ready" || !b.timing.firstFrame) { bad.push(`${box.id}: ${b.problem?.message ?? b.steps[0].films.wide.error}`); continue; }
			first.push(b.timing.firstFrame); film.push([b.timing.video, box.id]);
			const slider = Object.entries(box.params).find(([, p]) => p.type === "number") ?? Object.entries(box.params).find(([, p]) => p.type === "int");
			if (slider) for (let i = 1; i <= 5; i++) {
				const [name, p] = slider, at = performance.now();
				const f = await app.op("board.frame", { boardId: b.id, stepId: b.steps[0].id, params: { ...b.steps[0].params, [name]: p.min + (p.max - p.min) * i / 6 }, width: 854 });
				if (f.jpeg) drags.push(performance.now() - at);
			}
		}
		check("O7", `${some.length} boxes all draw and film`, !bad.length, bad.join("; ") || undefined);
		const slowest = film.sort((a, b) => b[0] - a[0])[0], ms = film.map(([x]) => x);
		check("O7", "first frame at most 1 s for each", Math.max(...first) <= 1000, `p50 ${quantile(first, 0.5)} ms, max ${Math.max(...first)} ms`);
		check("O7", "film at most 6 s for each", slowest[0] <= 6000, `p50 ${quantile(ms, 0.5)} ms, max ${slowest[0]} ms (${slowest[1]})`);
		check("O8", "slider frames p50 at most 150 ms over all boxes", quantile(drags, 0.5) <= 150, `p50 ${Math.round(quantile(drags, 0.5))} ms, p95 ${Math.round(quantile(drags, 0.95))} ms, ${drags.length} frames`);
		note("O7", `${some.length} boxes: frame p50 ${quantile(first, 0.5)} / max ${Math.max(...first)} ms, film p50 ${quantile(ms, 0.5)} / max ${slowest[0]} ms`);
		note("O8", `${drags.length} frames over ${some.length} boxes: p50 ${Math.round(quantile(drags, 0.5))} ms, p95 ${Math.round(quantile(drags, 0.95))} ms`);
	});

	if (has("personal")) await chapter("Boxes of an extra pack", ["O9", "O16"], async () => {
		const { boxes } = await app.op("board.boxes"), extra = boxes.filter((b) => b.origin === "pack"), credited = (selector) => page.$$eval(selector, (all) => all.map((n) => ({ text: n.innerText, links: [...n.querySelectorAll("a")].map((a) => a.href) })));
		check("O9", "the boxes of the pack stand on the shelf, each with whose work it is, and ours without", extra.length > 0 && extra.every((b) => b.pack && b.credit?.author && b.credit.licence) && !boxes.some((b) => b.origin !== "pack" && b.credit), `${boxes.filter((b) => b.origin === "builtin").length} + ${extra.length}`);
		await openPage(`/plugins/${id}/board`, "pl-PL", { width: 1400, height: 1500 }); await visible(".mfc-card");
		await click(".mfc-shelves input[type=search]"); await page.keyboard.type(extra[0].credit.author.slice(0, 8)); await wait(400);
		const cards = await credited(".mfc-card .mfc-credit"), shown = await page.$$eval(".mfc-card", (all) => all.length);
		check("O16", "in the gallery each card of the pack names author and licence, with links", shown === extra.length && cards.length === shown && cards.every((c) => c.text.includes(extra[0].credit.author) && c.text.includes(extra[0].credit.licence) && c.links.includes(extra[0].credit.url)), cards[0]?.text);
		await page.$eval(".mfc-home .mfc-tabs", (n) => n.scrollIntoView({ block: "start" })); await wait(6000); await shot("28-pack-gallery");
		for (const box of has("quick") ? extra.slice(0, 3) : extra) {
			await page.$eval(`[data-box="${box.id}"] .mfc-card-main`, (n) => n.click());
			await until(`${box.id} and its film`, async () => { const b = await app.op("board.get", { scope: "home" }); if (b?.phase === "failed") throw new Error(b.problem?.message); return b?.steps[0]?.box === box.id && b.steps.every(filmed); }, 40_000, 100);
			await until("the film in the page", () => page.$eval(".mfc-home-board .mfc-film", (n) => !n.hidden && n.currentTime > 0.2), 20_000);
			await page.$eval(".mfc-home-board .mfc-film", (n) => { n.pause(); n.currentTime = Math.max(0, n.duration - 0.05); }); await wait(500);
			const [line] = await credited(".mfc-home-board .mfc-credit");
			check("O16", `${box.id}: picture, film, and beside them whose work it is`, !!line?.text.includes(box.credit.author) && line.links.length === 2, line?.text);
			await shot(`29-pack-${box.id}`);
		}
	});

	await chapter("In English", ["O16"], async () => {
		await app.op("settings.save", { patch: { language: "en" } });
		await openPage(`/chat/${chat}`, "en-US");
		for (const tab of ["board", "context", "byproduct"]) { await openPanel(tab); await wait(700); await shot(`22-en-${tab}`, "en"); }
		await hostSettings(); await wait(500);
		await page.evaluate(() => [...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "MindsetForest Companion").at(-1)?.click()); await visible(".mfc-settings"); await wait(800);
		await shot("23-en-settings", "en");
		const missing = Object.entries(allWords).filter(([, w]) => !w.pl?.trim() || !w.en?.trim());
		check("O16", "every string in both languages, no other language on any screen", !missing.length, `${Object.keys(allWords).length} strings, ${seen.size} screens read`);
		const en = await app.op("context.testFolder", { folder: "/nowhere" }).catch((e) => e.problem.message);
		await app.op("settings.save", { patch: { language: "pl" } });
		const pl = await app.op("context.testFolder", { folder: "/nowhere" }).catch((e) => e.problem.message);
		check("O16", "the backend answers in the chosen language", en !== pl && /folder/.test(en) && /folderu/.test(pl), `"${en}" / "${pl}"`);
		await app.op("settings.save", { patch: { language: "auto" } });
	});

	await chapter("Off, on, restart, stop", ["O1", "O12"], async () => {
		await openPage(`/chat/${chat}`); await openPanel("board"); await wait(500);
		check("O1", "the engine runs", pythons().length > 0, `${pythons().length} processes`);
		// In the middle of a render: the hardest moment to clean up.
		const b = await app.op("board.get", { scope: chat }); await app.op("board.render", { boardId: b.id, stepId: b.steps[0].id, quality: "good" }); await wait(400);
		await app.enable(false);
		check("O1", "switched off in the middle of a film: no Python left", !(await until("the processes to end", () => pythons().length === 0, 5000).then(() => 0, () => pythons().length)));
		await wait(500);
		check("O1", "nothing of it left in the page", !(await page.$(".mfc-panel, [data-id=companion]")));
		await app.forget(); await app.say(chat, "jeszcze jedno");
		const bare = await lessonCall();
		check("O1", "nothing of it left in the prompt", !/show_on_board|context_lookup|archive_/.test(JSON.stringify([bare.system, bare.tools])) && !bare.system.includes(GOAL));
		await app.enable(true);
		check("O1", "switched on again", (await app.plugin()).status === "active");
		await openPage(`/chat/${chat}`); await openPanel("board");
		await visible(`${PANEL} .mfc-still`);
		const graph = JSON.stringify((await app.op("board.graph")).nodes.map((n) => n.id).sort());
		await app.op("board.frame", { boardId: b.id, stepId: b.steps[0].id, params: b.steps[0].params });
		await chrome.close(); chrome = undefined; page = undefined;
		const old = pythons().map((p) => p.pid);
		await devApp("reload");
		app = connect(profile);
		check("O1", "active after a restart of the app", (await app.plugin()).status === "active" && !(await app.plugin()).error);
		check("O1", "the old engine is gone", old.length > 0 && !pythons().some((p) => old.includes(p.pid)));
		check("O12", "graph, boards, contexts and finds are still there", JSON.stringify((await app.op("board.graph")).nodes.map((n) => n.id).sort()) === graph && (await app.op("board.get", { scope: chat }))?.id === b.id && (await app.op("context.list")).packs[0]?.on && (await app.op("byproduct.pinned")).items.length === 1);
		await app.op("board.ask", { scope: "home", text: ASKS.dna, source: "typed" });
		const drawn = await ready("home", ASKS.dna);
		check("O10", "the generated box works after the restart", drawn.steps[0].box === "split_and_copy", `${drawn.steps[0].box}, ${drawn.planBy}; engine just restarted: frame ${drawn.timing.firstFrame} ms, film ${drawn.timing.video} ms`);
		await app.forget(); await app.say(chat, "wracamy");
		check("O2", "a context stays on over a restart", (await lessonCall()).system.includes(GOAL));
	});

	await chapter("What was left behind", ["O1", "O13"], async () => {
		const log = fs.readFileSync(path.join(profile, "app.log"), "utf8"), ours = log.split("\n").filter((l) => l.includes(id));
		// The board tidies old films away meanwhile: a file that is gone holds nothing.
		const holds = (file, text) => { try { return fs.readFileSync(file).includes(text); } catch (error) { if (error.code === "ENOENT") return false; throw error; } };
		check("O13", "the key is in one file only", !log.includes(forest.key) && files(app.run.data).filter((f) => holds(f, forest.key)).every((f) => f.endsWith("credentials.json")));
		check("O1", "nothing written into the installed package", !files(path.join(app.run.data, "plugins", id, "dist")).some((f) => f.endsWith(".pyc")));
		console.log(ours.length ? `  our lines in the app's log:\n${ours.map((l) => `    ${l.slice(0, 200)}`).join("\n")}` : "  no lines of ours in the app's log");
	});
}

try {
	await begin();
	await walk();
	allProblems.push(...pageProblems);
	check("O1", "no errors in the browser's console", !allProblems.length, [...new Set(allProblems)].slice(0, 4).join(" | ") || undefined);
} finally {
	await chrome?.close().catch(() => {});
	try { await devApp("stop"); } catch (error) { console.error("stop:", error.message); }
	await forest?.close();
	// An engine whose app was ended in the middle of a film finishes its frame, sees the end of input, and leaves.
	const ended = Date.now(), gone = app && await until("", () => !pythons().length, 5000, 100).then(() => true, () => false);
	if (app) check("O1", "no process left after the app has stopped", gone, gone ? `after ${Date.now() - ended} ms` : pythons().map((p) => p.line).join());
}
if (has("no-install")) score.O15.facts.push("the installation was skipped");
console.log(`\n${"=".repeat(78)}\n${id} ${version}, ${os.platform()} ${os.arch()}, ${os.cpus().length} cores, ${Math.round((Date.now() - began) / 1000)} s, scripted model\n`);
let failed = 0;
for (const [o, s] of Object.entries(score)) {
	const state = s.failed.length ? "FAIL" : has("no-install") && o === "O15" || !s.checks ? "----" : "PASS";
	if (state === "FAIL") failed++;
	console.log(`${o.padEnd(3)} ${state}  ${TITLES[o]} (${s.checks - s.failed.length}/${s.checks})${s.facts.length ? `: ${s.facts.join("; ")}` : ""}`);
	for (const f of s.failed) console.log(`         - ${f}`);
}
console.log(`\nPictures: ${shots}`);
process.exit(failed ? 1 : 0);
