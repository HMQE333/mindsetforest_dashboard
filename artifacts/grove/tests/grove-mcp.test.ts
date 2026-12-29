import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { CloudStore } from "../src/core/cloud";
import { endKey, makeKey, readAgents, setups, undoDid } from "../src/web/agents";
import { edgeFunction } from "./edge";
import { fakeSupabase, OWNER } from "./fake-supabase";

/** Grove's own MCP server (supabase/functions/grove-mcp) with the keys the MCP tab makes. */
let sb: Awaited<ReturnType<typeof fakeSupabase>>, store: CloudStore, all = "", reads = "";
const real = globalThis.fetch;
let asked: string[] = [];
beforeAll(async () => {
  sb = await fakeSupabase();
  for (const b of sb.tables.archive_blocks) b.content = String(b.content).replace("[image] http://", "[image] https://");
  for (const m of sb.tables.archive_image_meta) m.url = String(m.url).replace("http://", "https://");
  globalThis.fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
    if (!String(u).startsWith("https://openrouter.ai/")) return real(u, i);
    const q = (JSON.parse(String(i?.body)) as { input: string }).input; asked.push(q);
    return Response.json({ data: [{ embedding: sb.embed(q) }] });
  }) as typeof fetch;
  sb.edge["grove-mcp"] = await edgeFunction("grove-mcp", { SUPABASE_URL: sb.url, SUPABASE_SERVICE_ROLE_KEY: sb.token, OPENROUTER_API_KEY: "x" });
  store = new CloudStore(createClient(sb.url, "anon", { auth: { persistSession: false } }));
  await store.signIn("owner@example.com", "correct-horse");
  all = await makeKey(store.db, "Claude", true); reads = await makeKey(store.db, "Reader", false);
});
afterAll(async () => { globalThis.fetch = real; await sb.stop(); });

const post = (key: string, body: unknown) => real(`${sb.url}/functions/v1/grove-mcp`, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: typeof body === "string" ? body : JSON.stringify(body) });
const rpc = async (key: string, method: string, params: object = {}) => (await (await post(key, { jsonrpc: "2.0", id: 1, method, params })).json()) as { result: never; error?: { code: number } };
const tool = async (name: string, args: object = {}, key = all) => {
  const r = (await rpc(key, "tools/call", { name, arguments: args })).result as { isError?: boolean; content: { type: string; text: string; data: string }[] };
  return { bad: !!r.isError, text: r.content[0].text, images: r.content.filter((c) => c.type === "image"), v: r.isError ? {} as Record<string, never> : JSON.parse(r.content[0].text) as Record<string, never> };
};
const row = (title: string) => sb.tables.archive_blocks.find((b) => b.title === title)!;

it("says who it is and offers only what the key may do", async () => {
  expect((await rpc(all, "initialize", { protocolVersion: "2025-03-26" })).result).toMatchObject({ protocolVersion: "2025-03-26", serverInfo: { name: "grove" } });
  const names = async (k: string) => ((await rpc(k, "tools/list")).result as { tools: { name: string }[] }).tools.map((t) => t.name);
  expect(await names(all)).toEqual(["search", "get_note", "see_pictures", "list_tags", "save_note", "save_picture", "add_tags"]);
  expect(await names(reads)).toEqual(["search", "get_note", "see_pictures", "list_tags"]);
  const r = await tool("save_note", { content: "no" }, reads); expect(r.bad).toBe(true); expect(r.text).toMatch(/only read/);
  expect((await post(all, { jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);
  expect((await post(all, "{")).status).toBe(400);
  expect((await rpc(all, "nothing")).error?.code).toBe(-32601);
});
it("a dashboard key does not open Grove, a wrong or ended one neither", async () => {
  const other = `mfa_${"b2".repeat(24)}`;
  sb.tables.agent_keys.push({ id: "dash", user_id: OWNER, name: "Dash", scopes: ["read", "notes"], revoked_at: null, last_used_at: null, key_hash: createHash("sha256").update(other).digest("hex") });
  for (const k of [other, `mfa_${"00".repeat(24)}`, "x", ""]) expect((await post(k, { jsonrpc: "2.0", id: 1, method: "tools/list" })).status).toBe(401);
  expect((await readAgents(store.db)).keys.map((k) => k.name).sort()).toEqual(["Claude", "Reader"]);
});
it("a key of a MindsetForest account does not open Grove", async () => {
  const old = `mfa_${"c3".repeat(24)}`;
  sb.tables.agent_keys.push({ id: "old", user_id: "22222222-2222-4222-8222-222222222222", name: "Old", scopes: ["read", "grove"], revoked_at: null, last_used_at: null, key_hash: createHash("sha256").update(old).digest("hex") });
  const r = await post(old, { jsonrpc: "2.0", id: 1, method: "tools/list" }); expect(r.status).toBe(401); expect(JSON.stringify(await r.json())).toMatch(/own accounts/);
});
it("a MindsetForest account does not open Grove, and a new one is marked as Grove's", async () => {
  const other = new CloudStore(createClient(sb.url, "anon", { auth: { persistSession: false } }));
  await expect(other.signIn("old@example.com", "correct-horse")).rejects.toThrow(/no grove for this email/); expect(await other.user()).toBeNull();
  await expect(other.signUp("owner@example.com", "long-enough", "http://x")).rejects.toThrow(/already taken/);
  expect(await other.signUp("fresh@example.com", "long-enough", "http://x")).toBe(false);
  await expect(other.signIn("new@example.com", "long-enough")).rejects.toThrow(/Open the link/);
  await expect(other.newPassword("long-enough")).rejects.toThrow(/Sign in first/);
});
it("a Grove key opens nothing in the dashboard's server", async () => {
  const dash = await edgeFunction("mcp", { SUPABASE_URL: sb.url, SUPABASE_SERVICE_ROLE_KEY: sb.token });
  const ask = async (method: string, params = {}) => (await dash(new Request("http://x", { method: "POST", headers: { Authorization: `Bearer ${all}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }))).json();
  expect((await ask("tools/list")).result.tools).toEqual([]);
  expect((await ask("tools/call", { name: "get_context", arguments: {} })).result.isError).toBe(true);
  Object.assign(globalThis, { Deno: { env: { get: (k: string) => ({ SUPABASE_URL: sb.url, SUPABASE_SERVICE_ROLE_KEY: sb.token, OPENROUTER_API_KEY: "x" })[k] } } });
});
it("searches by meaning, lists the newest, and keeps passwords and other people's notes out", async () => {
  expect((await tool("search", { query: "krzesło" })).text).toContain("Chair for apartment");
  expect(((await tool("search")).v.found as unknown[]).length).toBe(12);
  expect((await tool("search", { query: "router", limit: 30 })).text).not.toContain("Xk9");
  expect((await tool("search", { query: "know" })).text).not.toContain("Somebody");
  const r = await tool("get_note", { id: row("Router").id }); expect(r.bad).toBe(true); expect(r.text).toMatch(/password/);
  expect((await tool("get_note", { id: "00000000-0000-4000-8000-000000000500" })).text).toMatch(/no note/);
  expect((await tool("get_note", { id: "x' or 1" })).bad).toBe(true);
});
it("reads a note with its pictures, and shows them", async () => {
  const id = row("Chair for apartment").id, n = await tool("get_note", { id });
  expect((n.v.pictures as { colours: string[] }[])[0].colours[0]).toBe("#bd7449");
  const seen = await tool("see_pictures", { ids: [id] });
  expect(Buffer.from(seen.images[0].data, "base64").equals(readFileSync(path.join(import.meta.dirname, "pictures/armchair.webp")))).toBe(true);
  expect((await tool("list_tags")).v.tags).toContainEqual({ tag: "dom/meble", notes: 2 });
});
it("saves once, findable at once, and it can be taken back", async () => {
  asked = [];
  const args = { content: "Lampa z papieru ryżowego", tags: ["Dom Światło"], source_url: "https://example.org/lampa" };
  const a = await tool("save_note", args), b = await tool("save_note", args);
  expect(b.v).toEqual({ saved: a.v.saved, already_there: true }); expect(asked).toHaveLength(1);
  expect(row("Lampa z papieru ryżowego")).toMatchObject({ user_id: OWNER, tags: ["dom-światło", "agent-result"], source_url: "https://example.org/lampa" });
  expect(row("Lampa z papieru ryżowego").embedding).toBeTruthy();
  const { did } = await readAgents(store.db); expect(did[0]).toMatchObject({ agent_name: "Claude", tool: "save_note", status: "done" });
  expect(JSON.stringify(did)).not.toContain("embedding");
  await undoDid(store.db, store, did[0]);
  expect(row("Lampa z papieru ryżowego")).toBeUndefined(); expect(sb.tables.archive_trash).toHaveLength(1);
  expect((await readAgents(store.db)).did[0].status).toBe("undone");
  asked = []; await tool("save_note", { content: "password: Xk9!vQ2m#Lp7" }); expect(asked).toEqual([]);
  expect((await tool("save_note", { content: "  " })).bad).toBe(true);
  expect((await tool("save_note", { content: "x", source_url: "javascript:1" })).bad).toBe(true);
});
it("saves a picture by address or bytes, not both and nothing else", async () => {
  await tool("save_picture", { title: "From the web", url: "https://example.org/a.png", note: "Nice" });
  expect(row("From the web").content).toBe("[image] https://example.org/a.png\n\nNice");
  const data = readFileSync(path.join(import.meta.dirname, "pictures/planet.webp")).toString("base64");
  expect((await tool("save_picture", { title: "Bytes", data })).text).toContain("archive-images");
  for (const x of [{}, { url: "https://a.b/c", data }, { url: "http://a.b/c" }, { url: "https://a.b/c d" }, { data: btoa("<svg onload=x>") }]) expect((await tool("save_picture", { title: "x", ...x })).bad).toBe(true);
});
it("adds tags as AI's; undo takes only those off", async () => {
  const n = row("Compounding"), r = await tool("add_tags", { id: n.id, tags: ["#Finanse", "myślenie", "agent-result"] });
  expect(r.v.added).toEqual(["finanse"]);
  expect(sb.tables.archive_tag_feedback.at(-1)).toMatchObject({ user_id: OWNER, block_id: n.id, tag: "finanse", source: "ai" });
  await store.update(String(n.id), { tags: [...(row("Compounding").tags as string[]), "mine-since"] });
  await undoDid(store.db, store, (await readAgents(store.db)).did[0]);
  expect(row("Compounding").tags).toEqual(["myślenie", "insight", "mine-since"]);
});
it("a key ends when the user ends it; the setups carry address and key", async () => {
  for (const s of setups("https://x.co/m", reads)) { expect(s.text).toContain("https://x.co/m"); expect(s.text).toContain(`Bearer ${reads}`); }
  const k = (await readAgents(store.db)).keys.find((x) => x.name === "Reader")!; expect(k.last_used_at).toBeTruthy();
  await endKey(store.db, k.id);
  expect((await post(reads, { jsonrpc: "2.0", id: 1, method: "tools/list" })).status).toBe(401);
  expect((await readAgents(store.db)).keys.map((x) => x.name)).toEqual(["Claude"]);
});
