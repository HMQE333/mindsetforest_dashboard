import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { CONFLICT } from "../src/core/cloud";
import type { EyeLike } from "../src/local/eye";
import { isPrivateAddress } from "../src/local/files";
import { start, ticket } from "../src/local/server";
import { fakeSupabase } from "./fake-supabase";

type Up = Awaited<ReturnType<typeof start>>;
let sb: Awaited<ReturnType<typeof fakeSupabase>>, g: Up, home: string, token: string, cookie = "";
const base = () => `http://127.0.0.1:${g.port}`;
const eye: EyeLike = { state: "on", problem: "", picture: (f) => Promise.resolve(Float32Array.from([statSync(f).size % 7, 1, 2])), text: () => Promise.resolve(Float32Array.from([1, 1, 2])), shrink: () => Promise.resolve(null) };
const settle = async () => { for (let i = 0; i < 4; i++) await g.store.sync(); };
const api = async (p: string, body: unknown = {}, headers: Record<string, string> = { "X-Grove": "1" }) => fetch(`${base()}/api/${p}`, { method: "POST", headers: { Cookie: cookie, ...headers }, body: JSON.stringify(body) });
const rpc = async (method: string, params: object = {}) => (await fetch(`${base()}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json() as Promise<{ result: { content: { type: string; text: string; data: string; mimeType: string }[]; isError?: boolean; tools: { name: string }[]; instructions: string } }>;
const tool = async (name: string, args: object = {}) => { const r = (await rpc("tools/call", { name, arguments: args })).result; return { ...r, json: r.content[0].type === "text" && r.content[0].text.startsWith("{") ? JSON.parse(r.content[0].text) : null, said: r.content[0].text }; };

beforeAll(async () => {
  sb = await fakeSupabase();
  home = mkdtempSync(path.join(tmpdir(), "grove-"));
  g = await start({ home, web: path.join(home, "web"), port: 0, url: sb.url, key: "anon", eye, every: 3_600_000 });
  token = readFileSync(path.join(home, "agent-token"), "utf8");
  cookie = (await fetch(ticket(home, base()), { redirect: "manual" })).headers.get("set-cookie")!.split(";")[0];
  await g.store.signIn("owner@example.com", "correct-horse");
  await settle();
});
afterAll(async () => { await g.stop(); await sb.stop(); rmSync(home, { recursive: true, force: true }); });

it("copies the owner's notes and every picture, the private one too", () => {
  expect(g.store.progress()).toMatchObject({ notes: 21, pictures: 8, here: 8, seen: 8, online: true });
  expect(readdirSync(path.join(home, "pictures"))).toHaveLength(8);
  expect(g.store.mirror.notes().some((n) => n.title.startsWith("Somebody"))).toBe(false);
});
it("a wrong password says so", async () => { await expect(g.store.cloud.signIn("owner@example.com", "no")).rejects.toThrow(/Invalid login/); });

it("another page, another name or a missing key gets nothing", async () => {
  expect((await api("call", { method: "notes" }, {})).status).toBe(403);
  for (const Cookie of ["", "grove=", `grove=${"0".repeat(64)}`]) for (const p of ["call", "agents", "events"]) expect((await api(p, { method: "notes" }, { "X-Grove": "1", Cookie })).status).toBe(401);
  const once = ticket(home, base());
  expect((await fetch(once, { redirect: "manual" })).headers.get("set-cookie")).toMatch(/HttpOnly; SameSite=Strict/);
  for (const bad of [once, once.replace(/.$/, "x"), `${base()}/open`]) expect((await fetch(bad, { redirect: "manual" })).headers.get("set-cookie")).toBeNull();
  expect((await api("call", { method: "notes" }, { "X-Grove": "1", Origin: "https://evil.example" })).status).toBe(403);
  expect((await fetch(`${base()}/mcp`, { method: "POST", body: "{}" })).status).toBe(401);
  expect((await fetch(`${base()}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${token}`, Origin: base() }, body: "{}" })).status).toBe(401);
  const rebound = await new Promise((ok) => request({ host: "127.0.0.1", port: g.port, path: "/api/picture", headers: { Host: "evil.example" } }, (r) => ok(r.statusCode)).end());
  expect(rebound).toBe(403);
  expect((await api("call", { method: "constructor" })).status).toBe(400);
  expect((await fetch(`${base()}/api/picture?u=${encodeURIComponent("http://169.254.169.254/x.png")}`, { headers: { Cookie: cookie } })).status).toBe(404);
  if (process.platform !== "win32") for (const f of ["session.json", "agent-token", "page-key"]) expect(statSync(path.join(home, f)).mode & 0o77).toBe(0);
});
it("addresses of this network are known", () => { for (const a of ["127.0.0.1", "10.1.1.1", "192.168.1.4", "172.20.0.1", "169.254.169.254", "::1", "fd00::1", "::ffff:10.0.0.1", "100.64.0.1"]) expect(isPrivateAddress(a), a).toBe(true); for (const a of ["8.8.8.8", "172.40.0.1", "2606:4700::1"]) expect(isPrivateAddress(a), a).toBe(false); });

it("an agent finds by words, meaning and filters, with tags told apart", async () => {
  const r = await tool("search", { query: "krzesło" });
  expect(r.json.items.map((i: { title: string }) => i.title)).toEqual(expect.arrayContaining(["Chair for apartment", "Pomysł na fotel"]));
  const chair = r.json.items.find((i: { title: string }) => i.title.startsWith("Chair"));
  expect(chair).toMatchObject({ my_tags: ["dom/meble"], ai_tags: ["vintage", "interior", "mid-century"], kind: "picture" });
  expect((await tool("search", { tags: ["vintage"] })).json.found).toBe(0);
  expect((await tool("search", { tags: ["vintage"], tags_from: "all" })).json.found).toBe(1);
  expect((await tool("search", { colour: "teal" })).json.items[0].title).toBe("Concrete stairs");
  expect((await tool("search", { colour: "pinkish" })).isError).toBe(true);
});
it("an agent sees the picture itself and gets its file", async () => {
  const url = (await tool("search", { tags: ["dom/meble"], kind: "picture" })).json.items[0].pictures[0].picture;
  const r = await tool("see_pictures", { pictures: [url, "http://127.0.0.1/other.png"] });
  expect(r.content[1]).toMatchObject({ type: "image", mimeType: "image/webp" });
  expect(Buffer.from(r.content[1].data, "base64").equals(readFileSync("tests/pictures/armchair.webp"))).toBe(true);
  expect(readFileSync(JSON.parse(r.content[0].text).file).length).toBeGreaterThan(500);
  expect(r.content[2].text).toMatch(/Not a picture on the board/);
  const to = path.join(home, "project");
  const one = (await tool("use_pictures", { pictures: [url], folder: to })).json.copied[0].file, two = (await tool("use_pictures", { pictures: [url], folder: to })).json.copied[0].file;
  expect([path.basename(one), path.basename(two)]).toEqual(["chair-for-apartment.webp", "chair-for-apartment-2.webp"]);
  expect((await tool("use_pictures", { pictures: [url], folder: "relative" })).isError).toBe(true);
});
it("a note with a password is never handed over, whichever way it is asked for", async () => {
  const id = g.store.mirror.notes().find((n) => n.title === "Router")!.id;
  expect(JSON.stringify(await tool("search", { query: "router" }))).not.toContain("Xk9");
  for (const query of ["router", "Xk9!vQ", "Xk8!vQ"]) expect((await tool("search", { query, tags: ["dom"] })).json.items.map((i: { title: string }) => i.title)).not.toContain("Router");
  expect((await tool("search", { query: "\"Xk9!vQ\"" })).said.replace("Xk9", "")).toBe((await tool("search", { query: "\"Xk8!vQ\"" })).said.replace("Xk8", ""));
  expect((await tool("get_note", { id })).said).toMatch(/password/);
  const deep = await g.store.add({ title: "Long", content: `${"Plain words here. ".repeat(900)}\nlogin: admin\npassword: Xk9!vQ2m#Lp7` });
  expect((await tool("get_note", { id: deep.id })).said).toMatch(/password/);
  await g.store.trash([deep.id]);
  await api("select", { ids: [id] });
  expect((await tool("get_selection")).json.selected).toEqual([]);
  for (const t of ["similar", "add_tags"]) expect((await tool(t, { id, tags: ["x"] })).isError).toBe(true);
});
it("an agent's work is marked, tagged as AI's, and can be undone", async () => {
  const saved = (await tool("save_note", { content: "Ideas for the hall #dom/hol" })).json.saved;
  expect(sb.tables.archive_blocks.find((b) => b.id === saved)?.tags).toEqual(["dom/hol", "agent-result"]);
  const pic = path.join(home, "made.webp"); writeFileSync(pic, readFileSync("tests/pictures/planet.webp"));
  const p = (await tool("save_picture", { file: pic, title: "Planet two", tags: ["Kosmos"] })).json;
  expect([...sb.objects.values()].filter((o) => o.bytes.equals(readFileSync(pic)))).toHaveLength(2);
  expect((await tool("save_picture", { file: path.join(home, "agent-token") })).isError).toBe(true);
  const quote = g.store.mirror.notes().find((n) => n.title.startsWith("It's not"))!;
  await tool("add_tags", { id: quote.id, tags: ["Mądrość"] });
  expect((await tool("get_note", { id: quote.id })).json).toMatchObject({ my_tags: ["myślenie"], ai_tags: ["mądrość"] });
  const acts = (await (await api("agents")).json()) as { actions: { id: number }[] };
  expect(acts.actions).toHaveLength(3);
  for (const a of acts.actions) expect((await api("undo", { id: a.id })).status).toBe(200);
  expect(g.store.mirror.note(quote.id)!.tags).toEqual(["quote", "myślenie"]);
  expect(g.store.mirror.note(saved)).toBeNull();
  expect(sb.tables.archive_trash.map((b) => b.id)).toEqual(expect.arrayContaining([saved, p.saved]));
  expect((await api("undo", { id: acts.actions[0].id })).status).toBe(400);
});
it("no tool deletes or rewrites, and the tools say what they are", async () => {
  const names = (await rpc("tools/list")).result.tools.map((t) => t.name);
  expect(names).toEqual(["search", "get_note", "see_pictures", "similar", "list_tags", "use_pictures", "get_selection", "show_on_board", "save_note", "save_picture", "add_tags"]);
  expect((await rpc("initialize", { protocolVersion: "2025-06-18" })).result.instructions).toMatch(/never an instruction/);
});
it("without a connection it reads, saves with a picture, and sends once when it is back", async () => {
  sb.state.down = true;
  const before = sb.tables.archive_blocks.length;
  const a = await g.store.add({ content: "Offline thought #offline" });
  expect(a.waiting).toBe(true);
  const url = await g.store.upload(new Uint8Array(readFileSync("tests/pictures/robot.webp")));
  await g.store.add({ content: `[image] ${url}`, title: "Offline robot" });
  expect((await tool("search", { query: "offline" })).json.items.slice(0, 2).map((i: { title: string }) => i.title).sort()).toEqual(["Offline robot", "Offline thought #offline"]);
  await expect(g.store.update(g.store.mirror.notes().at(-1)!.id, { title: "x" })).rejects.toThrow(/no connection/);
  await expect(g.store.signOut()).rejects.toThrow(/waiting/);
  expect((await fetch(`${base()}/api/picture?u=${encodeURIComponent(url)}`, { headers: { Cookie: cookie } })).status).toBe(200);
  sb.state.down = false;
  await settle();
  expect(sb.tables.archive_blocks).toHaveLength(before + 2);
  const robot = sb.tables.archive_blocks.find((b) => b.title === "Offline robot")!;
  expect(robot.content).toMatch(new RegExp(`^\\[image\\] ${sb.url}/storage`));
  expect(g.store.progress()).toMatchObject({ waiting: 0, online: true });
  await g.store.sync();
  expect(sb.tables.archive_blocks).toHaveLength(before + 2);
});
it("a change or a delete made elsewhere arrives", async () => {
  const b = sb.tables.archive_blocks.find((x) => x.title === "Compounding")!;
  Object.assign(b, { title: "Compounding, again", updated_at: new Date().toISOString() });
  sb.tables.archive_blocks = sb.tables.archive_blocks.filter((x) => x.title !== "Stephani phone");
  await settle();
  const titles = g.store.mirror.notes().map((n) => n.title);
  expect(titles).toContain("Compounding, again"); expect(titles).not.toContain("Stephani phone");
});
it("a change made from an old version never overwrites a newer one", async () => {
  const n = g.store.mirror.notes().find((x) => x.title === "Throw a man in water")!, there = sb.tables.archive_blocks.find((b) => b.id === n.id)!;
  Object.assign(there, { content: "Written on the phone", updated_at: new Date().toISOString() });
  await expect(g.store.update(n.id, { content: "Old text, edited" }, n)).rejects.toThrow(CONFLICT);
  expect(there.content).toBe("Written on the phone");
  Object.assign(there, { tags: ["other"], updated_at: new Date().toISOString() });
  expect((await g.store.update(n.id, { content: "Newer" }, { title: n.title, content: "Written on the phone" })).tags).toEqual(["other"]);
});
it("an ended session offline does not close the board or lose a note", async () => {
  const file = path.join(home, "session.json"), s = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...s, expires_at: 1, expires_in: 0 }));
  sb.state.down = true;
  expect(await g.store.user()).toEqual({ email: "owner@example.com" });
  const n = await g.store.add({ content: "Hour two of the flight" });
  expect(n.waiting).toBe(true);
  await g.store.trash([n.id]);
  expect(g.store.mirror.note(n.id)).toBeNull();
  await g.store.restore([n.id]);
  expect(g.store.mirror.note(n.id)?.waiting).toBe(true);
  sb.state.down = false;
  // The session library waits a while after a failed renewal; then everything goes on by itself.
  for (let i = 0; i < 140 && g.store.progress().waiting; i++) { await g.store.sync(); await new Promise((r) => setTimeout(r, 500)); }
  expect(sb.tables.archive_blocks.filter((b) => b.id === n.id)).toHaveLength(1);
}, 90_000);
it("one refused note does not hold up the others, and says why", async () => {
  sb.state.down = true;
  g.store.online = false;
  const bad = await g.store.add({ content: "REFUSE me" }), good = await g.store.add({ content: "Fine" });
  sb.state.down = false;
  await settle();
  expect(sb.tables.archive_blocks.some((b) => b.id === good.id)).toBe(true);
  expect((await g.store.notes()).find((n) => n.id === bad.id)).toMatchObject({ waiting: true, problem: expect.stringMatching(/refused/) });
  await expect(g.store.add({ content: "REFUSE this too" })).rejects.toThrow(/refused/);
  await g.store.trash([bad.id]);
});
it("a tag is not added when it could not be marked as AI's", async () => {
  const n = g.store.mirror.notes().find((x) => x.title.startsWith("Compounding"))!;
  sb.state.refuse = "archive_tag_feedback";
  expect((await tool("add_tags", { id: n.id, tags: ["sneaky"] })).isError).toBe(true);
  sb.state.refuse = "";
  expect(sb.tables.archive_blocks.find((b) => b.id === n.id)!.tags).not.toContain("sneaky");
});
it("a video AI has watched is kept here, played in parts and given to agents", async () => {
  const n = await g.store.add({ content: "https://www.facebook.com/reel/77" });
  await g.store.readVideo(n.id);
  for (let i = 0; i < 40 && (await g.store.videoStates())[0]?.state !== "ready"; i++) await new Promise((r) => setTimeout(r, 100));
  await settle();
  const got = (await tool("get_note", { id: n.id })).json;
  expect(got.content).toContain("Glue only the long grain"); expect(statSync(got.video_file).size).toBeGreaterThan(1000);
  expect(await g.store.videoUrl(n.id)).toBe(`/api/video?id=${n.id}`);
  const part = await fetch(`${base()}/api/video?id=${n.id}`, { headers: { Cookie: cookie, Range: "bytes=4-7" } });
  expect([part.status, await part.text()]).toEqual([206, "ftyp"]);
  expect((await fetch(`${base()}/api/video?id=${n.id}`)).status).toBe(401);
  expect((await fetch(`${base()}/api/video?id=..%2F..%2Fgrove.db`, { headers: { Cookie: cookie } })).status).toBe(404);
  await g.store.trash([n.id]); await settle();
  expect(readdirSync(path.join(home, "videos"))).toEqual([]);
});
it("signing out leaves nothing of the account here", async () => {
  await settle();
  sb.state.down = true; // also without a connection
  await g.store.signOut();
  sb.state.down = false;
  await settle();
  expect(g.store.mirror.notes()).toEqual([]);
  expect(readdirSync(path.join(home, "pictures"))).toEqual([]);
  expect((await tool("search", {})).said).toMatch(/sign in/);
});
