import { readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import path from "node:path";
import { noteText } from "../../../supabase/functions/video-read/note.ts";

/** Enough of Supabase for this app's own calls: nothing in the tests ever talks to the real project. */
type Row = Record<string, unknown>;
const dir = path.join(import.meta.dirname, "pictures");
export const OWNER = "11111111-1111-4111-8111-111111111111";
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export async function fakeSupabase(port = 0) {
  let base = "";
  const objects = new Map<string, { type: string; bytes: Buffer }>();
  const t: Record<string, Row[]> = { archive_blocks: [], archive_image_meta: [], archive_tag_feedback: [], archive_trash: [], agent_keys: [], agent_actions: [], link_summaries: [], ai_usage_log: [] };
  const calls: string[] = [], looked: Row[] = [];
  const state = { down: false, refuse: "" };
  /** Real edge functions, put here by a test (tests/edge.ts); they check their own keys. */
  const edge: Record<string, (r: Request) => Promise<Response>> = {};
  const owner = { id: OWNER, email: "owner@example.com", user_metadata: { app: "grove" } };
  const token = `${b64({ alg: "none" })}.${b64({ sub: OWNER, exp: 4102444800, role: "authenticated" })}.eHh4`;

  const vec = (topic: string) => { const v = new Array(1536).fill(0.001); for (const w of topic.toLowerCase().match(/[a-ząćęłńóśźż]{4,}/g) ?? []) { let h = 7; for (const c of w.slice(0, 5)) h = (h * 31 + c.charCodeAt(0)) >>> 0; v[h % 1536] += 1; } return v; };
  const cos = (a: number[], b: number[]) => { let s = 0, x = 0, y = 0; a.forEach((q, i) => { s += q * b[i]; x += q * q; y += b[i] * b[i]; }); return s / Math.sqrt(x * y); };
  /** The words the fake "understands" as one meaning. */
  const mean = (s: string) => s.replace(/fotel|krzesło|chair|armchair|seat/gi, "$& siedzisko").replace(/góry|mountains?|sunset/gi, "$& krajobraz");

  const seed = () => {
    objects.clear();
    for (const k of Object.keys(t)) t[k] = [];
    let n = 0;
    const at = () => new Date(Date.now() - 3_600_000 * 7 * n).toISOString();
    const put = (title: string, content: string, tags: string[] = [], more: Row = {}) => {
      n++;
      const row = { id: id(n), user_id: OWNER, title, content, tags, pillars: [], source_url: null, is_pinned: false, is_starred: false, created_at: at(), updated_at: at(), smart: null, embedding: JSON.stringify(vec(mean(`${title} ${content}`))), ...more };
      t.archive_blocks.push(row);
      return row.id;
    };
    const picture = (file: string, title: string, tags: string[], meta: [string, string[], string[], [string, number, string][]] | null, more: Row = {}) => {
      const key = `archive-images/${OWNER}/${file}.webp`;
      objects.set(key, { type: "image/webp", bytes: readFileSync(path.join(dir, `${file}.webp`)) });
      const url = `${base}/storage/v1/object/public/${key}`;
      const block = put(title, `[image] ${url}`, tags, more);
      if (meta) t.archive_image_meta.push({ id: id(900 + n), user_id: OWNER, block_id: block, url, kind: "photo", description: meta[0], text_in_image: null, objects: meta[1], tags: meta[2], colors: meta[3].map(([hex, share, hue]) => ({ hex, share, hue })), hues: meta[3].map((c) => c[2]), analyzed_at: at(), embedding: JSON.stringify(vec(mean(`${meta[0]} ${meta[1].join(" ")}`))) });
      return block;
    };
    put("It's not what we don't know", "“It's not what we don't know that gets us in trouble. It's what we know for sure that just ain't so.”\n— Mark Twain", ["quote", "myślenie"], { is_starred: true });
    picture("robot", "Pattern inspiration", ["design/characters"], ["A yellow cube-headed robot with a purple cap on a red background.", ["robot", "cap"], ["character design", "playful"], [["#b35a65", 0.7, "red"], ["#e0b93f", 0.2, "yellow"]]]);
    picture("mountains", "IMG_2041", ["podróże/tatry"], ["Layered mountains at sunset under an orange sky.", ["mountains", "sun"], ["landscape", "calm"], [["#f0a35e", 0.4, "orange"], ["#243a5e", 0.35, "blue"]]]);
    put("Stephani phone", "Stephani phone\n452 234 223", []);
    put("#A4D5DA", "#A4D5DA", ["design/colour"]);
    put("The 1-Page Marketing Plan", "These big impacting, leveraged activities are the things that make up the key 20% of the 80/20 rule and the 4% of the 64/4 rule. If you want more success, you need to start paying attention to and expand the things that give you the most leverage.\n\nThere are various areas of your business where you could start looking for leverage points. You may look at getting 50% better at your negotiation skills.", ["biznes/marketing", "insight"], { pillars: ["career"] });
    const chair = picture("armchair", "Chair for apartment", ["dom/meble"], ["A brown leather armchair against a grey wall.", ["armchair", "wall"], ["interior", "mid century"], [["#bd7449", 0.4, "brown"], ["#a79f92", 0.5, "gray"]]], { is_pinned: true });
    put("Sunset palette", "#FBCDA0 #FF8AD0 #FF0022 #FF6120", ["design/colour"]);
    put("Compounding", "The most powerful outcomes of any compounding process are delayed. You need to be patient for longer than feels reasonable.", ["myślenie", "insight"]);
    put("https://www.nytimes.com/2020/05/08/journalists.html", "https://www.nytimes.com/2020/05/08/journalists.html", ["media"]);
    picture("stairs", "Concrete stairs", ["dom/architektura"], ["Pale teal concrete stairs in repeating diagonal bands.", ["stairs"], ["repetition", "minimal"], [["#a4d5da", 0.6, "teal"], ["#6b8f94", 0.3, "gray"]]]);
    put("Never Gonna Give You Up", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", ["muzyka"]);
    picture("planet", "Saturn study", ["design/characters"], ["An orange ringed planet in a purple starry sky.", ["planet", "stars"], ["space"], [["#1a2340", 0.7, "blue"], ["#e6a15a", 0.2, "orange"]]]);
    put("report.pdf", `📎 Important PDF paper title.pdf\n${base}/storage/v1/object/public/archive-images/${OWNER}/files/paper.pdf`, ["biznes"]);
    put("Throw a man in water", "Throw a man in water over his head and the experience may teach him to swim. The same experience may cause another man to drown.", ["fragment"]);
    picture("plants", "Ogród botaniczny", ["podróże"], ["Tall green plants on a light background.", ["plants"], ["nature"], [["#5d9447", 0.4, "green"], ["#e9f2df", 0.5, "white"]]]);
    put("Pomysł na fotel", "Fotel z litego dębu, niski, z szerokim siedziskiem. Sprawdzić wymiary drzwi, zanim cokolwiek zamówię.", ["dom/meble"], { pillars: ["home"] });
    picture("code", "Screenshot 2026-11-02", [], ["Dark code editor with coloured syntax.", ["code"], ["software", "screenshot"], [["#11151c", 0.8, "black"]]]);
    const shot = "shot-1766900000000-ab12cd34.webp";
    objects.set(`archive-library-private/${OWNER}/${shot}`, { type: "image/webp", bytes: readFileSync(path.join(dir, "article.webp")) });
    put("Zrzut ekranu", `[private-screenshot] ${shot}\n\nSource: https://example.com/article`, ["media"]);
    put("Router", "login: admin\npassword: Xk9!vQ2m#Lp7", ["dom"]);
    put("Agent summary", "Summary of three articles on leverage.", ["agent-result", "research"]);
    t.archive_tag_feedback.push({ id: id(701), user_id: OWNER, block_id: chair, tag: "vintage", accepted: true, source: "ai", created_at: at() });
    (t.archive_blocks.find((b) => b.id === chair)!.tags as string[]).push("vintage");
    t.archive_blocks.push({ ...t.archive_blocks[0], id: id(500), user_id: "22222222-2222-4222-8222-222222222222", title: "Somebody else's note" });
  };

  const server = createServer(async (req, res) => {
    const u = new URL(req.url!, base), parts: Buffer[] = [];
    for await (const p of req as AsyncIterable<Buffer>) parts.push(p);
    const raw = Buffer.concat(parts), body = () => JSON.parse(raw.toString("utf8") || "null");
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*, authorization, apikey, content-type, prefer, x-client-info, accept-profile, content-profile, x-upsert, cache-control, x-retry-count", "Access-Control-Allow-Methods": "*", "Access-Control-Expose-Headers": "*" };
    const send = (code: number, v?: unknown, h: Record<string, string> = {}) => { res.writeHead(code, { "Content-Type": "application/json", ...cors, ...h }); res.end(v === undefined ? "" : JSON.stringify(v)); };
    if (state.down) return req.socket.destroy();
    if (req.method === "OPTIONS") return send(204);
    calls.push(`${req.method} ${u.pathname}`);
    if (u.pathname === "/auth/v1/token") {
      const b = body();
      if (b.email === "old@example.com") return send(200, { access_token: token, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user: { id: OWNER, email: b.email, user_metadata: {} } });
      if (b.email === "new@example.com") return send(400, { code: 400, error_code: "email_not_confirmed", msg: "Email not confirmed" });
      if (b.password && b.password !== "correct-horse") return send(400, { code: "invalid_credentials", msg: "Invalid login credentials" });
      return send(200, { access_token: token, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: owner });
    }
    if (u.pathname === "/auth/v1/signup") { const b = body(); return send(200, { id: crypto.randomUUID(), email: b.email, user_metadata: b.data, identities: b.email === "owner@example.com" ? [] : [{ id: "i" }] }); }
    if (u.pathname === "/auth/v1/recover") return send(200, {});
    if (u.pathname.startsWith("/auth/v1/admin/users/")) return send(200, { ...owner, id: u.pathname.split("/").at(-1), user_metadata: u.pathname.endsWith(OWNER) ? owner.user_metadata : {} });
    if (u.pathname === "/auth/v1/user") return req.headers.authorization === `Bearer ${token}` ? send(200, owner) : send(401, { message: "no" });
    if (u.pathname.startsWith("/auth/")) return send(204);
    const pub = /^\/storage\/v1\/object\/public\/(.+)$/.exec(u.pathname);
    if (pub) { const o = objects.get(decodeURIComponent(pub[1])); if (!o) return send(404, {}); res.writeHead(200, { "Content-Type": o.type, ...cors }); return res.end(o.bytes); }
    const signed = /^\/storage\/v1\/object\/sign\/(.+)$/.exec(u.pathname);
    if (signed && req.method === "GET") { const o = u.searchParams.get("token") === "t" ? objects.get(decodeURIComponent(signed[1])) : null; if (!o) return send(404, {}); res.writeHead(200, { "Content-Type": o.type, "Content-Length": o.bytes.length, ...cors }); return res.end(o.bytes); }
    const real = edge[u.pathname.replace("/functions/v1/", "")];
    if (real) { const r = await real(new Request(u, { method: req.method, headers: Object.entries(req.headers).filter((h): h is [string, string] => typeof h[1] === "string"), body: raw.length ? new Uint8Array(raw) : undefined })); res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(Buffer.from(await r.arrayBuffer())); }
    if (req.headers.authorization !== `Bearer ${token}`) return send(401, { message: "JWT required" });
    if (signed) return objects.has(decodeURIComponent(signed[1])) ? send(200, { signedURL: `/object/sign/${signed[1]}?token=t` }) : send(400, { statusCode: "404", error: "not_found", message: "Object not found" });
    const obj = /^\/storage\/v1\/object\/(.+)$/.exec(u.pathname);
    if (obj) {
      const key = decodeURIComponent(obj[1]);
      if (key.startsWith("list/")) { const at = `${key.slice(5)}/${body().prefix}/`; return send(200, [...objects.keys()].filter((k) => k.startsWith(at) && k.slice(at.length).includes(body().search ?? "")).map((k) => ({ name: k.slice(at.length) }))); }
      if (req.method === "DELETE") { for (const p of body().prefixes) objects.delete(`${key}/${p}`); return send(200, []); }
      if (req.method === "GET") { const o = objects.get(key); if (!o) return send(404, { message: "Object not found" }); res.writeHead(200, { "Content-Type": o.type, ...cors }); return res.end(o.bytes); }
      let type = req.headers["content-type"] ?? "", bytes = raw;
      if (type.startsWith("multipart/")) { const m = /Content-Type: (\S+)\r\n\r\n/.exec(raw.toString("latin1").slice(raw.toString("latin1").lastIndexOf("Content-Disposition"))); const s = raw.toString("latin1").lastIndexOf("\r\n\r\n") >= 0 ? raw.indexOf("\r\n\r\n", raw.toString("latin1").lastIndexOf("Content-Disposition")) + 4 : 0; type = m?.[1] ?? "image/png"; bytes = raw.subarray(s, raw.toString("latin1").lastIndexOf("\r\n--")); }
      objects.set(key, { type, bytes: Buffer.from(bytes) });
      return send(200, { Key: key, Id: "x" });
    }
    const mine = (r: Row) => r.user_id === OWNER;
    const rpc = /^\/rest\/v1\/rpc\/(\w+)$/.exec(u.pathname)?.[1];
    if (rpc) {
      const a = body();
      if (rpc === "trash_archive_blocks") { const go = t.archive_blocks.filter((b) => mine(b) && a.ids.includes(b.id)); t.archive_trash.push(...go); t.archive_blocks = t.archive_blocks.filter((b) => !go.includes(b)); return send(200, go.length); }
      if (rpc === "restore_archive_blocks") { const go = t.archive_trash.filter((b) => a.ids.includes(b.id)); t.archive_blocks.push(...go); t.archive_trash = t.archive_trash.filter((b) => !go.includes(b)); return send(200, go.length); }
      if (rpc === "related_archive_blocks") { const s = t.archive_blocks.find((b) => b.id === a.p_block)!; if (!s.embedding) return send(200, []); const v = JSON.parse(String(s.embedding)); return send(200, t.archive_blocks.filter((b) => mine(b) && b !== s && b.embedding).map((b) => ({ id: b.id, similarity: cos(v, JSON.parse(String(b.embedding))) })).sort((x, y) => y.similarity - x.similarity).slice(0, a.p_k)); }
      if (rpc === "search_archive_blocks" || rpc === "search_archive_images") { const v = JSON.parse(a.query_embedding); return send(200, t[rpc === "search_archive_blocks" ? "archive_blocks" : "archive_image_meta"].filter((b) => b.user_id === a.match_user_id && b.embedding).map((b) => ({ id: b.id, block_id: b.block_id, similarity: cos(v, JSON.parse(String(b.embedding))) })).filter((h) => h.similarity > 0.1).sort((x, y) => y.similarity - x.similarity)); }
      if (rpc === "create_agent_key") { const key = `mfa_${randomBytes(24).toString("hex")}`, row = { id: crypto.randomUUID(), user_id: OWNER, name: a.p_name, kind: a.p_kind, scopes: a.p_scopes, key_prefix: key.slice(0, 10), key_hash: createHash("sha256").update(key).digest("hex"), created_at: new Date().toISOString(), last_used_at: null, revoked_at: null }; t.agent_keys.push(row); return send(200, [{ id: row.id, key }]); }
      return send(404, { message: "no function" });
    }
    const fn = /^\/functions\/v1\/([\w-]+)$/.exec(u.pathname)?.[1];
    if (fn) {
      const a = body();
      if (fn === "ai-embed-block" && a.action === "embed") { const b = t.archive_blocks.find((x) => x.id === a.blockId); if (b) b.embedding = JSON.stringify(vec(mean(`${b.title} ${b.content}`))); return send(200, { success: true }); }
      if (fn === "ai-embed-block") {
        const v = vec(mean(a.query)), near = (r: Row[]) => r.filter((x) => mine(x) && x.embedding).map((x) => ({ x, similarity: cos(v, JSON.parse(String(x.embedding))) })).filter((h) => h.similarity > 0.1).sort((p, q) => q.similarity - p.similarity);
        return send(200, { results: near(t.archive_blocks).map(({ x, similarity }) => ({ id: x.id, similarity })), images: near(t.archive_image_meta).map(({ x, similarity }) => ({ block_id: x.block_id, url: x.url, similarity })), videos: [] });
      }
      if (fn === "video-read") {
        const b = t.archive_blocks.find((x) => x.id === a.blockId)!, now = () => new Date().toISOString(), row: Row = { user_id: OWNER, video_id: `note:${a.blockId}`, status: "transcribing", error: null, updated_at: now() };
        if (state.refuse === "video-read") return send(429, { error: "This month's limit for videos ($10) is used up", code: "budget" });
        t.link_summaries = [...t.link_summaries.filter((x) => x.video_id !== row.video_id), row];
        setTimeout(() => {
          if (String(b.content).includes("private")) { Object.assign(row, { status: "error", error: "This video could not be read. It may be private or removed", updated_at: now() }); return; }
          const url = /https?:\/\/\S+/.exec(String(b.content))![0], yt = url.includes("youtu");
          if (!yt) objects.set(`archive-library-private/${OWNER}/video-${b.id}.mp4`, { type: "video/mp4", bytes: readFileSync(path.join(dir, "clip.mp4")) });
          Object.assign(b, { title: yt ? b.title : "Joint a chair without screws", updated_at: now(), content: noteText({ url, old: String(b.content), title: "", author: "Oak Shop", duration: yt ? null : 42, cover: yt ? null : `${base}/storage/v1/object/public/archive-images/${OWNER}/armchair.webp`, points: ["Cut the mortise first", "Glue only the long grain"], shown: "A carpenter fits an oak leg into a seat. The screen says: 8 mm.", transcript: "[0:00] First the mortise.\n\n[0:20] Then the glue.", caption: "Chair joinery #wood" }) });
          Object.assign(row, { status: "ready", updated_at: now() });
        }, 900);
        return send(200, { status: "started" });
      }
      if (fn === "ai-image-analyze") { looked.push(a); return send(200, { meta: null }); }
      if (fn === "ai-suggest-tags") return send(200, { suggestions: { [a.blockIds[0]]: [{ tag: "idea", source: "ai", reason: "Pomysł" }, { tag: "dom", source: "neighbours", reason: "Podobne notatki" }, { tag: "pillar:home", source: "ai" }] } });
      if (fn === "link-preview") return send(200, { previews: Object.fromEntries(a.urls.map((x: string) => [x, x.includes("nytimes") ? { title: "The Journalists' Changing Roles", description: "How reporting moved home.", image: `${base}/storage/v1/object/public/archive-images/${OWNER}/mountains.webp`, site: "New York Times" } : x.includes("facebook") ? { title: "1.2K views &#xb7; 40 reactions | Chair&#xa0;joinery", description: null, image: null, site: "Facebook" } : x.includes("youtu") ? { title: "Never Gonna Give You Up", description: null, image: null, site: "YouTube" } : null])) });
      return send(404, {});
    }
    const table = /^\/rest\/v1\/(\w+)$/.exec(u.pathname)?.[1] ?? "";
    if (!t[table]) return send(404, { message: "no table" });
    const cols = u.searchParams.get("select")?.split(",");
    const cut = (r: Row) => (cols && cols[0] !== "*" ? Object.fromEntries(cols.map((c) => [c, r[c]])) : r);
    const one = String(req.headers.accept).includes("pgrst.object");
    const answer = (rows: Row[], h = {}) => (one ? (rows.length === 1 ? send(200, cut(rows[0]), h) : send(406, { code: "PGRST116", message: "not one row" })) : send(200, rows.map(cut), h));
    let rows = t[table].filter((r) => mine(r) || u.searchParams.has("key_hash")); // a server function looks for the key of anyone
    for (const [k, v] of u.searchParams) {
      if (["select", "order", "offset", "limit", "columns", "on_conflict"].includes(k)) continue;
      if (v.startsWith("eq.")) rows = rows.filter((r) => String(r[k]) === v.slice(3));
      else if (v.startsWith("in.(")) { const set = new Set([...v.slice(4, -1).matchAll(/"((?:[^"\\]|\\.)*)"|([^,]+)/g)].map((m) => m[1] ?? m[2])); rows = rows.filter((r) => set.has(String(r[k]))); }
      else if (v.startsWith("ov.{")) { const want = v.slice(4, -1).split(",").map((x) => x.replace(/"/g, "")); rows = rows.filter((r) => (r[k] as string[]).some((x) => want.includes(x))); }
      else if (k === "or") { const any = [...v.slice(1, -1).matchAll(/(\w+)\.ilike\.%(.*?)%(?=,\w+\.ilike|$)/g)]; rows = rows.filter((r) => any.some((m) => String(r[m[1]]).toLowerCase().includes(m[2].toLowerCase()))); }
      else if (v.startsWith("like.")) rows = rows.filter((r) => String(r[k]).startsWith(v.slice(5).replace(/[%*]$/, "")));
      else if (v === "is.null") rows = rows.filter((r) => r[k] == null);
      else if (v.startsWith("gte.")) rows = rows.filter((r) => String(r[k]) >= v.slice(4));
      else if (v === "not.is.null") rows = rows.filter((r) => r[k] != null);
      else return send(400, { message: `fake: ${k}=${v}` });
    }
    if (req.method === "POST") {
      const add = [body()].flat().map((r: Row): Row => { const now = new Date().toISOString(); return { id: crypto.randomUUID(), pillars: [], is_pinned: false, is_starred: false, smart: null, embedding: null, created_at: now, updated_at: now, ...(table === "agent_actions" ? { status: "done" } : {}), ...r }; });
      if (state.refuse === table || add.some((r) => String(r.content ?? "").startsWith("REFUSE"))) return send(400, { code: "22P05", message: "refused by the database" });
      if (add.some((r) => !mine(r))) return send(403, { message: "row rules" });
      const on = u.searchParams.get("on_conflict")?.split(",");
      if (on) t[table] = t[table].filter((h) => !add.some((r) => on.every((c) => h[c] === r[c])));
      if (add.some((r) => t[table].some((h) => h.id === r.id))) return send(409, { code: "23505", message: "duplicate key" });
      t[table].push(...add);
      return cols ? answer(add) : send(201);
    }
    if (req.method === "DELETE") { t[table] = t[table].filter((r) => !rows.includes(r)); return send(204); }
    if (req.method === "PATCH" && state.refuse === table) return send(400, { code: "22P05", message: "refused by the database" });
    if (req.method === "PATCH") { for (const r of rows) Object.assign(r, body(), { updated_at: new Date().toISOString() }); return cols ? answer(rows) : send(204); }
    const total = rows.length;
    for (const o of (u.searchParams.get("order") ?? "").split(",").filter(Boolean).reverse()) { const [k, d] = o.split("."); rows = [...rows].sort((a, b) => String(a[k]).localeCompare(String(b[k])) * (d === "desc" ? -1 : 1)); }
    const from = Number(u.searchParams.get("offset") ?? 0), lim = Number(u.searchParams.get("limit") ?? 1000);
    return answer(rows.slice(from, from + lim), { "Content-Range": `${from}-${from + lim}/${total}` });
  });
  await new Promise<void>((ok) => server.listen(port, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  seed();
  return { url: base, token, embed: (s: string) => vec(mean(s)), tables: t, objects, calls, looked, state, edge, seed, stop: () => new Promise<void>((ok) => { server.close(() => ok()); server.closeAllConnections(); }) };
}
