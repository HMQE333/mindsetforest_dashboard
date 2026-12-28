import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { corsHeaders, getUserClient, jsonResponse, replaceDashes } from "../_shared/planner.ts";
import { autoTitle, noteText, parseVideo, readAnswer, youtubeId } from "./note.ts";

/**
 * A saved link to a video, watched once: { blockId } -> { status: "started" }, the rest in the background.
 *
 * 1. Facebook, Instagram, TikTok: Apify gives the file. It is kept in the owner's private folder
 *    (archive-library-private/<user>/video-<note>.mp4) because the platforms' own links expire.
 * 2. Gemini watches the file, or a YouTube link as it is (YouTube films are not downloaded), and
 *    writes a title, the points, what can be seen, and the speech with times.
 * 3. No file (X, a private post, a picture post): social-transcript reads what it can.
 * The note keeps the owner's words and gets the sections the Archive already shows.
 *
 * Progress is a row in link_summaries named "note:<block id>". VIDEO_BUDGET_USD (default 10) is the
 * most one user's watching may cost in a calendar month (Apify and Supadata bill on their own).
 */
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

const MODEL = Deno.env.get("VIDEO_MODEL") || "google/gemini-3.5-flash-lite";
const FEATURE = "video-read";
const BUDGET = Number(Deno.env.get("VIDEO_BUDGET_USD")) > 0 ? Number(Deno.env.get("VIDEO_BUDGET_USD")) : 10;
const MAX_FILE = 24_000_000;
const STALE_MS = 12 * 60_000;
const BUCKET = "archive-library-private";

const PROMPT = `Watch this video for the viewer's personal archive. Use both the picture and the sound. Answer in exactly this form:

TITLE: under 70 characters, what it teaches, claims or shows; never "Video about"
### POINTS
- 2 to 8 short points with the actual ideas, steps, numbers and names in it
### SHOWN
2 to 5 sentences: what can be seen (people, places, objects, actions) and any text on the screen that matters
### TRANSCRIPT
the speech, word for word, a new paragraph every 20 to 60 seconds beginning with its time as [m:ss]; write NONE when nobody speaks

TITLE, POINTS and SHOWN in the language spoken in the video (English when nobody speaks). Only what is really in the video. If it holds little, say so in one point.`;

const admin = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
type Db = ReturnType<typeof admin>;

interface Got { file: Uint8Array; cover: string | null; author: string; caption: string; duration: number | null }

/** Every web address under one of these names, wherever the scraper put it, best first. */
function find(o: unknown, names: string[]): string[] {
  const hits: [number, string][] = [];
  const walk = (v: unknown, key: string, depth: number) => {
    if (depth > 8 || v == null) return;
    if (typeof v === "string") { const i = names.indexOf(key); if (i >= 0 && /^https:\/\//.test(v)) hits.push([i, v]); return; }
    if (typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, Array.isArray(v) ? key : k, depth + 1);
  };
  walk(o, "", 0);
  return [...new Set(hits.sort((a, b) => a[0] - b[0]).map((h) => h[1]))];
}

async function apify(actor: string, input: unknown): Promise<Record<string, unknown> | null> {
  const token = Deno.env.get("APIFY_TOKEN");
  if (!token) return null;
  const res = await fetch(`https://api.apify.com/v2/acts/${actor}/run-sync-get-dataset-items?timeout=120`, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(input), signal: AbortSignal.timeout(140_000),
  });
  const items = await res.json().catch(() => null);
  if (!res.ok || !Array.isArray(items) || !items[0] || items[0].error) { console.error("apify", actor, res.status, JSON.stringify(items)?.slice(0, 300)); return null; }
  return items[0];
}

async function bytes(url: string): Promise<Uint8Array | null> {
  try {
    const own = new URL(url).hostname === "api.apify.com";
    const res = await fetch(url, { signal: AbortSignal.timeout(60_000), headers: own ? { Authorization: `Bearer ${Deno.env.get("APIFY_TOKEN")}` } : {} });
    if (!res.ok || !res.body || Number(res.headers.get("content-length")) > MAX_FILE) { void res.body?.cancel(); return null; }
    const parts: Uint8Array[] = []; let size = 0;
    for await (const p of res.body) { size += p.byteLength; if (size > MAX_FILE) return null; parts.push(p); }
    const out = new Uint8Array(size); let at = 0;
    for (const p of parts) { out.set(p, at); at += p.byteLength; }
    // An mp4 says so in its fifth to eighth byte; a login page does not.
    return String.fromCharCode(...out.subarray(4, 8)) === "ftyp" ? out : null;
  } catch { return null; }
}

/** A share link hides the reel's own address, which the scraper needs; it stands behind the redirect or the login wall. */
async function realFacebook(url: string): Promise<string> {
  if (!/facebook\.com\/share\/|fb\.watch\//i.test(url)) return url;
  try {
    const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36", "Accept-Language": "en" }, signal: AbortSignal.timeout(8000) });
    void res.body?.cancel();
    const to = /facebook\.com\/(?:login|checkpoint)/i.test(res.url) ? new URL(res.url).searchParams.get("next") ?? "" : res.url;
    return /^https:\/\/(?:[\w-]+\.)?facebook\.com\/(?:reel\/|watch\/?\?|[\w.-]+\/videos\/)/i.test(to) ? to.split("#")[0] : url;
  } catch { return url; }
}

/** The video as a file, or null when this platform or post does not give one. */
async function download(url: string): Promise<Got | null> {
  const instagram = /instagram\.com\//i.test(url), tiktok = /tiktok\.com\//i.test(url), facebook = /facebook\.com\/|fb\.watch\//i.test(url);
  const it = instagram ? await apify("apify~instagram-scraper", { directUrls: [url], resultsType: "posts", resultsLimit: 1, addParentData: false })
    : tiktok ? await apify("clockworks~tiktok-scraper", { postURLs: [url], resultsPerPage: 1, shouldDownloadVideos: true, shouldDownloadCovers: false })
    : facebook ? await apify("apify~facebook-reels-scraper", { startUrls: [{ url: await realFacebook(url) }], resultsLimit: 1 }) : null;
  if (!it) return null;
  for (const address of find(it, ["browser_native_hd_url", "playable_url_quality_hd", "videoUrl", "mediaUrls", "downloadAddr", "browser_native_sd_url", "playable_url", "video_url"]).slice(0, 4)) {
    const file = await bytes(address);
    if (!file) continue;
    const text = (...v: unknown[]) => String(v.find((x) => typeof x === "string" && x.trim()) ?? "").trim();
    // deno-lint-ignore no-explicit-any
    const x = it as any;
    const ms = Number(x.playback_video?.playable_duration_in_ms ?? x.playable_duration_in_ms) || 0;
    return {
      file, cover: text(x.displayUrl, x.videoMeta?.coverUrl, x.thumbnailUrl) || find(it, ["thumbnailImage", "preferred_thumbnail", "thumbnail", "uri"]).find((u) => !/\.mp4/i.test(u)) || null,
      author: text(x.ownerUsername, x.authorMeta?.name, x.pageName, x.user?.name, x.video_owner?.name, x.short_form_video_context?.video_owner?.name),
      caption: text(x.caption, x.text, x.message?.text, x.message),
      duration: Number(x.videoDuration ?? x.videoMeta?.duration) || (ms ? ms / 1000 : null),
    };
  }
  return null;
}

async function keepCover(db: Db, url: string | null, user: string): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) }), type = (res.headers.get("content-type") ?? "").split(";")[0];
    if (!res.ok || !/^image\/(jpeg|png|webp)$/.test(type)) return null;
    const b = new Uint8Array(await res.arrayBuffer());
    if (b.byteLength > 3_000_000) return null;
    const path = `${user}/reel-${Date.now()}-${crypto.randomUUID().slice(0, 6)}.${type === "image/jpeg" ? "jpg" : type.slice(6)}`;
    const { error } = await db.storage.from("archive-images").upload(path, b, { contentType: type });
    return error ? null : db.storage.from("archive-images").getPublicUrl(path).data.publicUrl;
  } catch { return null; }
}

const base64 = (b: Uint8Array) => { const s: string[] = []; for (let i = 0; i < b.length; i += 0x8000) s.push(String.fromCharCode(...b.subarray(i, i + 0x8000))); return btoa(s.join("")); };

async function watch(db: Db, user: string, video: string, caption: string): Promise<{ text: string; cost: number }> {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST", headers: { Authorization: `Bearer ${Deno.env.get("OPENROUTER_API_KEY")}`, "Content-Type": "application/json", "X-Title": "MindsetForest" },
    body: JSON.stringify({ model: MODEL, temperature: 0.2, max_tokens: 60_000, usage: { include: true }, messages: [{ role: "user", content: [{ type: "text", text: PROMPT + (caption ? `\n\nThe post's own caption, for names and context only:\n${caption.slice(0, 1500)}` : "") }, { type: "video_url", video_url: { url: video } }] }] }),
  });
  const body = await res.json().catch(() => null), text = String(body?.choices?.[0]?.message?.content ?? "").trim(), cost = Number(body?.usage?.cost) || 0;
  if (body?.usage) await db.from("ai_usage_log").insert({ user_id: user, feature: FEATURE, model: MODEL, prompt_tokens: Number(body.usage.prompt_tokens) || 0, completion_tokens: Number(body.usage.completion_tokens) || 0, cost_usd: cost });
  if (!res.ok || body?.error || !text) {
    const why = String(body?.error?.message ?? res.status);
    if (/token|context|too long|exceeds/i.test(why)) throw new Error("This video is too long for AI to watch in one go (about 50 minutes is the most)");
    if (/private|unavailable|not found|permission|403|404/i.test(why)) throw new Error("AI could not open this video. It may be private or removed");
    throw new Error("AI could not watch this video right now");
  }
  return { text, cost };
}

async function run(caller: NonNullable<Awaited<ReturnType<typeof getUserClient>>>, auth: string, blockId: string, url: string) {
  const db = admin(), user = caller.userId, key = `note:${blockId}`, path = `${user}/video-${blockId}.mp4`;
  const state = (p: Record<string, unknown>) => db.from("link_summaries").update(p).eq("user_id", user).eq("video_id", key);
  const call = (name: string, body: unknown) => fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/${name}`, { method: "POST", headers: { Authorization: auth, apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "", "Content-Type": "application/json" }, body: JSON.stringify(body) });
  let cost = 0, stored = false;
  try {
    const yt = youtubeId(url), got = yt ? null : await download(url);
    let n: { title: string; author: string; duration: number | null; cover: string | null; points: string[]; shown: string; transcript: string; caption: string };
    if (yt || got) {
      if (got) {
        const { error } = await db.storage.from(BUCKET).upload(path, got.file, { contentType: "video/mp4", upsert: true });
        if (error) console.error("video-read store", error.message); else stored = true;
        await state({ status: "summarizing" });
      }
      const about = yt ? await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${yt}`)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null;
      const [seen, cover] = await Promise.all([
        watch(db, user, yt ? `https://www.youtube.com/watch?v=${yt}` : `data:video/mp4;base64,${base64(got!.file)}`, got?.caption ?? about?.title ?? ""),
        keepCover(db, got?.cover ?? null, user),
      ]);
      cost = seen.cost;
      const a = readAnswer(replaceDashes(seen.text));
      if (!a.points.length && !a.transcript && !a.shown) throw new Error("AI could not make anything of this video");
      n = { ...a, title: about?.title || a.title, author: about?.author_name || got?.author || "", duration: got?.duration ?? null, cover, caption: got?.caption ?? "" };
    } else {
      let r = await (await call("social-transcript", { url })).json().catch(() => null);
      for (let i = 0; r?.status === "pending" && i < 60; i++) {
        await new Promise((ok) => setTimeout(ok, 3000));
        r = await (await call("social-transcript", { url, jobId: r.jobId })).json().catch(() => null);
      }
      if (r?.status !== "done") throw new Error(r?.error || "This video could not be read. It may be private or removed");
      n = { title: r.note.title, author: r.note.author ?? "", duration: r.note.duration ?? null, cover: r.note.cover, points: r.note.points ?? [], shown: "", transcript: r.note.transcript ?? "", caption: r.note.caption ?? "" };
      if (!n.points.length && !n.transcript && !n.caption && !n.cover) throw new Error("There was nothing to read behind this link");
    }

    // Read again and written only over that version: the note may have been edited meanwhile.
    let done = false;
    for (let i = 0; i < 4 && !done; i++) {
      const { data: now, error: gone } = await caller.client.from("archive_blocks").select("title,content,updated_at").eq("id", blockId).maybeSingle();
      if (gone) throw new Error("The note could not be saved");
      if (!now) {
        if (stored) await db.storage.from(BUCKET).remove([path]);
        await db.from("link_summaries").delete().eq("user_id", user).eq("video_id", key);
        return;
      }
      const old = String(now.title ?? ""), named = old.trim() && !/https?:\/\//.test(old) && old.trim() !== autoTitle(String(now.content));
      const { data: ok, error } = await caller.client.from("archive_blocks")
        .update({ title: named ? old : n.title || old, content: noteText({ ...n, url, old: String(now.content) }) })
        .eq("id", blockId).eq("updated_at", now.updated_at).select("id");
      if (error) throw new Error("The note could not be saved");
      done = !!ok?.length;
    }
    if (!done) throw new Error("The note kept changing while AI watched. Try again");
    await call("ai-embed-block", { action: "embed", blockId }).then((r) => r.body?.cancel(), () => undefined);
    await state({ status: "ready", error: null, title: n.title.slice(0, 300), channel: n.author.slice(0, 120), cost_usd: cost });
  } catch (e) {
    console.error("video-read", e);
    await state({ status: "error", error: (e instanceof Error ? e.message : "Something went wrong").slice(0, 300), cost_usd: cost });
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const caller = await getUserClient(req);
  if (!caller) return jsonResponse({ error: "Unauthorized" }, 401);
  if (!Deno.env.get("OPENROUTER_API_KEY")) return jsonResponse({ error: "The AI key is not set up" }, 500);
  const { blockId } = await req.json().catch(() => ({}));
  if (typeof blockId !== "string" || !/^[0-9a-f-]{36}$/i.test(blockId)) return jsonResponse({ error: "blockId required" }, 400);
  const { data: note } = await caller.client.from("archive_blocks").select("id,content").eq("id", blockId).maybeSingle();
  if (!note) return jsonResponse({ error: "The note is not there" }, 404);
  const video = parseVideo(String(note.content)), url = video?.url;
  if (!video || !url) return jsonResponse({ error: "This note is not one saved video" }, 400);
  if (video.shown) return jsonResponse({ status: "ready" }); // watched already

  const db = admin(), key = `note:${blockId}`, month = new Date(); month.setUTCDate(1); month.setUTCHours(0, 0, 0, 0);
  const { data: had } = await db.from("link_summaries").select("status,updated_at").eq("user_id", caller.userId).eq("video_id", key).maybeSingle();
  if (had && /ing$/.test(had.status) && Date.now() - Date.parse(had.updated_at) < STALE_MS) return jsonResponse({ status: "started" });
  const { data: spent, error: unknown } = await db.from("ai_usage_log").select("cost_usd").eq("user_id", caller.userId).eq("feature", FEATURE).gte("created_at", month.toISOString()).limit(5000);
  if (unknown) return jsonResponse({ error: "The month's cost could not be checked" }, 500);
  if ((spent ?? []).reduce((s, r) => s + Number(r.cost_usd), 0) >= BUDGET) return jsonResponse({ error: `This month's limit for videos ($${BUDGET}) is used up`, code: "budget" }, 429);

  const { error } = await db.from("link_summaries").upsert({ user_id: caller.userId, video_id: key, url, status: "transcribing", error: null }, { onConflict: "user_id,video_id" });
  if (error) return jsonResponse({ error: "The video could not be queued" }, 500);
  const work = run(caller, req.headers.get("Authorization")!, blockId, url);
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(work); else await work;
  return jsonResponse({ status: "started" });
});
