import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { looksLikeCredential } from "../_shared/archive-tags.ts";

/**
 * The Archive for agents that can see: search by meaning over notes and pictures, the pictures
 * themselves, and saving one. Every query is limited to the key's owner by hand, because the
 * function runs with the service role. Notes that look like they hold a password never leave here.
 */
type Json = Record<string, unknown>;
interface Row { id: string; title: string; content: string; tags: string[] | null; source_url: string | null; created_at: string }
interface Meta { block_id: string; url: string; description: string | null; text_in_image: string | null; tags: string[] | null; colors: { hex: string }[] | null }
export interface Seen { [k: string]: unknown; type: "image" | "text" }
export class PictureError extends Error {}

const COLUMNS = "id,title,content,tags,source_url,created_at";
const PUBLIC = "/storage/v1/object/public/archive-images/";
const MAX_BYTES = 4 * 1024 * 1024, MAX_TOTAL = 10 * 1024 * 1024;

export const secret = (n: { title: string; content: string }, extra = "") => looksLikeCredential(`${n.title}\n\n${n.content}\n${extra}`.slice(0, 10_000));

/** The pictures of a note: addresses, and `private:` names for screenshots only the owner can open. */
export function picturesIn(content: string): string[] {
  // The same patterns as the Grove board (artifacts/grove/src/core/card.ts), https only.
  return [...new Set([
    ...[...content.matchAll(/^\[private-screenshot\] (shot-\d{10,16}-[a-f0-9]{8}\.(?:png|webp))(?=\r?\n|$)/gm)].map((m) => `private:${m[1]}`),
    ...[...content.matchAll(/\[image\]\s*(https:\/\/[^\s]+)/g)].map((m) => m[1]),
    ...[...content.matchAll(/https:\/\/[^\s<>"')\]]+\.(?:png|jpe?g|gif|webp|avif)(?=$|[\s<>"')\]?#])/gi)].map((m) => m[0]),
  ])];
}
export function pictureType(b: Uint8Array): string | null {
  const s = String.fromCharCode(...b.subarray(0, 12));
  if (s.startsWith("\x89PNG")) return "image/png";
  if (s.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (s.startsWith("GIF8")) return "image/gif";
  return s.startsWith("RIFF") && s.slice(8) === "WEBP" ? "image/webp" : null;
}
/** The path in the public bucket, when the address is a file of this user; anything else is not opened. */
function ownFile(url: string, user: string): string | null {
  const at = url.indexOf(PUBLIC);
  if (at < 0) return null;
  try {
    const path = decodeURIComponent(url.slice(at + PUBLIC.length).split(/[?#]/)[0]);
    return path.startsWith(`${user}/`) && !path.split("/").includes("..") ? path : null;
  } catch { return null; }
}
function toBase64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

async function meaning(query: string, key: string | undefined): Promise<string | null> {
  if (!key || query.length < 2 || looksLikeCredential(query)) return null;
  try {
    const r = await fetch("https://openrouter.ai/api/v1/embeddings", {
      method: "POST", signal: AbortSignal.timeout(10_000),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Title": "MindsetForest" },
      body: JSON.stringify({ model: "openai/text-embedding-3-small", input: query.slice(0, 1000) }),
    });
    return r.ok ? JSON.stringify((await r.json()).data[0].embedding) : null;
  } catch { return null; }
}

export async function searchArchive(db: SupabaseClient, user: string, a: { query: string; tag?: string; pictures: boolean; limit: number }, key?: string): Promise<Json> {
  const base = () => {
    let q = db.from("archive_blocks").select(COLUMNS).eq("user_id", user);
    if (a.tag) q = q.overlaps("tags", [...new Set([a.tag, a.tag.toLowerCase()])]);
    if (a.pictures) q = q.or("content.ilike.%[image]%,content.ilike.%[private-screenshot]%");
    return q;
  };
  const vector = await meaning(a.query, key);
  const near = (fn: string, count: number) => vector ? db.rpc(fn, { query_embedding: vector, match_user_id: user, match_threshold: 0.3, match_count: count }) : Promise.resolve({ data: [] });
  let words = base().order("created_at", { ascending: false }).limit(a.limit);
  const safe = a.query.replace(/[%_,()*"\\]/g, " ").trim();
  if (safe) words = words.or(`title.ilike.%${safe}%,content.ilike.%${safe}%`);
  const [w, notes, pics] = await Promise.all([words, near("search_archive_blocks", 20), near("search_archive_images", 40)]);
  if (w.error) throw new PictureError("Search failed");

  // Fused by place in each list: the similarities of notes and of pictures are not comparable.
  const score = new Map<string, number>();
  const add = (ids: string[], weight: number) => [...new Set(ids)].forEach((id, i) => score.set(id, (score.get(id) ?? 0) + weight / (30 + i)));
  add(((w.data ?? []) as Row[]).map((r) => r.id), 1.5);
  add(((notes.data ?? []) as { id: string }[]).map((r) => r.id), 1);
  add(((pics.data ?? []) as { block_id: string }[]).map((r) => r.block_id), 1);
  const ids = [...score].sort((x, y) => y[1] - x[1]).map(([id]) => id).slice(0, 60);
  if (!ids.length) return { found: [], by_meaning: !!vector };
  const [{ data: rows }, { data: metas }] = await Promise.all([
    base().in("id", ids),
    db.from("archive_image_meta").select("block_id,url,description,text_in_image,tags,colors").eq("user_id", user).in("block_id", ids),
  ]);
  const byId = new Map(((rows ?? []) as Row[]).map((r) => [r.id, r]));
  const found = ids.flatMap((id) => {
    const n = byId.get(id);
    if (!n) return [];
    const mine = ((metas ?? []) as Meta[]).filter((m) => m.block_id === id);
    if (secret(n, mine.map((m) => m.text_in_image ?? "").join("\n"))) return [];
    return [{
      id, title: n.title, text: n.content.slice(0, 400), tags: n.tags ?? [], source: n.source_url, saved: n.created_at,
      pictures: picturesIn(n.content).map((picture) => {
        const m = mine.find((x) => x.url === picture);
        return { picture, shows: m?.description ?? null, ai_tags: m?.tags ?? [], colours: (m?.colors ?? []).map((c) => c.hex) };
      }),
    }];
  }).slice(0, a.limit);
  return { found, by_meaning: !!vector };
}

/** The pictures of these notes as images. Only files in the user's own storage are opened; for others the address is given. */
export async function seePictures(db: SupabaseClient, user: string, ids: string[]): Promise<{ out: Json; content: Seen[] }> {
  const [{ data, error }, { data: metas }] = await Promise.all([
    db.from("archive_blocks").select(COLUMNS).eq("user_id", user).in("id", ids),
    db.from("archive_image_meta").select("block_id,url,description,text_in_image,tags,colors").eq("user_id", user).in("block_id", ids),
  ]);
  if (error) throw new PictureError("The pictures could not be read");
  const content: Seen[] = [], shown: Json[] = [];
  let total = 0;
  for (const id of ids) {
    const n = ((data ?? []) as Row[]).find((r) => r.id === id);
    if (!n) { shown.push({ id, problem: "Note not found" }); continue; }
    const mine = ((metas ?? []) as Meta[]).filter((m) => m.block_id === id);
    if (secret(n, mine.map((m) => m.text_in_image ?? "").join("\n"))) { shown.push({ id, problem: "This note looks like it holds a password, so it is not shown to agents" }); continue; }
    const pictures = picturesIn(n.content);
    if (!pictures.length) shown.push({ id, title: n.title, problem: "This note has no picture" });
    for (const picture of pictures) {
      const say = (problem: string) => shown.push({ id, title: n.title, picture, problem });
      if (content.length >= 8) { say("Left out: too many at once, ask again for this one"); continue; }
      const shot = picture.replace(/^private:/, ""), own = ownFile(picture, user);
      const file = picture.startsWith("private:")
        ? await db.storage.from("archive-library-private").download(`${user}/${shot}`)
        : own ? await db.storage.from("archive-images").download(own) : null;
      if (!file) { say("Kept on another site: open the address yourself"); continue; }
      if (file.error || !file.data) { say("The file is missing"); continue; }
      const bytes = new Uint8Array(await file.data.arrayBuffer()), mimeType = pictureType(bytes);
      if (!mimeType) { say("Not a picture format that can be shown"); continue; }
      if (bytes.length > MAX_BYTES || total + bytes.length > MAX_TOTAL) { say("Too large to send"); continue; }
      total += bytes.length;
      content.push({ type: "text", text: `Picture from "${n.title}" (${id})` }, { type: "image", data: toBase64(bytes), mimeType });
      shown.push({ id, title: n.title, picture, source: n.source_url, shows: mine.find((m) => m.url === picture)?.description ?? null });
    }
  }
  return { out: { pictures: shown }, content };
}

/** Puts a picture an agent made or found into the user's storage; the note is added by the caller. */
export async function storePicture(db: SupabaseClient, user: string, base64: string): Promise<string> {
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(base64.replace(/^data:[^,]*,/, "").replace(/\s/g, "")), (c) => c.charCodeAt(0)); } catch { throw new PictureError("data must be base64"); }
  if (bytes.length > MAX_BYTES) throw new PictureError("The picture is larger than 4 MB");
  const type = pictureType(bytes);
  if (!type) throw new PictureError("Only PNG, JPG, WebP and GIF pictures");
  const path = `${user}/agent-${crypto.randomUUID()}.${type === "image/jpeg" ? "jpg" : type.slice(6)}`;
  const { error } = await db.storage.from("archive-images").upload(path, bytes, { contentType: type });
  if (error) throw new PictureError("The picture could not be stored");
  return db.storage.from("archive-images").getPublicUrl(path).data.publicUrl;
}
