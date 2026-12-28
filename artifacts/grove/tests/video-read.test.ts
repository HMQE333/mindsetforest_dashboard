import { readFileSync, realpathSync, rmSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { parseVideo } from "../../../supabase/functions/video-read/note.ts";
import { fakeSupabase, OWNER } from "./fake-supabase";

/** The real edge function, with Apify, the model and the platforms stood in for. */
let sb: Awaited<ReturnType<typeof fakeSupabase>>, handler: (r: Request) => Promise<Response>;
const real = globalThis.fetch, out = path.join(import.meta.dirname, `.fake-video-${process.pid}.mjs`), clip = readFileSync(path.join(import.meta.dirname, "pictures/clip.mp4"));
let asked: { url: string; body: string }[] = [], item: unknown, answer: () => Response, during: () => void;
const GOOD = "TITLE: Joint a chair\n### POINTS\n- Cut first\n### SHOWN\nAn oak leg.\n### TRANSCRIPT\n[0:00] First.";
beforeAll(async () => {
  sb = await fakeSupabase();
  await build({
    entryPoints: [path.join(import.meta.dirname, "../../../supabase/functions/video-read/index.ts")], outfile: out, bundle: true, platform: "node", format: "esm", logLevel: "error",
    plugins: [{ name: "deno", setup(b) {
      b.onResolve({ filter: /^https:\/\/esm\.sh\/@supabase/ }, () => ({ path: realpathSync(path.join(import.meta.dirname, "../node_modules/@supabase/supabase-js/dist/index.mjs")) }));
      b.onResolve({ filter: /^https:\/\/deno\.land/ }, () => ({ path: "serve", namespace: "deno" }));
      b.onLoad({ filter: /.*/, namespace: "deno" }, () => ({ contents: "export const serve = (f) => { globalThis.__video = f; };" }));
    } }],
  });
  const env: Record<string, string> = { SUPABASE_URL: sb.url, SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: sb.token, OPENROUTER_API_KEY: "x", APIFY_TOKEN: "x" };
  Object.assign(globalThis, { Deno: { env: { get: (k: string) => env[k] } } });
  globalThis.fetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
    const url = String(u instanceof Request ? u.url : u);
    if (url.startsWith(sb.url) && !url.endsWith("/social-transcript")) return real(u, i);
    asked.push({ url, body: String(i?.body ?? "") });
    if (url.endsWith("/social-transcript")) return Response.json({ error: "Nothing behind this link" }, { status: 502 });
    if (url.includes("api.apify.com")) return Response.json(item ? [item] : []);
    if (url.includes("openrouter.ai")) { during(); return answer(); }
    if (url.includes("facebook.com/share")) { const r = new Response(""); Object.defineProperty(r, "url", { value: "https://www.facebook.com/login/?next=https%3A%2F%2Fwww.facebook.com%2Freel%2F555%2F" }); return r; }
    if (url.endsWith("hd.mp4")) return new Response("<html>gone</html>");
    if (url.endsWith("sd.mp4")) return new Response(clip);
    if (url.endsWith("cover.jpg")) return new Response("jpg", { headers: { "content-type": "image/jpeg" } });
    if (url.includes("oembed")) return Response.json({ title: "A talk", author_name: "Bo" });
    return new Response("", { status: 404 });
  }) as typeof fetch;
  await import(out);
  handler = (globalThis as unknown as { __video: typeof handler }).__video;
});
beforeEach(() => {
  asked = []; during = () => undefined; answer = () => Response.json({ choices: [{ message: { content: GOOD } }], usage: { prompt_tokens: 9, completion_tokens: 3, cost: 0.004 } });
  item = { playback_video: { browser_native_hd_url: "https://v.fb/hd.mp4", browser_native_sd_url: "https://v.fb/sd.mp4", playable_duration_in_ms: 42000, thumbnailImage: { uri: "https://v.fb/cover.jpg" } }, text: "cap", user: { name: "Oak" } };
  sb.tables.ai_usage_log = [];
});
afterAll(async () => { globalThis.fetch = real; rmSync(out, { force: true }); await sb.stop(); });
const save = (content: string, title = content.slice(0, 60)) => { const id = crypto.randomUUID(), now = new Date().toISOString(); sb.tables.archive_blocks.push({ id, user_id: OWNER, title, content, tags: [], pillars: [], created_at: now, updated_at: now }); return sb.tables.archive_blocks.at(-1)!; };
const watch = async (id: unknown, token = sb.token) => { const r = await handler(new Request("http://x", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ blockId: id }) })); return { ...(await r.json() as { status?: string; error?: string }), code: r.status }; };
const state = (id: unknown) => sb.tables.link_summaries.find((r) => r.video_id === `note:${id}`);

it("a share link becomes the file, the cover and the text; a bad HD file falls back to SD", async () => {
  const b = save("https://www.facebook.com/share/r/1FcgshzfwA/");
  expect(await watch(b.id)).toMatchObject({ code: 200, status: "started" });
  expect(state(b.id)).toMatchObject({ status: "ready", cost_usd: 0.004 });
  expect(asked.find((a) => a.url.includes("apify"))!.body).toContain("https://www.facebook.com/reel/555/");
  expect(sb.objects.get(`archive-library-private/${OWNER}/video-${b.id}.mp4`)!.bytes.length).toBe(clip.length);
  expect(b.title).toBe("Joint a chair");
  expect(parseVideo(String(b.content))).toMatchObject({ url: "https://www.facebook.com/share/r/1FcgshzfwA/", points: ["Cut first"], shown: "An oak leg.", transcript: "[0:00] First.", caption: "cap", duration: "0:42" });
  expect(b.content).toMatch(/\(Oak\) · 0:42\n\n\[image\] \S+\/reel-/);
  expect(sb.tables.ai_usage_log[0]).toMatchObject({ feature: "video-read", cost_usd: 0.004 });
  asked = []; expect(await watch(b.id)).toMatchObject({ status: "ready" }); expect(asked).toEqual([]);
});
it("YouTube is watched where it is; the owner's title and words stay, also when changed meanwhile", async () => {
  const b = save("https://youtu.be/dQw4w9WgXcQ", "My own title");
  during = () => Object.assign(b, { content: `for later\n${b.content}`, updated_at: "2026-12-28T10:00:00Z" });
  await watch(b.id);
  expect(asked.some((a) => a.url.includes("apify"))).toBe(false);
  expect(JSON.parse(asked.find((a) => a.url.includes("openrouter"))!.body).messages[0].content[1].video_url.url).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  expect(b.title).toBe("My own title"); expect(parseVideo(String(b.content))).toMatchObject({ comment: "for later", points: ["Cut first"] });
});
it("what cannot be read says why and leaves the note alone", async () => {
  item = null;
  const b = save("https://www.instagram.com/reel/Xy/");
  await watch(b.id);
  expect(state(b.id)).toMatchObject({ status: "error", error: "Nothing behind this link" }); expect(b.content).toBe("https://www.instagram.com/reel/Xy/");
  const c = save("https://youtu.be/dQw4w9WgXcQ"); answer = () => Response.json({ error: { message: "input token count exceeds" } }, { status: 400 });
  await watch(c.id); expect(state(c.id)!.error).toMatch(/too long/);
});
it("a note deleted meanwhile leaves nothing behind", async () => {
  const b = save("https://www.facebook.com/reel/1");
  during = () => { sb.tables.archive_blocks = sb.tables.archive_blocks.filter((x) => x !== b); };
  await watch(b.id);
  expect(state(b.id)).toBeUndefined(); expect(sb.objects.has(`archive-library-private/${OWNER}/video-${b.id}.mp4`)).toBe(false);
});
it("strangers, other notes, a running job and the month's limit are turned away", async () => {
  const b = save("https://www.facebook.com/reel/2");
  expect((await watch(b.id, "nope")).code).toBe(401);
  expect((await watch("x")).code).toBe(400);
  expect((await watch(sb.tables.archive_blocks.find((x) => x.user_id !== OWNER)!.id)).code).toBe(404);
  expect((await watch(save("just words").id)).code).toBe(400);
  sb.tables.link_summaries.push({ id: "r", user_id: OWNER, video_id: `note:${b.id}`, status: "transcribing", updated_at: new Date().toISOString() });
  expect(await watch(b.id)).toMatchObject({ status: "started" }); expect(asked).toEqual([]);
  sb.tables.ai_usage_log.push({ user_id: OWNER, feature: "video-read", cost_usd: 10, created_at: new Date().toISOString() });
  expect(await watch(save("https://www.facebook.com/reel/3").id)).toMatchObject({ code: 429 }); expect(asked).toEqual([]);
});
