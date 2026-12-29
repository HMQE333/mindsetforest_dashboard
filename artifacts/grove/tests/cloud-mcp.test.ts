import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { edgeFunction } from "./edge";
import { fakeSupabase, OWNER } from "./fake-supabase";

/** The real edge function (supabase/functions/mcp) with its three Archive tools, run here with Deno's two globals stood in for. */
let sb: Awaited<ReturnType<typeof fakeSupabase>>, handler: (r: Request) => Promise<Response>;
const key = `mfa_${"a1".repeat(24)}`, real = globalThis.fetch;
let asked: string[] = [], got: string[] = [];
/** Other sites, as the function sees them. */
const web: Record<string, () => Response> = {};
/** The app's real address, where a thumb may come from; every request to it goes to the test database. */
const live = "https://ozmephoezqjlblamwrnk.supabase.co";
beforeAll(async () => {
  sb = await fakeSupabase();
  sb.tables.agent_keys.push({ id: "k", user_id: OWNER, name: "Test", scopes: ["read", "notes", "sessions", "widgets"], revoked_at: null, last_used_at: null, key_hash: createHash("sha256").update(key).digest("hex") });
  // Pictures are on http in the test database; the function takes https only, so the address is changed and the path stays.
  for (const b of sb.tables.archive_blocks) b.content = String(b.content).replace("[image] http://", "[image] https://");
  for (const m of sb.tables.archive_image_meta) m.url = String(m.url).replace("http://", "https://");
  globalThis.fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
    if (String(u).startsWith(live)) u = sb.url + String(u).slice(live.length);
    if (web[String(u)]) { got.push(String(u)); return web[String(u)](); }
    if (!String(u).startsWith("https://openrouter.ai/")) return real(u, i);
    const q = (JSON.parse(String(i?.body)) as { input: string }).input; asked.push(q);
    return Response.json({ data: [{ embedding: sb.embed(q) }] });
  }) as typeof fetch;
  handler = await edgeFunction("mcp", { SUPABASE_URL: live, SUPABASE_SERVICE_ROLE_KEY: sb.token, OPENROUTER_API_KEY: "x" });
});
afterAll(async () => { globalThis.fetch = real; await sb.stop(); });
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

const cover = (name: string) => () => new Response(readFileSync(path.join(import.meta.dirname, `pictures/${name}.webp`)));
const card = () => JSON.parse(String(sb.tables.agent_sessions.at(-1)!.summary)) as { items: { label: string; image?: string }[] };
it("a course card holds the real cover of every course, copied to the user's storage", async () => {
  sb.tables.agent_sessions ??= [];
  web["https://img-c.udemycdn.com/course/480x270/238026_a.jpg"] = cover("robot");
  web["https://api.coursera.org/api/courses.v1?q=slug&slug=think&fields=photoUrl"] = () => Response.json({ elements: [{ photoUrl: "https://photos.example/think.png" }] });
  web["https://photos.example/think.png"] = () => new Response(null, { status: 302, headers: { location: "https://cdn.example/think.webp" } });
  web["https://cdn.example/think.webp"] = cover("planet");
  web["https://photos.example/inside.png"] = () => new Response(null, { status: 302, headers: { location: "https://127.0.0.1/secret" } });
  web["https://photos.example/page"] = () => new Response("<svg onload=x>");
  const items = [
    { label: "Sil Lim Tao", url: "https://www.udemy.com/course-dashboard-redirect/?course_id=238026", progress: 29, image: "https://img-c.udemycdn.com/course/240x135/238026_a.jpg" },
    { label: "Think Again", url: "https://www.coursera.org/learn/think/home/welcome", progress: 24 },
    { label: "Inside", image: "https://photos.example/inside.png" }, { label: "Not a picture", image: "https://photos.example/page" },
    { label: "No cover", url: "https://www.udemy.com/course-dashboard-redirect/?course_id=1" },
  ];
  const r = (await tool("publish_widget", { key: "udemy", title: "Udemy", template: "courses", text: "Now", items })).structuredContent as Record<string, unknown>;
  expect(r).toMatchObject({ pictures: 2, without_picture: ["Inside", "Not a picture", "No cover"] });
  expect(String(r.picture_problems)).toMatch(/Inside: not a public https address/); expect(String(r.picture_problems)).toMatch(/Not a picture: it is not a PNG/);
  const first = card().items; expect(first.map((i) => !!i.image)).toEqual([true, true, false, false, false]);
  for (const i of first.slice(0, 2)) { expect(i.image).toMatch(/^cover-[0-9a-f]{24}\.webp$/); expect((await real(`${sb.url}/storage/v1/object/public/archive-images/${OWNER}/${i.image}`)).status).toBe(200); }
  // The next day without pictures: the covers stay and nothing is fetched again.
  got = []; await tool("publish_widget", { key: "udemy", title: "Udemy", template: "courses", text: "Next day", items: items.slice(0, 2).map(({ image: _, ...i }) => ({ ...i, progress: 50 })) });
  expect(card().items.map((i) => i.image)).toEqual(first.slice(0, 2).map((i) => i.image)); expect(got).toEqual([]);
});
it("words come before pictures when a card is full", async () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ label: `Course ${i}`, detail: "d".repeat(180), image: "https://img-c.udemycdn.com/course/240x135/238026_a.jpg" }));
  const r = (await tool("publish_widget", { key: "full", title: "Full", template: "courses", text: "t".repeat(1150), items })).structuredContent as Record<string, unknown>;
  expect(r.pictures).toBeGreaterThan(0); expect(r.pictures).toBeLessThan(12); expect(String(sb.tables.agent_sessions.at(-1)!.summary).length).toBeLessThanOrEqual(4000); expect(card().items).toHaveLength(12);
});
it("a widget takes thumbs from any site, and finds the ones it can", async () => {
  sb.tables.workspace_widgets ??= [];
  const source = { kind: "static", layout: "cards", items: [{ label: "A", thumb: "https://photos.example/think.png" }, { label: "B", link: "https://www.coursera.org/learn/think" }] };
  const r = await tool("create_widget", { title: "Courses", type: "list", source }); expect(r.isError).toBeFalsy();
  const items = (sb.tables.workspace_widgets.at(-1)!.source as { items: { thumb: string }[] }).items; for (const i of items) expect(i.thumb).toContain(`/archive-images/${OWNER}/cover-`);
  expect((await tool("create_widget", { title: "Bad", type: "list", source: { ...source, items: [{ label: "A", thumb: "https://photos.example/page" }] } })).isError).toBe(true);
});
