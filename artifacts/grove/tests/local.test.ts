import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { EyeLike } from "../src/local/eye";
import { isPrivateAddress } from "../src/local/files";
import { start } from "../src/local/server";
import { fakeSupabase } from "./fake-supabase";

type Up = Awaited<ReturnType<typeof start>>;
let sb: Awaited<ReturnType<typeof fakeSupabase>>, g: Up, home: string, token: string;
const base = () => `http://127.0.0.1:${g.port}`;
const eye: EyeLike = { state: "on", problem: "", picture: (f) => Promise.resolve(Float32Array.from([statSync(f).size % 7, 1, 2])), text: () => Promise.resolve(Float32Array.from([1, 1, 2])), shrink: () => Promise.resolve(null) };
const settle = async () => { for (let i = 0; i < 4; i++) await g.store.sync(); };
const api = async (p: string, body: unknown = {}, headers: Record<string, string> = { "X-Grove": "1" }) => fetch(`${base()}/api/${p}`, { method: "POST", headers, body: JSON.stringify(body) });
const rpc = async (method: string, params: object = {}) => (await fetch(`${base()}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json() as Promise<{ result: { content: { type: string; text: string; data: string; mimeType: string }[]; isError?: boolean; tools: { name: string }[]; instructions: string } }>;
const tool = async (name: string, args: object = {}) => { const r = (await rpc("tools/call", { name, arguments: args })).result; return { ...r, json: r.content[0].type === "text" && r.content[0].text.startsWith("{") ? JSON.parse(r.content[0].text) : null, said: r.content[0].text }; };

beforeAll(async () => {
  sb = await fakeSupabase();
  home = mkdtempSync(path.join(tmpdir(), "grove-"));
  g = await start({ home, web: path.join(home, "web"), port: 0, url: sb.url, key: "anon", eye, every: 3_600_000 });
  token = readFileSync(path.join(home, "agent-token"), "utf8");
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
  expect((await api("call", { method: "notes" }, { "X-Grove": "1", Origin: "https://evil.example" })).status).toBe(403);
  expect((await fetch(`${base()}/mcp`, { method: "POST", body: "{}" })).status).toBe(401);
  expect((await fetch(`${base()}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${token}`, Origin: base() }, body: "{}" })).status).toBe(401);
  const rebound = await new Promise((ok) => request({ host: "127.0.0.1", port: g.port, path: "/api/picture", headers: { Host: "evil.example" } }, (r) => ok(r.statusCode)).end());
  expect(rebound).toBe(403);
  expect((await api("call", { method: "constructor" })).status).toBe(400);
  expect((await fetch(`${base()}/api/picture?u=${encodeURIComponent("http://169.254.169.254/x.png")}`)).status).toBe(404);
  if (process.platform !== "win32") for (const f of ["session.json", "agent-token"]) expect(statSync(path.join(home, f)).mode & 0o77).toBe(0);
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
  expect((await tool("get_note", { id })).said).toMatch(/password/);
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
  expect((await fetch(`${base()}/api/picture?u=${encodeURIComponent(url)}`)).status).toBe(200);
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
it("signing out leaves nothing of the account here", async () => {
  await g.store.signOut();
  expect(g.store.mirror.notes()).toEqual([]);
  expect(readdirSync(path.join(home, "pictures"))).toEqual([]);
  expect((await tool("search", {})).said).toMatch(/sign in/);
});
