import { createClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { extractPalette, huesOf } from "@app/image-palette";
import { PRIVATE } from "../core/card";
import { CloudStore } from "../core/cloud";
import type { PictureMeta, Store, Vec } from "../core/types";

declare const __GROVE_LOCAL__: boolean;
export const LOCAL = __GROVE_LOCAL__;

/** How the page was opened from an email: to choose a new password, or by a link that no longer works. Read before the client clears the address. */
const hash = new URLSearchParams(location.hash.slice(1));
export const LANDED = LOCAL ? null : hash.get("type") === "recovery" ? "recovery" : hash.has("error_code") ? "expired" : null;
if (LANDED === "expired") history.replaceState(null, "", location.pathname + location.search);

// Both are public by design: they are in every page, and row rules guard the data.
const URL_ = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || "https://ozmephoezqjlblamwrnk.supabase.co";
const KEY = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) || "sb_publishable_WEOezHCeFNm1WhAKniVyzQ_Y0Y8jFyL";

/** Where agents reach the board (supabase/functions/grove-mcp). */
export const MCP_URL = `${URL_}/functions/v1/grove-mcp`;
export async function local<T>(path: string, body: unknown = {}): Promise<T> {
  const raw = body instanceof Blob;
  const r = await fetch(`/api/${path}`, { method: "POST", headers: { "X-Grove": "1", ...(raw ? {} : { "Content-Type": "application/json" }) }, body: raw ? body : JSON.stringify(body) })
    .catch(() => { throw new Error("Grove is not running on this computer. Start it again."); });
  const j = (await r.json()) as { error?: string } & T;
  if (!r.ok) throw new Error(j.error ?? "It did not work");
  return j;
}

export interface Backend { store: Store; upload(f: Blob): Promise<string>; watch(changed: () => void, show: (v: { query?: string; ids?: string[] }) => void): () => void }

function localBackend(): Backend {
  const store = new Proxy({} as Store, { get: (_t, method: string) => (...args: unknown[]) => local<{ value: unknown }>("call", { method, args }).then((r) => r.value) });
  return {
    store,
    upload: async (f) => (await local<{ url: string }>("upload", f)).url,
    watch(changed, show) {
      const es = new EventSource("/api/events");
      es.addEventListener("changed", changed);
      es.addEventListener("show", (e) => show(JSON.parse((e as MessageEvent<string>).data) as { query?: string; ids?: string[] }));
      const wake = () => { if (!document.hidden) void local("sync").catch(() => null); };
      window.addEventListener("focus", wake);
      return () => { es.close(); window.removeEventListener("focus", wake); };
    },
  };
}
let cloud: CloudStore | null = null;
function cloudBackend(): Backend {
  const store = (cloud ??= new CloudStore(createClient(URL_, KEY, { auth: { storageKey: "grove-auth" } }), () => localStorage.removeItem("grove-auth")));
  return {
    store,
    upload: (f) => store.upload(f, f.type),
    watch(changed) {
      let last = "", timer = 0, stopped = false;
      const look = async () => {
        clearTimeout(timer);
        if (!document.hidden) { const s = await store.stamp().catch(() => last); if (last && s !== last) changed(); last = s; }
        if (!stopped) timer = window.setTimeout(look, document.hasFocus() ? 6000 : 20000);
      };
      void look();
      window.addEventListener("focus", look);
      return () => { stopped = true; clearTimeout(timer); window.removeEventListener("focus", look); };
    },
  };
}
/** The database itself, for what only the web version does. */
export const cloudStore = (): CloudStore => cloud!;
export const backend: Backend = LOCAL ? localBackend() : cloudBackend();

const blobs = new Map<string, Promise<string>>();
/** Where the page loads a picture from: the copy on this computer, the web, or (a private screenshot) the signed-in session. */
export function pictureSrc(url: string): string | Promise<string> {
  if (LOCAL) return `/api/picture?u=${encodeURIComponent(url)}`;
  if (!url.startsWith(PRIVATE)) return url;
  let p = blobs.get(url);
  if (!p) blobs.set(url, (p = cloud!.privatePicture(url).then((b) => URL.createObjectURL(new Blob([b], { type: url.endsWith(".png") ? "image/png" : "image/webp" })))));
  return p;
}
export function usePicture(url: string | null | undefined): string {
  const [src, set] = useState(() => { const s = url ? pictureSrc(url) : ""; return typeof s === "string" ? s : ""; });
  useEffect(() => {
    let on = true;
    const s = url ? pictureSrc(url) : "";
    if (typeof s === "string") set(s); else s.then((v) => on && set(v), () => undefined);
    return () => { on = false; };
  }, [url]);
  return src;
}
/** The palette is measured here, exactly and free; the rest is read by the shared picture function. */
export async function lookAt(blockId: string, url: string): Promise<PictureMeta | null> {
  if (!url.startsWith("https://")) return null;
  const colors = (await extractPalette(await pictureSrc(url))) ?? [];
  return backend.store.look(blockId, url, colors, huesOf(colors));
}
/** The vectors are large, so the map keeps them for a while instead of asking each time it opens. */
let vectors: { at: number; list: Promise<Vec[]> } | null = null;
export function mapVectors(): Promise<Vec[]> {
  if (!vectors || Date.now() - vectors.at > 1_800_000) { const list = backend.store.vectors(); vectors = { at: Date.now(), list }; list.catch(() => { vectors = null; }); }
  return vectors.list;
}
export function forgetPictures() { vectors = null; for (const k of Object.keys(localStorage)) if (k.startsWith("grove.draft") || k === "grove.tags") localStorage.removeItem(k); for (const p of blobs.values()) void p.then((u) => URL.revokeObjectURL(u), () => undefined); blobs.clear(); }
