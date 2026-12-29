import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, getUserClient, jsonResponse } from "../_shared/planner.ts";
import { coverUrl, findCover, keepCover } from "../_shared/covers.ts";
import { fetchPreview, publicUrl } from "../_shared/page.ts";

/**
 * Title, image and site of web pages, for the Archive mosaic.
 * { urls: string[] } (at most 40) -> { previews: { [url]: { title, description, image, site } | null } }
 * Cached in link_previews (a failed fetch too, retried after a week); at most
 * FETCH_PER_CALL pages are fetched per call, the rest come back on a later call.
 * { covers: string[] } (at most 30) -> { covers: { [url]: address of its picture, copied to the user's storage | null } }
 * Only public http(s) hosts; no private addresses, small reads, short timeouts.
 */
const FETCH_PER_CALL = 8;
const RETRY_FAILED_MS = 7 * 86_400_000;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const caller = await getUserClient(req);
  if (!caller) return jsonResponse({ error: "Unauthorized" }, 401);

  const body = await req.json().catch(() => ({}));
  if (Array.isArray(body?.covers)) {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const pages = [...new Set(body.covers.filter((u: unknown): u is string => typeof u === "string" && u.length < 2000))].slice(0, 30) as string[];
    const covers = await Promise.all(pages.map(async (page) => {
      const picture = await findCover(page);
      return [page, picture ? await keepCover(db, caller.userId, picture).then((f) => coverUrl(db, caller.userId, f), () => null) : null];
    }));
    return jsonResponse({ covers: Object.fromEntries(covers) });
  }
  const urls = [...new Set((Array.isArray(body?.urls) ? body.urls : []).filter((u: unknown): u is string => typeof u === "string" && u.length < 2000))].slice(0, 40);
  if (urls.length === 0) return jsonResponse({ previews: {} });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: cached } = await admin.from("link_previews").select("*").in("url", urls);
  const byUrl = new Map((cached ?? []).map((r: Record<string, unknown>) => [r.url as string, r]));
  const previews: Record<string, unknown> = {};
  const toFetch: { url: string; u: URL }[] = [];
  for (const url of urls) {
    const row = byUrl.get(url) as Record<string, unknown> | undefined;
    const stale = row && !row.ok && Date.now() - Date.parse(String(row.fetched_at)) > RETRY_FAILED_MS;
    if (row && !stale) {
      previews[url] = row.ok ? { title: row.title, description: row.description, image: row.image, site: row.site } : null;
      continue;
    }
    const u = publicUrl(url);
    if (!u) { previews[url] = null; continue; }
    if (toFetch.length < FETCH_PER_CALL) toFetch.push({ url, u });
  }
  const fetched = await Promise.all(toFetch.map(async ({ url, u }) => ({ url, p: await fetchPreview(u) })));
  if (fetched.length) {
    await admin.from("link_previews").upsert(
      fetched.map(({ url, p }) => ({ url, ok: !!p, title: p?.title ?? null, description: p?.description ?? null, image: p?.image ?? null, site: p?.site ?? null, fetched_at: new Date().toISOString() })),
    );
    for (const { url, p } of fetched) previews[url] = p;
  }
  return jsonResponse({ previews });
});
