import { createHash } from "node:crypto";
import { readFileSync, realpathSync, rmSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { afterAll, beforeAll, expect, it } from "vitest";
import { fakeSupabase, OWNER } from "./fake-supabase";

/** The real edge function (supabase/functions/mcp) with its three Archive tools, run here with Deno's two globals stood in for. */
let sb: Awaited<ReturnType<typeof fakeSupabase>>, handler: (r: Request) => Promise<Response>;
const key = `mfa_${"a1".repeat(24)}`, real = globalThis.fetch, out = path.join(import.meta.dirname, `.fake-edge-${process.pid}.mjs`);
let asked: string[] = [];
beforeAll(async () => {
  sb = await fakeSupabase();
  sb.tables.agent_keys.push({ id: "k", user_id: OWNER, name: "Test", scopes: ["read", "notes"], revoked_at: null, last_used_at: null, key_hash: createHash("sha256").update(key).digest("hex") });
  await build({
    entryPoints: [path.join(import.meta.dirname, "../../../supabase/functions/mcp/index.ts")], outfile: out, bundle: true, platform: "node", format: "esm", logLevel: "error",
    plugins: [{ name: "deno", setup(b) {
      b.onResolve({ filter: /^https:\/\/esm\.sh\/@supabase/ }, () => ({ path: realpathSync(path.join(import.meta.dirname, "../node_modules/@supabase/supabase-js/dist/index.mjs")) }));
      b.onResolve({ filter: /^https:\/\/deno\.land/ }, () => ({ path: "serve", namespace: "deno" }));
      b.onLoad({ filter: /.*/, namespace: "deno" }, () => ({ contents: "export const serve = (f) => { globalThis.__edge = f; };" }));
    } }],
  });
  // Pictures are on http in the test database; the function takes https only, so the address is changed and the path stays.
  for (const b of sb.tables.archive_blocks) b.content = String(b.content).replace("[image] http://", "[image] https://");
  for (const m of sb.tables.archive_image_meta) m.url = String(m.url).replace("http://", "https://");
  const env: Record<string, string> = { SUPABASE_URL: sb.url, SUPABASE_SERVICE_ROLE_KEY: sb.token, OPENROUTER_API_KEY: "x" };
  Object.assign(globalThis, { Deno: { env: { get: (k: string) => env[k] } } });
  globalThis.fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
    if (!String(u).startsWith("https://openrouter.ai/")) return real(u, i);
    const q = (JSON.parse(String(i?.body)) as { input: string }).input; asked.push(q);
    return Response.json({ data: [{ embedding: sb.embed(q) }] });
  }) as typeof fetch;
  await import(out);
  handler = (globalThis as unknown as { __edge: typeof handler }).__edge;
});
afterAll(async () => { globalThis.fetch = real; rmSync(out, { force: true }); await sb.stop(); });
const tool = async (name: string, args: object) => {
  const r = await handler(new Request("http://x", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }));
  return ((await r.json()) as { result: { isError?: boolean; content: { type: string; text: string; data: string; mimeType: string }[]; structuredContent: Record<string, never> } }).result;
};
const idOf = (title: string) => String(sb.tables.archive_blocks.find((b) => b.title === title)!.id);

it("finds a picture by meaning, without anyone else's notes or a password", async () => {
  const r = await tool("search_archive", { query: "krzesło" }), found = r.structuredContent.found as { title: string; pictures: { colours: string[] }[] }[];
  expect(found.map((f) => f.title)).toEqual(expect.arrayContaining(["Chair for apartment", "Pomysł na fotel"]));
  expect(found.find((f) => f.title.startsWith("Chair"))!.pictures[0].colours[0]).toBe("#bd7449");
  expect(JSON.stringify(await tool("search_archive", { query: "router" }))).not.toContain("Xk9");
  expect(JSON.stringify(await tool("search_archive", { query: "know" }))).not.toContain("Somebody");
  expect((await tool("search_archive", { query: "krzesło", only_pictures: true })).structuredContent.found).toHaveLength(1);
});
it("a query that looks like a password is not sent to the model", async () => { asked = []; await tool("search_archive", { query: "password: Xk9!vQ2m#Lp7" }); expect(asked).toEqual([]); });
it("shows the picture itself, the private one too, and refuses the rest", async () => {
  const r = await tool("see_pictures", { ids: [idOf("Chair for apartment"), idOf("Zrzut ekranu"), idOf("Router"), "00000000-0000-4000-8000-000000000500"] });
  const images = r.content.filter((c) => c.type === "image");
  expect(images.map((i) => i.mimeType)).toEqual(["image/webp", "image/webp"]);
  expect(Buffer.from(images[0].data, "base64").equals(readFileSync(path.join(import.meta.dirname, "pictures/armchair.webp")))).toBe(true);
  expect(r.content[0].text).toMatch(/password/); expect(r.content[0].text).toMatch(/Note not found/); expect(r.content[0].text).not.toContain("Xk9");
});
it("never opens a file outside the owner's folder or on another site", async () => {
  const b = sb.tables.archive_blocks.find((x) => x.title === "Chair for apartment")!, before = b.content;
  for (const u of ["https://evil.example/x.png", `https://x.co/storage/v1/object/public/archive-images/22222222/a.webp`, `https://x.co/storage/v1/object/public/archive-images/${OWNER}/%2e%2e/a.webp`]) {
    b.content = `[image] ${u}`;
    const r = await tool("see_pictures", { ids: [String(b.id)] });
    expect(r.content).toHaveLength(1); expect(r.content[0].text).toMatch(/another site/);
  }
  b.content = before;
});
it("saves a picture, marked and logged", async () => {
  const data = readFileSync(path.join(import.meta.dirname, "pictures/planet.webp")).toString("base64");
  const r = await tool("save_picture", { data, title: "From an agent", tags: ["Kosmos"] });
  expect(r.content[0].text).toContain("archive-images");
  expect(sb.tables.archive_blocks.find((b) => b.id === (r.structuredContent.id as unknown))?.tags).toEqual(["kosmos", "agent-result"]);
  expect(sb.tables.agent_actions.at(-1)).toMatchObject({ tool: "save_picture", target_table: "archive_blocks", before: null });
  expect((await tool("save_picture", { data: btoa("<svg onload=x>"), title: "x" })).isError).toBe(true);
});
