import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { homedir } from "node:os";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { CloudStore } from "../core/cloud";
import type { Store } from "../core/types";
import { Mirror } from "./db";
import { Eye, type EyeLike } from "./eye";
import { Pictures, readPicture, Videos } from "./files";
import { handle, type Screen } from "./mcp";
import { LocalStore, PENDING } from "./store";

export const HOME = () => process.env.GROVE_HOME || path.join(homedir(), "Grove");
const METHODS = new Set<keyof Store>(["user", "signIn", "signOut", "notes", "pictures", "tagSources", "stamp", "add", "update", "trash", "restore", "meaning", "related", "suggestTags", "answerTags", "look", "previews", "vectors", "readVideo", "videoStates", "videoUrl"]);
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".woff": "font/woff", ".webmanifest": "application/manifest+json" };

export interface Options { home: string; web: string; port: number; url: string; key: string; eyeScript?: string; eye?: EyeLike; every?: number }

/** One file, readable by its owner only (on Windows the user's own folder does that). */
const secretFile = (file: string, make: () => string) => { if (!existsSync(file)) writeFileSync(file, make(), { mode: 0o600 }); return readFileSync(file, "utf8").trim(); };

const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const pageKey = (home: string) => secretFile(path.join(home, "page-key"), () => randomBytes(32).toString("hex"));
const sign = (key: string, what: string) => createHmac("sha256", key).update(what).digest("hex");
/** The address that lets one browser in. Only someone who can read the owner's folder can make it, it works once and for two minutes. */
export const ticket = (home: string, address: string) => { const what = `${Date.now()}.${randomBytes(8).toString("hex")}`; return `${address}/open?t=${what}.${sign(pageKey(home), what)}`; };

export async function start(o: Options): Promise<{ server: Server; store: LocalStore; port: number; stop: () => Promise<void> }> {
  mkdirSync(o.home, { recursive: true });
  const session = path.join(o.home, "session.json"), page = pageKey(o.home), cookie = sign(page, "browser"), used = new Set<string>();
  const token = secretFile(path.join(o.home, "agent-token"), () => randomBytes(24).toString("hex"));
  const db = createClient(o.url, o.key, {
    auth: {
      persistSession: true, autoRefreshToken: true, detectSessionInUrl: false,
      storage: {
        getItem: () => (existsSync(session) ? readFileSync(session, "utf8") : null),
        setItem: (_k: string, v: string) => writeFileSync(session, v, { mode: 0o600 }),
        removeItem: () => rmSync(session, { force: true }),
      },
    },
  });
  const listeners = new Set<ServerResponse>();
  const tell = (event: string, data: unknown) => { for (const l of listeners) l.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
  let soon: NodeJS.Timeout | undefined;
  const changed = () => { clearTimeout(soon); soon = setTimeout(() => tell("changed", {}), 150); };
  const ownOrigin = new URL(o.url).origin;
  const mirror = new Mirror(path.join(o.home, "grove.db"));
  const cloud = new CloudStore(db, () => rmSync(session, { force: true }));
  const pics = new Pictures(path.join(o.home, "pictures"), mirror, cloud, ownOrigin);
  const eye = o.eye ?? new Eye(o.home, o.eyeScript ?? "", () => { changed(); if (eye.state === "on") void store.sync(); });
  const store: LocalStore = new LocalStore(mirror, cloud, pics, new Videos(path.join(o.home, "videos"), cloud), eye, changed, () => existsSync(session));
  const screen: Screen = { selection: [], show(v) { tell("show", v); return listeners.size > 0; } };
  const ctx = { store, screen, ownOrigin };

  const body = async (req: IncomingMessage, max: number) => {
    const parts: Buffer[] = [];
    let size = 0;
    for await (const p of req as AsyncIterable<Buffer>) { size += p.length; if (size > max) throw new Error("Too large"); parts.push(p); }
    return Buffer.concat(parts);
  };
  const json = (res: ServerResponse, code: number, v: unknown) => { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(v ?? null)); };
  const sameToken = (h: string | undefined) => same(h ?? "", `Bearer ${token}`);
  const letIn = (req: IncomingMessage) => (req.headers.cookie ?? "").split(/;\s*/).some((c) => c.startsWith("grove=") && same(c.slice(6), cookie));

  const route = async (req: IncomingMessage, res: ServerResponse) => {
    // Another page in the browser must not reach this: not through a name that points here (Host),
    // not with a cross-site request (Origin, Sec-Fetch-Site), and /api needs a header such a page cannot send.
    const host = req.headers.host ?? "", here = [`127.0.0.1:${port}`, `localhost:${port}`];
    if (!here.includes(host)) return json(res, 403, { error: "Not here" });
    const origin = req.headers.origin;
    if (origin && !here.some((h) => origin === `http://${h}`)) return json(res, 403, { error: "Not from another page" });
    const site = req.headers["sec-fetch-site"], u = new URL(req.url ?? "/", `http://${host}`);
    if (site && site !== "same-origin" && site !== "none") return json(res, 403, { error: "Not from another page" });
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");

    if (u.pathname === "/mcp") {
      if (origin || !sameToken(req.headers.authorization)) return json(res, 401, { error: "Agents need the key from Settings" });
      if (req.method !== "POST") { res.writeHead(405); return res.end(); }
      const m = JSON.parse((await body(req, 30_000_000)).toString("utf8")) as never;
      const answer = await handle(ctx, m);
      if (!answer) { res.writeHead(202); return res.end(); }
      return json(res, 200, answer);
    }
    if (u.pathname === "/open") {
      const [at, nonce, mark] = (u.searchParams.get("t") ?? "").split("."), what = `${at}.${nonce}`;
      const good = !!mark && same(mark, sign(page, what)) && Math.abs(Date.now() - Number(at)) < 120_000 && !used.has(nonce);
      if (good) { used.add(nonce); res.setHeader("Set-Cookie", `grove=${cookie}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`); }
      res.writeHead(303, { Location: "/", "Cache-Control": "no-store" });
      return res.end();
    }
    // Another program or another account on this computer can reach the port, but not the key that made the cookie.
    if (u.pathname.startsWith("/api/") && !letIn(req)) return json(res, 401, { error: "Open Grove with its own icon (Grove.cmd), so that this browser is let in." });
    if (u.pathname === "/api/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
      res.write(": hello\n\n");
      listeners.add(res);
      req.on("close", () => listeners.delete(res));
      return;
    }
    if (u.pathname === "/api/video") {
      const file = store.videos.path(u.searchParams.get("id") ?? "");
      if (!file) return json(res, 404, { error: "The video is not here" });
      // A player asks for the part it needs; without that, moving along the film does not work.
      const size = statSync(file).size, m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
      const from = m ? (m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))) : 0, to = m?.[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      if (from > to) { res.writeHead(416, { "Content-Range": `bytes */${size}` }); return res.end(); }
      res.writeHead(m ? 206 : 200, { "Content-Type": "video/mp4", "Accept-Ranges": "bytes", "Content-Length": to - from + 1, ...(m ? { "Content-Range": `bytes ${from}-${to}/${size}` } : {}), "Cache-Control": "private, max-age=3600", "Content-Security-Policy": "default-src 'none'" });
      const stream = createReadStream(file, { start: from, end: to });
      stream.on("error", () => res.destroy()); res.on("close", () => stream.destroy());
      stream.pipe(res);
      return;
    }
    if (u.pathname === "/api/picture") {
      const url = u.searchParams.get("u") ?? "";
      const known = mirrorHas(url);
      if (!known) return json(res, 404, { error: "Not a picture on the board" });
      const f = await pics.get(url).catch(() => null);
      if (!f) return json(res, 404, { error: "The picture is not available" });
      res.writeHead(200, { "Content-Type": f.type, "Cache-Control": "private, max-age=86400", "Content-Security-Policy": "default-src 'none'" });
      return res.end(readPicture(f));
    }
    if (u.pathname.startsWith("/api/")) {
      if (req.method !== "POST" || req.headers["x-grove"] !== "1") return json(res, 403, { error: "Not allowed" });
      try {
        if (u.pathname === "/api/upload") return json(res, 200, { url: await store.upload(new Uint8Array(await body(req, 11_000_000))) });
        const b = JSON.parse((await body(req, 5_000_000)).toString("utf8") || "{}") as { method?: string; args?: unknown[]; ids?: string[]; id?: number };
        switch (u.pathname) {
          case "/api/call": {
            if (!METHODS.has(b.method as keyof Store)) return json(res, 400, { error: "There is no such call" });
            const r = await (store[b.method as keyof Store] as (...a: unknown[]) => Promise<unknown>).apply(store, b.args ?? []);
            return json(res, 200, { value: r ?? null });
          }
          case "/api/status": return json(res, 200, store.progress());
          case "/api/sync": void store.sync(); return json(res, 200, {});
          case "/api/select": screen.selection = (b.ids ?? []).slice(0, 200).map(String); return json(res, 200, {});
          case "/api/eye": if (eye instanceof Eye) void eye.turnOn(); return json(res, 200, {});
          case "/api/agents": return json(res, 200, { port, token, command: process.execPath, script: process.argv[1] ?? "", home: o.home, actions: mirror.actions() });
          case "/api/undo": {
            const a = mirror.actions().find((x) => x.id === b.id && !x.undone);
            if (!a?.note_id) return json(res, 400, { error: "This cannot be undone" });
            if (a.tool === "add_tags") {
              const n = mirror.note(a.note_id), had = (a.before as { tags: string[] }).tags;
              const added = a.summary.split(" ").filter((t) => t.startsWith("#")).map((t) => t.slice(1));
              if (n) await store.update(n.id, { tags: n.tags.filter((t) => had.includes(t) || !added.includes(t)) });
            } else await store.trash([a.note_id]);
            mirror.markUndone(a.id);
            return json(res, 200, {});
          }
        }
        return json(res, 404, { error: "There is no such address" });
      } catch (e) { return json(res, 400, { error: e instanceof Error ? e.message : "It did not work" }); }
    }
    // The page itself. Unknown paths give the page, so an address of a view can be opened again.
    const want = path.normalize(path.join(o.web, decodeURIComponent(u.pathname)));
    const file = want.startsWith(o.web + path.sep) && existsSync(want) && statSync(want).isFile() ? want : path.join(o.web, "index.html");
    res.writeHead(200, {
      "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream", "Cache-Control": file.includes(`${path.sep}assets${path.sep}`) ? "public, max-age=31536000, immutable" : "no-cache",
      "Content-Security-Policy": "default-src 'self'; img-src 'self' data: blob: https:; media-src 'self'; frame-src https://www.youtube-nocookie.com; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    res.end(readFileSync(file));
  };
  const mirrorHas = (url: string) => store.pictureUrls().includes(url) || Object.values(mirror.previews(previewUrls())).some((p) => p?.image === url);
  const previewUrls = () => (mirror.db.prepare("SELECT url FROM previews").all() as { url: string }[]).map((r) => r.url);

  let port = o.port;
  const server = createServer((req, res) => { route(req, res).catch((e) => { if (!res.headersSent) json(res, 400, { error: e instanceof Error ? e.message : "It did not work" }); else res.end(); }); });
  await new Promise<void>((ok, no) => { server.once("error", no); server.listen(o.port, "127.0.0.1", () => { port = (server.address() as { port: number }).port; ok(); }); });
  void store.sync();
  const timer = setInterval(() => void store.sync(), o.every ?? 12_000);
  timer.unref();
  return {
    server, store, port,
    stop: async () => { clearInterval(timer); for (const l of listeners) l.end(); await db.auth.stopAutoRefresh(); await new Promise((r) => { server.close(r); server.closeAllConnections(); }); mirror.db.close(); },
  };
}
export { PENDING };
