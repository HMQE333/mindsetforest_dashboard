/**
 * The finished local app and the web build in a real browser, against the test database.
 * node tests/walk.mjs [folder for screenshots] [local|web|phone]   (after pack:local; all parts when none is named)
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { build as viteBuild } from "vite";

const root = path.resolve(import.meta.dirname, ".."), shots = path.resolve(process.argv[2] ?? path.join(tmpdir(), "grove-shots"));
const part = process.argv[3];
mkdirSync(shots, { recursive: true });
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? "playwright");
const tmp = mkdtempSync(path.join(tmpdir(), "grove-walk-"));
await build({ entryPoints: [path.join(root, "tests/fake-supabase.ts")], outfile: path.join(root, `tests/.fake-${process.pid}.mjs`), bundle: true, platform: "node", format: "esm", logLevel: "error" });
const { fakeSupabase } = await import(`./.fake-${process.pid}.mjs`);
const sb = await fakeSupabase(), port = 4800 + Math.floor(Math.random() * 900), home = path.join(tmp, "home");
const env = { ...process.env, GROVE_HOME: home, GROVE_PORT: String(port), GROVE_NO_OPEN: "1", GROVE_SUPABASE_URL: sb.url, GROVE_SUPABASE_KEY: "anon", NODE_NO_WARNINGS: "1" };
const app = spawn(process.execPath, [path.join(root, "dist-local/grove.mjs")], { env, stdio: "inherit" });
const browser = await chromium.launch();
let n = 0;
const ok = (what) => console.log(`ok ${++n}  ${what}`);
const problems = [];
const open = async (url, o = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1, colorScheme: "light", permissions: ["clipboard-read", "clipboard-write"], ...o });
  const p = await ctx.newPage(); p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => problems.push(`${url}: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error" && !/ytimg|ERR_|Failed to load resource/.test(m.text())) problems.push(`${url}: ${m.text()}`); });
  await p.goto(url);
  return p;
};
/** What the app's own icon does: an address that lets this browser in once. */
const door = () => { const what = `${Date.now()}.${Math.random().toString(16).slice(2)}`; return `http://127.0.0.1:${port}/open?t=${what}.${createHmac("sha256", readFileSync(path.join(home, "page-key"), "utf8").trim()).update(what).digest("hex")}`; };
const signIn = async (p) => { await p.getByLabel("Email").fill("owner@example.com"); await p.getByLabel("Password").fill("correct-horse"); await p.getByRole("button", { name: "Sign in" }).click(); await p.locator(".card.picture").first().waitFor(); };
const search = (p) => p.getByLabel("Search my grove");
const cards = (p) => p.locator(".grid .card:not(.new)");
const shot = async (p, name) => { await p.waitForTimeout(500); await p.screenshot({ path: path.join(shots, `${name}.png`) }); };

/** Editing must never lose or overwrite words: each of these did once. */
async function edits(p, tag) {
  const row = (t) => sb.tables.archive_blocks.find((b) => b.title === t), dialog = p.getByRole("dialog");
  const openCard = async (t) => { await p.locator(".card .open", { hasText: t }).or(p.locator(".card", { hasText: t }).locator(".open")).first().click(); await dialog.waitFor(); };
  const shut = async () => { await p.getByRole("button", { name: "Close" }).click(); await dialog.waitFor({ state: "detached" }); };
  await openCard("Saturn study");
  const head = row("Saturn study").content, long = "Rings of ice and dust. ".repeat(14).trim();
  await p.getByLabel("Text", { exact: true }).fill(long); await p.waitForTimeout(1700);
  await p.getByLabel("Text", { exact: true }).fill(`${long} More.`); await shut();
  assert.equal(row("Saturn study").content, `${head}\n\n${long} More.`); row("Saturn study").content = head; row("Saturn study").updated_at = new Date().toISOString();
  ok(`${tag}: a long note under a picture keeps the picture`);

  await openCard("The most powerful outcomes");
  Object.assign(row("Compounding"), { content: "From the phone", updated_at: new Date(Date.now() + 1000).toISOString() });
  await p.evaluate(() => window.dispatchEvent(new Event("focus")));
  await p.waitForFunction(() => document.querySelector(".stage .write").value === "From the phone", null, { timeout: 15000 });
  await p.locator(".stage .write").fill("Mine, typed here");
  Object.assign(row("Compounding"), { content: "Phone again", updated_at: new Date(Date.now() + 2000).toISOString() });
  await p.getByText("changed on another device").waitFor(); await shot(p, `${tag}-18-conflict`);
  assert.equal(row("Compounding").content, "Phone again");
  await p.getByRole("button", { name: "Keep mine" }).click(); await p.waitForTimeout(400); assert.equal(row("Compounding").content, "Mine, typed here"); await shut(); ok(`${tag}: a change from another device is taken over, or asked about`);

  await openCard("Throw a man in water"); await p.locator(".stage .write").fill("Only here so far");
  sb.state.refuse = "archive_blocks"; await p.keyboard.press("Escape"); await dialog.waitFor({ state: "detached" }); await p.getByText("Your words are kept here").waitFor(); sb.state.refuse = "";
  await openCard("Throw a man in water"); assert.equal(await p.locator(".stage .write").inputValue(), "Only here so far"); await shut(); assert.equal(row("Throw a man in water").content, "Only here so far"); ok(`${tag}: words that could not be saved are still there`);

  await openCard("Stephani phone"); await p.getByRole("button", { name: "Suggest" }).click(); await p.locator(".idea", { hasText: "idea" }).waitFor();
  await p.evaluate(() => { for (const b of document.querySelectorAll(".idea")) b.querySelector("button").click(); });
  await p.waitForTimeout(600); assert.deepEqual([...row("Stephani phone").tags].sort(), ["dom", "idea"]); await shut(); ok(`${tag}: two quick tags are both kept`);

  await p.locator("#new-note").fill("First thought"); await p.keyboard.press("Control+Enter"); await p.keyboard.type(" and a second"); await p.locator(".card.note", { hasText: "First thought" }).waitFor(); await p.waitForTimeout(300);
  assert.equal((await p.locator("#new-note").inputValue()).trim(), "and a second"); await p.locator("#new-note").fill(""); ok(`${tag}: typing on while saving loses nothing`);
}

/** Grove's own accounts: a new one, a taken email, one from MindsetForest, a lost password and a dead link. */
async function accounts(p, tag) {
  const url = p.url().split("#")[0], fill = async (email, password) => { await p.getByLabel("Email").fill(email); if (password) await p.getByLabel("Password").fill(password); };
  const alert = (t) => p.getByRole("alert").filter({ hasText: t }).waitFor(), press = (name) => p.getByRole("button", { name }).click();
  await shot(p, `${tag}-0-signin`); await fill("old@example.com", "correct-horse"); await press("Sign in"); await alert("Grove has its own accounts");
  await press("Create an account"); await fill("owner@example.com", "long-enough"); await shot(p, `${tag}-0-signup`); await press("Create account"); await alert("already taken");
  await fill("fresh@example.com", "short"); await press("Create account"); assert.equal(await p.locator("input:invalid").count(), 1);
  await fill("fresh@example.com", "long-enough"); await press("Create account"); await p.getByRole("status").filter({ hasText: "fresh@example.com" }).waitFor(); await press("Back to sign in");
  await press("Forgot password?"); await fill("owner@example.com"); await press("Send me a link"); await p.getByRole("status").waitFor();
  await p.goto("about:blank"); await p.goto(`${url}#error=access_denied&error_code=otp_expired&error_description=x`); await alert("too old");
  await p.goto("about:blank"); await p.goto(`${url}#access_token=${sb.token}&refresh_token=r&expires_in=3600&token_type=bearer&type=recovery`);
  await p.getByLabel("New password").fill("a-new-long-one"); await shot(p, `${tag}-0-newpassword`); await press("Save password"); await p.locator(".card.picture").first().waitFor(); assert.ok(!p.url().includes("access_token"));
  await p.evaluate(() => localStorage.clear()); await p.goto(url); await p.getByLabel("Email").waitFor();
  assert.ok(!(await p.locator("body").innerText()).includes("MindsetForest")); ok(`${tag}: own accounts, a new one, a taken email, a lost password`);
}

async function common(p, tag) {
  await p.getByLabel("Email").fill("owner@example.com"); await p.getByLabel("Password").fill("wrong"); await p.getByRole("button", { name: "Sign in" }).click();
  await p.getByRole("alert").filter({ hasText: "Invalid login" }).waitFor(); ok(`${tag}: a wrong password says so`);
  await signIn(p);
  await p.waitForFunction(() => document.querySelectorAll(".pic.in").length >= 8);
  assert.equal(await cards(p).count(), 21); await shot(p, `${tag}-1-board`); ok(`${tag}: 21 cards, the private screenshot too`);
  assert.equal(await p.locator(".card", { hasText: "Zrzut ekranu" }).locator("img.in").count(), 1);

  await search(p).fill("krzesło"); await p.keyboard.press("Enter");
  await p.locator(".card.picture", { hasText: "Chair for apartment" }).waitFor(); await shot(p, `${tag}-2-meaning`); ok(`${tag}: "krzesło" finds the armchair by meaning`);
  await search(p).fill("#vintage"); await p.getByText("Nothing here matches").waitFor();
  await p.getByRole("button", { name: "Filters", exact: true }).click(); await p.getByRole("button", { name: "+ AI tags" }).click();
  await p.waitForFunction(() => document.querySelectorAll(".grid .card:not(.new)").length === 1); await shot(p, `${tag}-3-ai-tags`); ok(`${tag}: an AI tag counts only with "+ AI tags"`);
  await p.getByRole("button", { name: "Clear all" }).click(); await p.waitForFunction(() => document.querySelectorAll(".grid .card:not(.new)").length === 21);
  await p.getByRole("button", { name: "Colour", exact: true }).click(); await p.getByRole("button", { name: "teal" }).click(); await p.keyboard.press("Escape");
  await p.waitForFunction(() => document.querySelectorAll(".grid .card:not(.new)").length === 1); await p.getByLabel("Remove filter teal").click(); ok(`${tag}: colour filter, taken off by its word`);
  for (const [menu, row, count] of [["Type", "Insight", 2], ["Kind", "Colours", 2], ["Area", "Career", 1], ["More", "Starred only", 1], ["When", "Today", null]]) {
    await p.getByRole("button", { name: menu, exact: true }).click(); if (menu === "Type" || menu === "Kind") await shot(p, `${tag}-4-menu-${menu}`);
    await p.locator(".drop").getByRole("button", { name: row, exact: true }).click(); await p.keyboard.press("Escape");
    if (count !== null) { await p.waitForTimeout(80); assert.equal(await cards(p).count(), count, menu); }
    await p.locator(".active button").first().click();
  }
  ok(`${tag}: type, kind, area, when and more filter`);
  await p.getByRole("button", { name: "Filters", exact: true }).click();

  await p.locator("#new-note").fill("A thought about light #dom/swiatlo"); await shot(p, `${tag}-5-writing`); await p.keyboard.press("Control+Enter");
  await p.locator(".card.note", { hasText: "A thought about light" }).waitFor();
  assert.deepEqual(sb.tables.archive_blocks.find((b) => b.title.startsWith("A thought about light")).tags, ["dom/swiatlo"]); ok(`${tag}: a note is saved with its hashtag`);
  await p.locator(".toast").getByRole("button", { name: "Undo" }).click(); await p.locator(".card.note", { hasText: "A thought about light" }).waitFor({ state: "detached" }); ok(`${tag}: and undone`);
  const before = sb.tables.archive_blocks.length;
  await p.evaluate(async (b64) => {
    const f = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "paint.webp", { type: "image/webp" }), d = new DataTransfer(); d.items.add(f);
    document.querySelector(".app").dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }));
  }, readFileSync(path.join(root, "tests/pictures/stairs.webp")).toString("base64"));
  await p.locator(".card.picture", { hasText: "paint" }).locator("img.in").waitFor(); assert.equal(sb.tables.archive_blocks.length, before + 1); ok(`${tag}: a pasted picture is uploaded and shown`);

  await p.getByRole("button", { name: "Open Chair for apartment" }).click(); await p.getByRole("dialog").waitFor();
  await p.getByText("More like this").waitFor(); await shot(p, `${tag}-6-open`); ok(`${tag}: an open card shows what is like it`);
  await p.getByRole("button", { name: "Make vintage mine" }).click(); await p.locator(".tags:not(.ai) .tag", { hasText: "vintage" }).waitFor(); ok(`${tag}: an AI tag is taken over`);
  await p.getByRole("button", { name: "Suggest" }).click(); await p.locator(".idea", { hasText: "idea" }).waitFor(); await shot(p, `${tag}-7-ideas`);
  await p.locator(".idea button", { hasText: "idea" }).click(); await p.locator(".ai .tag:not(.idea)", { hasText: "idea" }).waitFor(); ok(`${tag}: an accepted idea stays an AI tag`);
  await p.locator(".title").fill("Chair for the flat"); await p.keyboard.press("Escape"); await p.getByRole("dialog").waitFor({ state: "detached" });
  await p.waitForTimeout(300); assert.ok(sb.tables.archive_blocks.some((b) => b.title === "Chair for the flat")); ok(`${tag}: a change is saved on closing`);

  await edits(p, tag);
  await films(p, tag);
  await p.getByRole("button", { name: "Spaces", exact: true }).click(); await p.locator(".space").first().waitFor(); await shot(p, `${tag}-8-spaces`);
  await p.locator(".space", { hasText: "dom" }).first().click(); await p.locator(".space", { hasText: "meble" }).click(); await p.waitForFunction(() => document.querySelectorAll(".grid .card:not(.new)").length === 2); ok(`${tag}: a space opens its sub-space and its cards`);
  await p.locator(".active button").first().click();
  await p.getByRole("button", { name: "Map", exact: true }).click(); await p.waitForTimeout(900); await shot(p, `${tag}-9-map-spaces`);
  await p.getByRole("button", { name: "Filters", exact: true }).click(); await p.waitForTimeout(300); await shot(p, `${tag}-9b-map-filters`);
  const under = await p.evaluate(() => { const b = [...document.querySelectorAll("header button, .map button")].map((e) => e.getBoundingClientRect()).filter((r) => r.width); return b.some((x, i) => b.some((y, j) => j > i && x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1)); }); assert.equal(under, false); ok(`${tag}: no button of the map lies under another with the filters open`);
  await p.getByRole("button", { name: "Filters", exact: true }).click();
  await p.getByRole("button", { name: "Meaning", exact: true }).click(); await p.waitForTimeout(900);
  const box = await p.locator(".map canvas").boundingBox(); await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await shot(p, `${tag}-10-map-meaning`);
  await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await p.getByRole("dialog").waitFor(); await p.keyboard.press("Escape"); ok(`${tag}: the map draws and opens a card`);
  await p.locator(".map").getByRole("button", { name: "Colour" }).click(); await shot(p, `${tag}-11-map-colour`);
  await p.getByRole("button", { name: "Everything" }).click();
}

/** A saved reel is watched by AI on its own; the open card plays it and says what is in it. */
async function films(p, tag) {
  const add = async (t) => { await p.locator("#new-note").fill(t); await p.keyboard.press("Control+Enter"); await p.locator("#new-note").and(p.locator(":not([disabled])")).waitFor(); };
  const all = sb.tables.archive_blocks, row = (u) => sb.tables.archive_blocks.find((b) => b.content.includes(u));
  await add("For the workshop\nhttps://www.facebook.com/share/r/AbCd123/");
  const card = p.locator(".card.video", { hasText: "Joint a chair without screws" }); await card.locator("img.in").waitFor({ timeout: 15000 });
  assert.equal(await card.locator(".count").textContent(), "0:42"); await shot(p, `${tag}-20-video-card`); ok(`${tag}: a saved reel is watched and gets its cover, length and title`);
  await card.locator(".open").click(); await p.locator(".points li").first().waitFor();
  await p.waitForFunction(() => document.querySelector("video.film")?.readyState >= 1); await shot(p, `${tag}-21-video-open`); ok(`${tag}: the kept file plays`);
  const box = p.locator(".write.small"); assert.equal(await box.inputValue(), "For the workshop");
  await box.fill("For the workshop, on Saturday"); await p.getByText("Saved", { exact: true }).waitFor();
  const c = row("AbCd123").content; assert.ok(c.startsWith("For the workshop, on Saturday\n\nhttps://www.facebook.com/share/r/AbCd123/ (Oak Shop) · 0:42")); assert.ok(c.includes("**Transcript**\n[0:00] First")); await p.keyboard.press("Escape"); await p.getByRole("dialog").waitFor({ state: "detached" }); ok(`${tag}: editing the words keeps what AI wrote`);
  await search(p).fill("mortise"); await p.waitForFunction(() => document.querySelectorAll(".grid .card:not(.new)").length === 1); await search(p).fill(""); ok(`${tag}: words said in a video find it`);
  await add("https://www.facebook.com/reel/99private"); const bad = p.locator(".card.video", { hasText: "Chair joinery" }); await bad.waitFor(); assert.ok(!/&#/.test(await bad.textContent()));
  await bad.locator(".open").click(); await p.getByText("It may be private or removed").waitFor({ timeout: 15000 }); await p.getByRole("button", { name: "Try again" }).waitFor(); await shot(p, `${tag}-22-video-failed`); await p.keyboard.press("Escape"); await p.getByRole("dialog").waitFor({ state: "detached" }); ok(`${tag}: a video that cannot be read says why`);
  await p.getByRole("button", { name: "Settings", exact: true }).click(); await p.getByText("1 could not be watched").waitFor(); await shot(p, `${tag}-23-video-settings`);
  await p.getByRole("button", { name: "Watch 1 video" }).click(); await p.waitForFunction(() => /New videos you save here/.test(document.querySelector(".sheet").textContent), null, { timeout: 15000 });
  assert.match(row("dQw4w9WgXcQ").content, /\*\*Key points\*\*/); await p.keyboard.press("Escape"); ok(`${tag}: Settings has the rest watched, the failed one apart`);
  for (const u of ["AbCd123", "99private"]) all.splice(all.indexOf(row(u)), 1);
  await p.evaluate(() => window.dispatchEvent(new Event("focus"))); await card.waitFor({ state: "detached", timeout: 15000 });
}

try {
  for (let i = 0; i < 60 && !(await fetch(`http://127.0.0.1:${port}/icon.svg`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 200));
  if (!part || part === "local") await localPart();
  if (part !== "local") await webPart();
  assert.deepEqual(problems, []); ok("no errors in the console");
} catch (e) { console.error("FAILED", e); for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: path.join(shots, `failed-${part ?? "all"}.png`) }).catch(() => undefined); console.error(problems); process.exitCode = 1; }
finally { await browser.close(); app.kill(); await sb.stop(); rmSync(path.join(root, `tests/.fake-${process.pid}.mjs`), { force: true }); await new Promise((r) => setTimeout(r, 300)); rmSync(tmp, { recursive: true, force: true }); }

async function localPart() {
  const p = await open(door());
  await common(p, "local");

  // An agent that starts its own tools, as Claude Code does.
  const agent = spawn(process.execPath, [path.join(root, "dist-local/grove.mjs"), "mcp"], { env, stdio: ["pipe", "pipe", "inherit"] });
  const answers = new Map(); let buf = "";
  agent.stdout.on("data", (d) => { buf += d; for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) { const m = JSON.parse(buf.slice(0, i)); answers.get(m.id)?.(m); } });
  let id = 0;
  const ask = (method, params) => new Promise((r) => { const k = ++id; answers.set(k, r); agent.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: k, method, params })}\n`); });
  const tool = async (name, args = {}) => (await ask("tools/call", { name, arguments: args })).result;
  await ask("initialize", { protocolVersion: "2025-06-18" }); agent.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  await p.locator(".card.picture", { hasText: "Saturn study" }).hover(); await p.locator(".card.picture", { hasText: "Saturn study" }).getByRole("button", { name: "Select" }).click(); await shot(p, "local-12-selected"); await p.waitForTimeout(200);
  const picked = JSON.parse((await tool("get_selection")).content[0].text).selected; assert.equal(picked[0].title, "Saturn study");
  const seen = await tool("see_pictures", { pictures: [picked[0].pictures[0].picture] }); assert.equal(seen.content[1].type, "image"); ok("agent: sees the picture the user selected");
  await p.keyboard.press("Escape");
  assert.equal(JSON.parse((await tool("show_on_board", { ids: [picked[0].id] })).content[0].text).shown, true); await p.getByText("your agent wants to show you").waitFor(); assert.equal(await cards(p).count(), 1); await shot(p, "local-13-shown"); ok("agent: shows a card on the open board");
  await p.getByRole("button", { name: "Show everything" }).click();
  await tool("save_note", { content: "Found three lamps that fit", tags: ["dom"] }); await p.locator(".card", { hasText: "Found three lamps" }).waitFor(); ok("agent: a saved note appears by itself");
  await p.getByRole("button", { name: "Settings" }).click(); await p.getByText("claude mcp add grove").waitFor(); await shot(p, "local-14-settings");
  await p.locator(".did").getByRole("button", { name: "Undo" }).first().click(); await p.getByText("undone").waitFor(); await p.keyboard.press("Escape"); await p.locator(".card", { hasText: "Found three lamps" }).waitFor({ state: "detached" }); ok("agent: the user undoes it in Settings");
  agent.stdin.end();

  sb.state.down = true;
  await p.reload(); await p.locator(".card.picture img.in").first().waitFor();
  await p.locator("#new-note").fill("Written on a train"); await p.keyboard.press("Control+Enter"); await p.getByText("waiting to be sent").first().waitFor(); await shot(p, "local-15-offline"); ok("offline: the board opens, a note waits");
  sb.state.down = false;
  await p.evaluate(() => window.dispatchEvent(new Event("focus"))); await p.getByText("waiting to be sent").first().waitFor({ state: "detached", timeout: 30_000 }); assert.equal(sb.tables.archive_blocks.filter((b) => b.title === "Written on a train").length, 1); ok("back online: it is sent once");
  await p.getByRole("button", { name: "Dark", exact: true }).click(); await shot(p, "local-16-dark");
  await p.setViewportSize({ width: 390, height: 844 }); await shot(p, "local-17-phone"); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); ok("phone width: nothing sticks out");
  await p.setViewportSize({ width: 1360, height: 860 });
  await p.getByRole("button", { name: "Settings" }).click(); await p.getByRole("button", { name: /Sign out/ }).click(); await p.getByLabel("Email").waitFor(); assert.ok(!existsSync(path.join(home, "session.json"))); ok("signing out removes the session");

}

async function webPart() {
  // The web build: the same board straight from the database.
  sb.seed();
  process.env.VITE_SUPABASE_URL = sb.url; process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "anon"; delete process.env.GROVE_LOCAL;
  const web = path.join(tmp, "web");
  await viteBuild({ root, configFile: path.join(root, "vite.config.ts"), logLevel: "error", build: { outDir: web, emptyOutDir: true } });
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
  const site = createServer((q, r) => { const f = path.join(web, q.url.split("?")[0] === "/" ? "index.html" : q.url.split("?")[0]); if (!existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { "Content-Type": types[path.extname(f)] ?? "application/octet-stream" }); r.end(readFileSync(f)); });
  await new Promise((r) => site.listen(0, "127.0.0.1", r));
  if (part !== "phone") { const p = await open(`http://127.0.0.1:${site.address().port}/`); await accounts(p, "web"); await common(p, "web"); await agents(p); await p.keyboard.press("Escape"); await p.getByRole("button", { name: "Settings", exact: true }).click();
    const get = p.getByRole("link", { name: "Download the extension" }); assert.equal(await get.getAttribute("href"), "/save-to-grove.zip"); await get.scrollIntoViewIfNeeded(); await shot(p, "web-24-extension"); ok("web: Settings gives the Chrome extension"); }
  if (part !== "web") await phone(`http://127.0.0.1:${site.address().port}/`, web);
  site.closeAllConnections(); site.close();
}
/** The MCP tab, with the real server function behind it and the real Claude Code command when it is installed. */
async function agents(p) {
  const file = path.join(root, `tests/.fake-tool-${process.pid}.mjs`);
  await build({ entryPoints: [path.join(root, "tests/edge.ts")], outfile: file, bundle: true, packages: "external", platform: "node", format: "esm", logLevel: "error" });
  const { edgeFunction } = await import(file); rmSync(file);
  sb.edge["grove-mcp"] = await edgeFunction("grove-mcp", { SUPABASE_URL: sb.url, SUPABASE_SERVICE_ROLE_KEY: sb.token });
  await p.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await p.keyboard.press("Escape"); await p.getByRole("button", { name: "MCP", exact: true }).click(); await p.getByText("No agent yet.").waitFor(); await shot(p, "web-30-mcp");
  await p.getByLabel("Name of the agent").fill("Claude"); await p.getByRole("button", { name: "Make a key" }).click(); await p.getByText("Waiting for the agent's first visit").waitFor(); await shot(p, "web-31-mcp-key");
  await p.locator(".fresh").getByRole("button", { name: "Copy" }).click(); await p.getByText("Copied", { exact: true }).waitFor();
  const command = await p.evaluate(() => navigator.clipboard.readText()), key = /mfa_[0-9a-f]{48}/.exec(command)[0];
  await p.getByRole("button", { name: "Cursor" }).click(); assert.equal(JSON.parse(await p.locator(".fresh code").innerText()).mcpServers.grove.headers.Authorization, `Bearer ${key}`); ok("MCP: a key is made and is ready to paste");
  let out = "";
  if (spawnSync("claude", ["--version"]).status === 0) { // its own empty settings folder, so nothing here changes the real ones
    const run = (c) => new Promise((done) => { const x = spawn("bash", ["-c", c], { cwd: tmp, env: { PATH: process.env.PATH, HOME: tmp, CLAUDE_CONFIG_DIR: path.join(tmp, "claude") } }); let o = ""; x.stdout.on("data", (d) => (o += d)); x.stderr.on("data", (d) => (o += d)); const t = setTimeout(() => x.kill(), 30000); x.on("close", () => { clearTimeout(t); done(o); }); });
    out = await run(command); out += await run("claude mcp list"); assert.match(out, /grove.*Connected/, out);
  }
  const call = async (name, args) => (await (await fetch(`${sb.url}/functions/v1/grove-mcp`, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) })).json()).result.content[0].text;
  assert.match(await call("search", { query: "leverage" }), /Marketing/); await call("save_note", { title: "Three lamps", content: "Paper, brass, oak" });
  await p.getByText("Connected: the agent has used its key.").waitFor({ timeout: 15000 }); await p.getByRole("button", { name: "Done" }).click(); await p.getByText("Three lamps").waitFor({ timeout: 15000 }); await shot(p, "web-32-mcp-did");
  ok(`MCP: ${out ? "Claude Code connects with the pasted command, " : ""}the tab shows who was here and what they did`);
  await p.getByRole("button", { name: "Three lamps" }).click(); await p.getByRole("dialog").waitFor(); await p.keyboard.press("Escape");
  await p.locator(".did").getByRole("button", { name: "Undo" }).click(); await p.getByText("undone").waitFor(); assert.ok(!sb.tables.archive_blocks.some((b) => b.title === "Three lamps"));
  await p.getByRole("button", { name: "Disconnect Claude" }).click(); await p.getByRole("button", { name: "Yes, disconnect" }).click(); await p.getByText("No agent yet.").waitFor();
  assert.equal((await fetch(`${sb.url}/functions/v1/grove-mcp`, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: "{}" })).status, 401); ok("MCP: undo and disconnect work");
  await p.setViewportSize({ width: 390, height: 844 }); await shot(p, "web-33-mcp-phone"); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.getByLabel("Search my grove").fill("chair"); await p.locator(".card").first().waitFor(); await p.goBack(); ok("MCP: fits a phone, searching leaves it");
}
/** "Share → Grove" on a phone: the system posts a form to the installed app. */
async function phone(url, web) {
  const m = JSON.parse(readFileSync(path.join(web, "manifest.webmanifest"), "utf8")); assert.ok(m.icons.every((i) => existsSync(path.join(web, i.src)))); assert.equal(m.share_target.action, "/share");
  sb.seed(); const all = () => sb.tables.archive_blocks, had = all().length;
  const p = await open(url, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await p.evaluate(() => { window.close = () => undefined; return navigator.serviceWorker.ready; }); await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  const share = async (o) => { await Promise.all([p.waitForURL((u) => u.pathname === "/", { waitUntil: "load" }), p.evaluate(({ picture, ...o }) => {
    const f = Object.assign(document.createElement("form"), { method: "post", action: "/share", enctype: "multipart/form-data" });
    for (const [k, v] of Object.entries(o)) f.append(Object.assign(document.createElement("input"), { name: k, value: v }));
    if (picture) { const d = new DataTransfer(), i = Object.assign(document.createElement("input"), { type: "file", name: "files" }); d.items.add(new File([Uint8Array.from(atob(picture), (c) => c.charCodeAt(0))], "a.webp", { type: "image/webp" })); i.files = d.files; f.append(i); }
    document.body.append(f); f.submit();
  }, o)]); };
  await share({ title: "Reel", text: "https://www.facebook.com/share/r/Phone1/" });
  await p.getByLabel("Email").waitFor(); assert.equal(all().length, had); await p.getByLabel("Email").fill("owner@example.com"); await p.getByLabel("Password").fill("correct-horse"); await p.getByRole("button", { name: "Sign in" }).click();
  await p.getByRole("heading", { name: "Saved" }).waitFor(); assert.equal(all().length, had + 1); ok("phone: a link shared before signing in is saved after it");
  await p.getByLabel("A few words").fill("zrobić w sobotę #dom/meble"); await shot(p, "phone-1-link"); await p.waitForTimeout(1200); await p.getByRole("button", { name: "Done" }).click(); await p.getByText("You can go back").waitFor();
  const n = all().find((b) => b.content.includes("Phone1")); assert.deepEqual(n.tags, ["dom/meble"]); assert.ok(n.content.startsWith("zrobić w sobotę #dom/meble\n\nhttps://www.facebook.com/share/r/Phone1/ (Oak Shop)")); assert.match(n.content, /Glue only/); ok("phone: words and tags are added over what AI wrote meanwhile");
  await p.getByRole("button", { name: "Open Grove" }).click(); await p.locator(".card.video").first().waitFor(); await p.waitForFunction(() => localStorage.getItem("grove.tags"));
  await share({ text: "", picture: readFileSync(path.join(root, "tests/pictures/robot.webp")).toString("base64") });
  await p.getByRole("heading", { name: "Saved" }).waitFor(); await p.locator(".share img.in").waitFor(); await p.getByRole("button", { name: "design", exact: true }).click(); await shot(p, "phone-2-picture"); await p.getByRole("button", { name: "Done" }).click(); await p.getByText("You can go back").waitFor();
  assert.ok(all().some((b) => /^\[image\] /.test(b.content) && b.title === "Picture" && b.tags.join() === "design")); ok("phone: a picture is saved, a tag is one tap");
  sb.state.down = true; await share({ title: "A page", text: "", url: "https://example.org/a" }); await p.getByText("It is kept on this phone").waitFor({ timeout: 20000 }); await shot(p, "phone-3-offline"); sb.state.down = false;
  await p.goto(url); await p.getByRole("heading", { name: "Saved" }).waitFor({ timeout: 20000 }); assert.equal(all().filter((b) => b.title === "A page" && b.content === "https://example.org/a").length, 1);
  await p.getByRole("button", { name: "Undo" }).click(); await p.getByRole("heading", { name: "Taken back" }).waitFor(); assert.ok(!all().some((b) => b.title === "A page")); ok("phone: without a connection it waits and is saved once, and can be taken back");
  // The board under a finger: a hold selects, a tap opens, a scroll does neither.
  sb.seed(); await p.goto(url); await p.locator(".card.picture").first().waitFor(); await p.waitForTimeout(800); await shot(p, "phone-4-board");
  const cdp = await p.context().newCDPSession(p), touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const card = p.locator(".card.picture").first(), tick = card.locator(".tick"), seen = () => tick.evaluate((e) => getComputedStyle(e).opacity);
  const press = async (ms, by = 0) => { const b = await card.boundingBox(), x = b.x + b.width - 20, y = b.y + 20; await touch("touchStart", x, y); for (let i = 1; i <= 5 && by; i++) await touch("touchMove", x, y + (by * i) / 5); await p.waitForTimeout(ms); await touch("touchEnd"); await p.waitForTimeout(350); };
  assert.equal(await seen(), "0"); await press(700, -60); assert.equal(await p.locator(".selbar").count(), 0); assert.equal(await p.getByRole("dialog").count(), 0); await p.evaluate(() => scrollTo(0, 0));
  await press(700); await p.getByText("1 selected").waitFor(); assert.equal(await p.getByRole("dialog").count(), 0); assert.equal(await seen(), "1"); await shot(p, "phone-5-held"); assert.ok(await p.evaluate(() => { const r = document.querySelector(".selbar button:last-child").getBoundingClientRect(); return r.right <= innerWidth && r.width >= 40; }));
  await press(40); await p.locator(".selbar").waitFor({ state: "detached" }); assert.equal(await seen(), "0");
  await press(40); await p.getByRole("dialog").waitFor(); ok("phone: holding a card selects it, a tap opens it, scrolling does neither"); await shot(p, "phone-6-open");
  const small = (within) => p.evaluate((w) => [...document.querySelectorAll(`${w} button, ${w} input:not([type=checkbox])`)].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.height < 40 || r.width < 36) && !e.closest(".like") && !e.matches(".tick"); }).map((e) => `${e.ariaLabel || e.innerText} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`), within);
  assert.deepEqual(await small(".detail"), []); await p.getByRole("button", { name: "Close" }).click(); assert.deepEqual(await small("nav"), []);
  for (const name of ["Spaces", "Map", "MCP"]) { await p.getByRole("button", { name, exact: true }).click(); await p.waitForTimeout(500); assert.deepEqual(await small("main"), [], name); await shot(p, `phone-7-${name}`); }
  await p.getByRole("button", { name: "Everything" }).click(); await p.setViewportSize({ width: 320, height: 640 }); await shot(p, "phone-8-narrow"); assert.ok(await p.evaluate(() => [...document.querySelectorAll("nav small")].every((e) => e.scrollWidth <= e.parentElement.clientWidth))); ok("phone: everything to press is as large as a fingertip, the bar is labelled");
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}
