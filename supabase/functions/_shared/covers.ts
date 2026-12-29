import { fetchPreview, publicUrl } from "./page.ts";

/**
 * Pictures on Workspace cards (a course's cover, a video's frame). A picture from any site is copied
 * into the user's own storage once: the page then loads nothing from a stranger's server, the picture
 * survives a link that expires, and an agent is not limited to a list of hosts.
 */
// deno-lint-ignore no-explicit-any
type Db = any;
const BUCKET = "archive-images";
const MAX_BYTES = 4_000_000;
/** The name a copied cover has in the user's folder; the app draws nothing else. */
export const COVER = /^cover-[0-9a-f]{24}\.(?:jpg|png|webp|gif)$/;

export const coverUrl = (db: Db, user: string, file: string): string => db.storage.from(BUCKET).getPublicUrl(`${user}/${file}`).data.publicUrl;

function kindOf(b: Uint8Array): "jpg" | "png" | "webp" | "gif" | null {
  const s = String.fromCharCode(...b.subarray(0, 12));
  return s.startsWith("\xff\xd8\xff") ? "jpg" : s.startsWith("\x89PNG") ? "png" : s.startsWith("GIF8") ? "gif" : s.startsWith("RIFF") && s.slice(8) === "WEBP" ? "webp" : null;
}

/** The same picture at the size of a card, where a site is known to offer it. */
function fitted(url: string): string {
  if (/^https:\/\/img-[a-z]+\.udemycdn\.com\/course\/\d+x\d+\//.test(url)) return url.replace(/\/course\/\d+x\d+\//, "/course/480x270/");
  if (url.startsWith("https://d3njjcbhbojbot.cloudfront.net/api/utilities/v1/imageproxy/")) return `${url.split("?")[0]}?auto=format%2Ccompress&dpr=1&w=480&h=270&fit=crop`;
  return url;
}

async function download(url: string): Promise<Uint8Array> {
  let at = url;
  for (let hop = 0; hop < 4; hop++) {
    const u = publicUrl(at);
    if (!u || u.protocol !== "https:") throw new Error("not a public https address");
    const res = await fetch(u.href, { redirect: "manual", signal: AbortSignal.timeout(8000), headers: { "User-Agent": "Mozilla/5.0 (compatible; MindsetForestPreview/1.0)", Accept: "image/webp,image/png,image/jpeg,image/gif" } });
    if (res.status >= 300 && res.status < 400) { await res.body?.cancel(); at = new URL(res.headers.get("location") ?? "", u).href; continue; }
    if (!res.ok || !res.body) { await res.body?.cancel(); throw new Error(`the site answered ${res.status}`); }
    const parts: Uint8Array[] = [];
    let size = 0;
    for (const reader = res.body.getReader();;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) { await reader.cancel(); throw new Error("larger than 4 MB"); }
      parts.push(value);
    }
    const all = new Uint8Array(size);
    let i = 0;
    for (const p of parts) { all.set(p, i); i += p.length; }
    return all;
  }
  throw new Error("too many redirects");
}

/** Copies a picture into the user's storage (once for each address) and gives its file name there. Throws the reason it cannot. */
export async function keepCover(db: Db, user: string, address: string): Promise<string> {
  const url = fitted(address), hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url)));
  const name = `cover-${[...hash.subarray(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
  const { data: had } = await db.storage.from(BUCKET).list(user, { search: name, limit: 1 });
  if (COVER.test(had?.[0]?.name ?? "")) return had[0].name;
  let bytes: Uint8Array;
  try { bytes = await download(url); } catch (e) { throw new Error(e instanceof Error && e.name !== "TimeoutError" ? e.message : "the site did not answer in time"); }
  const kind = kindOf(bytes);
  if (!kind) throw new Error("it is not a PNG, JPG, WebP or GIF picture");
  const { error } = await db.storage.from(BUCKET).upload(`${user}/${name}.${kind}`, bytes, { contentType: kind === "jpg" ? "image/jpeg" : `image/${kind}`, upsert: true });
  if (error) throw new Error("it could not be stored");
  return `${name}.${kind}`;
}

/** The picture a page gives as its own; null when there is none or the site does not answer servers (Udemy). */
export async function findCover(page: string): Promise<string | null> {
  const u = publicUrl(page);
  if (!u) return null;
  const host = u.hostname.toLowerCase().replace(/^(?:www|m)\./, "");
  if (host === "udemy.com" || host.endsWith(".udemy.com")) return null;
  const video = host === "youtu.be" ? u.pathname.slice(1) : host === "youtube.com" ? u.searchParams.get("v") ?? /^\/(?:shorts|live|embed)\/([^/]+)/.exec(u.pathname)?.[1] : null;
  if (video && /^[\w-]{11}$/.test(video)) return `https://i.ytimg.com/vi/${video}/hqdefault.jpg`;
  const course = host === "coursera.org" ? /^\/learn\/([\w-]+)/.exec(u.pathname)?.[1] : null;
  try {
    if (course) { // a course's own page asks to sign in; this list of courses is public
      const r = await fetch(`https://api.coursera.org/api/courses.v1?q=slug&slug=${course}&fields=photoUrl`, { signal: AbortSignal.timeout(6000) });
      const photo = (await r.json())?.elements?.[0]?.photoUrl;
      return typeof photo === "string" && photo.startsWith("https://") ? photo : null;
    }
    const image = (await fetchPreview(u))?.image;
    return image?.startsWith("https://") ? image : null;
  } catch { return null; }
}
