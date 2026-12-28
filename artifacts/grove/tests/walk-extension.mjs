/** The packed extension in a real Chrome, on test pages and the test database. node tests/walk-extension.mjs [folder for screenshots] */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { build } from "esbuild";

const root = path.resolve(import.meta.dirname, ".."), tmp = mkdtempSync(path.join(tmpdir(), "grove-ext-")), shots = path.resolve(process.argv[2] ?? path.join(tmp, "shots")), fake = path.join(root, `tests/.fake-${process.pid}.mjs`);
mkdirSync(shots, { recursive: true });
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? "playwright");
await build({ entryPoints: [path.join(root, "tests/fake-supabase.ts")], outfile: fake, bundle: true, platform: "node", format: "esm", logLevel: "error" });
const { fakeSupabase } = await import(fake), sb = await fakeSupabase(), blocks = () => sb.tables.archive_blocks;
execFileSync(process.execPath, [path.join(root, "scripts/pack-extension.mjs"), tmp], { env: { ...process.env, VITE_SUPABASE_URL: sb.url, VITE_SUPABASE_PUBLISHABLE_KEY: "anon" }, stdio: "ignore" });
// Only pictures at an https address go to AI; the test database has none.
const packed = path.join(tmp, "save-to-grove/worker.js"); writeFileSync(packed, readFileSync(packed, "utf8").replaceAll('startsWith("https://")', 'startsWith("http")'));
const chair = readFileSync(path.join(root, "tests/pictures/armchair.webp"));
// A page as strict as they come: no frames, scripts or styles but its own, and a dialog on top.
const site = createServer((q, r) => {
  if (q.url.startsWith("/chair")) { const ok = !q.url.includes("no"); r.writeHead(ok ? 200 : 403, { "Content-Type": ok ? "application/octet-stream" : "text/html" }); return r.end(ok ? chair : "no"); }
  r.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-src 'none'" });
  r.end(`<title>(2) Oak chairs, a guide</title><style>body{font:18px Georgia;margin:60px;max-width:640px}iframe{display:none!important}</style><h1>Oak chairs</h1><p id="p">Measure twice,<br>cut once.</p><img src="/chair.webp" alt="Brown armchair" width="200"><p><a href="https://l.facebook.com/l.php?u=https%3A%2F%2Foak.shop%2Fchair%3Ffbclid%3D1">a chair</a></p><script>window.keys=[];addEventListener("keydown",e=>keys.push(e.key))</script>`);
});
await new Promise((ok) => site.listen(0, "127.0.0.1", ok));
const at = `http://127.0.0.1:${site.address().port}`;
let n = 0; const ok = (t) => console.log(`ok ${++n}  extension: ${t}`), problems = [];
const ctx = await chromium.launchPersistentContext(path.join(tmp, "profile"), { channel: "chromium", viewport: null, args: ["--window-size=1000,740", "--force-device-scale-factor=2", `--disable-extensions-except=${tmp}/save-to-grove`, `--load-extension=${tmp}/save-to-grove`] });
ctx.setDefaultTimeout(9000);
try {
  const w = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
  w.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  const id = new URL(w.url()).host;
  const until = async (f, what) => { for (let i = 0; i < 90; i++) { if (await f()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error(`Never happened: ${what}`); };
  await until(() => ctx.pages().some((p) => p.url().includes("panel.html")), "the first page after installing");
  const home = ctx.pages().find((p) => p.url().includes("panel.html"));
  await home.getByLabel("Email").waitFor(); await home.screenshot({ path: `${shots}/ext-1-signin.png` });

  const p = await ctx.newPage(); p.on("pageerror", (e) => problems.push(e.message));
  await p.goto(`${at}/guide?utm_source=x&id=4`); await p.bringToFront();
  /** What a click on the icon, the menu or a shortcut does: Chrome hands the worker the tab. */
  const fire = (what, info = {}) => w.evaluate(async ([what, info]) => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (what === "icon") chrome.action.onClicked.dispatch(tab); else if (what === "note") chrome.commands.onCommand.dispatch("note", tab); else chrome.contextMenus.onClicked.dispatch({ menuItemId: what, frameId: 0, ...info }, tab);
  }, [what, info]);
  const panel = p.frameLocator("#save-to-grove iframe"), head = (t) => panel.getByRole("heading", { name: t, exact: true });
  const gone = () => p.locator("#save-to-grove").waitFor({ state: "detached" });
  const newest = () => blocks().at(-1);
  const before = blocks().length;

  await fire("icon"); await head("Not saved yet").waitFor(); assert.equal(blocks().length, before);
  assert.equal(await panel.getByLabel("Password").count(), 0, "a password is never asked for inside a page");
  await home.getByLabel("Email").fill("owner@example.com"); await home.getByLabel("Password").fill("correct-horse"); await home.getByRole("button", { name: "Sign in" }).click();
  await home.getByRole("heading", { name: "Ready to save" }).waitFor(); await head("Saved").waitFor();
  assert.equal(blocks().length, before + 1); assert.equal(newest().content, `${at}/guide?id=4`); assert.equal(newest().title, "Oak chairs, a guide"); assert.equal(newest().source_url, `${at}/guide?id=4`);
  ok("a page saved before signing in is kept and saved after it");
  await home.screenshot({ path: `${shots}/ext-2-ready.png` });
  await gone(); ok("the panel leaves by itself");

  await fire("icon"); await head("Already saved").waitFor(); assert.equal(blocks().length, before + 1); await panel.getByRole("button", { name: "Close" }).click(); await gone(); ok("a second click makes no second note");

  await fire("picture", { srcUrl: `${at}/chair.webp` }); await head("Saved").waitFor();
  const pic = newest(); assert.match(pic.content, /^\[image\] http.*\.webp$/); assert.equal(pic.title, "Brown armchair");
  await panel.getByRole("button", { name: "home" }).or(panel.getByRole("button", { name: "dom" })).first().click(); await panel.getByLabel("A few words").fill("For the corner #chairs"); await p.screenshot({ path: `${shots}/ext-3-picture.png` });
  await panel.getByRole("button", { name: "Add" }).click(); await gone();
  assert.ok(pic.tags.includes("dom") && pic.tags.includes("chairs")); assert.match(pic.content, /For the corner/); assert.match(pic.content, /^\[image\]/);
  await until(() => sb.looked.length, "AI looks at the picture"); assert.ok(sb.looked[0].hues.includes("orange") || sb.looked[0].hues.includes("brown"), `${sb.looked[0].hues}`); ok("a picture with a tag and a few words, on a page that forbids frames");

  await fire("picture", { srcUrl: `${at}/chair-no.webp` }); await head("Not saved yet").waitFor(); await panel.getByText("did not hand over").waitFor(); await panel.getByRole("button", { name: "Close" }).click(); await gone(); ok("a picture the site refuses is said to be refused");
  await fire("link", { linkUrl: "https://l.facebook.com/l.php?u=https%3A%2F%2Foak.shop%2Fchair%3Ffbclid%3D1" }); await head("Saved").waitFor(); assert.equal(newest().content, "https://oak.shop/chair");
  await panel.getByRole("button", { name: "Undo" }).click(); await gone(); assert.ok(!blocks().some((b) => b.content === "https://oak.shop/chair")); ok("a link without its tracking, and Undo");
  await p.evaluate(() => getSelection().selectAllChildren(document.getElementById("p"))); await fire("text", { selectionText: "Measure twice, cut once." }); await head("Saved").waitFor(); assert.equal(newest().content, "Measure twice,\ncut once."); assert.equal(newest().source_url, `${at}/guide?id=4`); await panel.getByRole("button", { name: "Close" }).click(); await gone(); ok("selected text keeps its lines and where it is from");
  await fire("link", { linkUrl: "https://www.facebook.com/reel/998877" }); await panel.getByText("AI will watch").waitFor(); await until(() => sb.calls.includes("POST /functions/v1/video-read"), "AI starts on the video"); await panel.getByRole("button", { name: "Close" }).click(); await gone(); ok("a reel goes to AI at once");

  await fire("note"); const box = panel.getByLabel("Quick note"); await box.waitFor(); await until(() => p.evaluate(() => document.activeElement?.id === "save-to-grove"), "focus");
  await p.keyboard.type("Call the carpenter #dom"); assert.equal(await box.inputValue(), "Call the carpenter #dom"); assert.deepEqual(await p.evaluate(() => window.keys), [], "the page heard the typing");
  await p.keyboard.press("Escape"); await gone(); await fire("note"); await until(async () => (await box.inputValue()) === "Call the carpenter #dom", "the draft");
  await p.screenshot({ path: `${shots}/ext-4-note.png` }); await p.keyboard.press("Control+Enter"); await head("Saved").waitFor(); assert.equal(newest().content, "Call the carpenter #dom"); assert.deepEqual(newest().tags, ["dom"]); await panel.getByRole("button", { name: "Close" }).click(); await gone();
  await fire("note"); await box.waitFor(); await p.waitForTimeout(300); assert.equal(await box.inputValue(), ""); ok("a quick note by keyboard alone; a closed one is still there");
  await box.evaluate((el, b) => { const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], "a.webp", { type: "image/webp" })); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }, chair.toString("base64"));
  await panel.getByAltText("Picture 1").waitFor(); await panel.getByRole("button", { name: "Save" }).click(); await head("Saved").waitFor(); assert.match(newest().content, /^\[image\]/); await panel.getByRole("button", { name: "Close" }).click(); await gone(); ok("a pasted picture");

  sb.state.down = true; const had = blocks().length;
  await fire("note"); await box.fill("Written on a train"); await p.keyboard.press("Control+Enter"); await head("Saved for later").waitFor(); await p.screenshot({ path: `${shots}/ext-5-offline.png` });
  assert.equal(await w.evaluate(() => chrome.action.getBadgeText({})), "1");
  sb.state.down = false; await w.evaluate(() => chrome.alarms.onAlarm.dispatch({ name: "again" })); await until(() => blocks().length === had + 1, "sent later"); await w.evaluate(() => chrome.alarms.onAlarm.dispatch({ name: "again" })); await p.waitForTimeout(500);
  assert.equal(blocks().filter((b) => b.content === "Written on a train").length, 1); assert.equal(await w.evaluate(() => chrome.action.getBadgeText({})), ""); ok("without a connection it waits and is sent once");

  // Chrome's own pages take no panel.
  await p.goto("chrome://version"); const [note] = await Promise.all([ctx.waitForEvent("page"), fire("icon")]); await note.getByLabel("Quick note").fill("From a new tab"); await note.keyboard.press("Control+Enter"); await until(() => newest().content === "From a new tab", "the note from a window"); ok("on Chrome's own pages the note opens in a window");
  assert.deepEqual(problems, []); ok("no errors");
} catch (e) { console.log("FAILED", e); await ctx.pages().at(-1)?.screenshot({ path: `${shots}/ext-failed.png` }).catch(() => 0); process.exitCode = 1; }
finally { await ctx.close(); site.closeAllConnections(); site.close(); await sb.stop(); rmSync(fake, { force: true }); if (!process.argv[2]) rmSync(tmp, { recursive: true, force: true }); }
