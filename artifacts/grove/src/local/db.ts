import { DatabaseSync } from "node:sqlite";
import type { LinkPreview, Note, PictureMeta, TagSource, Vec } from "../core/types";
import { shorten } from "../core/cloud";

const blob = (v: ArrayLike<number>) => new Uint8Array(Float32Array.from(v).buffer);
const floats = (b: Uint8Array) => new Float32Array(b.slice().buffer);
const unit = (v: ArrayLike<number>) => { let s = 0; for (let i = 0; i < v.length; i++) s += v[i] * v[i]; s = Math.sqrt(s) || 1; return Float32Array.from(v, (x) => x / s); };
const dot = (a: Float32Array, b: Float32Array) => { let s = 0; const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) s += a[i] * b[i]; return s; };

export interface AgentAction { id: number; at: string; tool: string; summary: string; note_id: string | null; before: unknown; undone: number }
export interface Waiting { id: string; at: string; note: { title: string; content: string; tags: string[]; source_url: string | null } }
type VecTable = "note_vec" | "picture_vec" | "eye_vec";

/** The copy of the Archive on this computer: notes, picture descriptions, vectors, and what waits to be sent. */
export class Mirror {
  readonly db: DatabaseSync;
  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS notes (id TEXT PRIMARY KEY, updated_at TEXT NOT NULL, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS pictures (url TEXT PRIMARY KEY, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS previews (url TEXT PRIMARY KEY, json TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS files (url TEXT PRIMARY KEY, name TEXT, type TEXT, bytes INTEGER, failed_at INTEGER);
      CREATE TABLE IF NOT EXISTS note_vec (key TEXT PRIMARY KEY, v BLOB, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS picture_vec (key TEXT PRIMARY KEY, v BLOB, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS eye_vec (key TEXT PRIMARY KEY, v BLOB, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS waiting (id TEXT PRIMARY KEY, at TEXT NOT NULL, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS actions (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, tool TEXT NOT NULL, summary TEXT NOT NULL, note_id TEXT, before TEXT, undone INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);`);
  }
  tx(work: () => void) { this.db.exec("BEGIN"); try { work(); this.db.exec("COMMIT"); } catch (e) { this.db.exec("ROLLBACK"); throw e; } }

  get(k: string): string | null { return (this.db.prepare("SELECT v FROM kv WHERE k = ?").get(k) as { v: string } | undefined)?.v ?? null; }
  set(k: string, v: string) { this.db.prepare("INSERT INTO kv VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(k, v); }

  private noteCache: Note[] | null = null;
  notes(): Note[] {
    if (!this.noteCache) {
      const here = (this.db.prepare("SELECT json FROM notes").all() as { json: string }[]).map((r) => JSON.parse(r.json) as Note);
      const sent = new Set(here.map((n) => n.id));
      const wait = this.waiting().filter((w) => !sent.has(w.id)).map((w): Note => ({ ...w.note, id: w.id, created_at: w.at, updated_at: w.at, pillars: [], is_pinned: false, is_starred: false, waiting: true }));
      this.noteCache = [...wait, ...here].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || a.id.localeCompare(b.id));
    }
    return this.noteCache;
  }
  note(id: string): Note | null { return this.notes().find((n) => n.id === id) ?? null; }
  stamps(): Map<string, string> { return new Map((this.db.prepare("SELECT id, updated_at FROM notes").all() as { id: string; updated_at: string }[]).map((r) => [r.id, r.updated_at])); }
  putNotes(list: Note[]) {
    const old = this.stamps();
    const put = this.db.prepare("INSERT INTO notes VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at, json = excluded.json");
    const stale = this.db.prepare("DELETE FROM note_vec WHERE key = ?");
    this.tx(() => { for (const n of list) { put.run(n.id, n.updated_at, JSON.stringify(n)); if (old.get(n.id) !== n.updated_at) stale.run(n.id); } });
    this.noteCache = null;
  }
  dropNotes(ids: string[]) {
    const [a, b] = [this.db.prepare("DELETE FROM notes WHERE id = ?"), this.db.prepare("DELETE FROM note_vec WHERE key = ?")];
    this.tx(() => { for (const id of ids) { a.run(id); b.run(id); } });
    this.noteCache = null;
  }

  pictures(): PictureMeta[] { return (this.db.prepare("SELECT json FROM pictures").all() as { json: string }[]).map((r) => JSON.parse(r.json) as PictureMeta); }
  setPictures(list: PictureMeta[]) {
    const had = new Map((this.db.prepare("SELECT url, json FROM pictures").all() as { url: string; json: string }[]).map((r) => [r.url, r.json]));
    const put = this.db.prepare("INSERT INTO pictures VALUES (?, ?) ON CONFLICT(url) DO UPDATE SET json = excluded.json");
    const [gone, stale] = [this.db.prepare("DELETE FROM pictures WHERE url = ?"), this.db.prepare("DELETE FROM picture_vec WHERE key = ?")];
    this.tx(() => {
      for (const p of list) { const j = JSON.stringify(p); if (had.get(p.url) !== j) { put.run(p.url, j); stale.run(p.url); } had.delete(p.url); }
      for (const url of had.keys()) { gone.run(url); stale.run(url); }
    });
  }
  tagSources(): TagSource[] { return JSON.parse(this.get("tag_sources") ?? "[]") as TagSource[]; }

  previews(urls: string[]): Record<string, LinkPreview | null> {
    const one = this.db.prepare("SELECT json, at FROM previews WHERE url = ?"), out: Record<string, LinkPreview | null> = {};
    for (const u of urls) { const r = one.get(u) as { json: string; at: number } | undefined; if (r && (r.json !== "null" || Date.now() - r.at < 7 * 86_400_000)) out[u] = JSON.parse(r.json) as LinkPreview | null; }
    return out;
  }
  putPreviews(p: Record<string, LinkPreview | null>) {
    const put = this.db.prepare("INSERT INTO previews VALUES (?, ?, ?) ON CONFLICT(url) DO UPDATE SET json = excluded.json, at = excluded.at");
    this.tx(() => { for (const [u, v] of Object.entries(p)) put.run(u, JSON.stringify(v), Date.now()); });
  }

  // -- vectors: normalised, so a dot product is the similarity; an empty row says "asked, none yet"
  private vecCache = new Map<VecTable, Map<string, Float32Array>>();
  vecs(t: VecTable) {
    let m = this.vecCache.get(t);
    if (!m) {
      m = new Map();
      for (const r of this.db.prepare(`SELECT key, v FROM ${t} WHERE v IS NOT NULL`).all() as { key: string; v: Uint8Array }[]) m.set(r.key, floats(r.v));
      this.vecCache.set(t, m);
    }
    return m;
  }
  /** Keys never asked for, or asked in vain more than an hour ago. */
  missing(t: VecTable, keys: string[]): string[] {
    const seen = new Map((this.db.prepare(`SELECT key, v IS NULL AS none, at FROM ${t}`).all() as { key: string; none: number; at: number }[]).map((r) => [r.key, r]));
    return keys.filter((k) => { const r = seen.get(k); return !r || (r.none && Date.now() - r.at > 3_600_000); });
  }
  putVecs(t: VecTable, list: [string, ArrayLike<number> | null][]) {
    const put = this.db.prepare(`INSERT INTO ${t} VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET v = excluded.v, at = excluded.at`);
    this.tx(() => { for (const [k, v] of list) put.run(k, v ? blob(unit(v)) : null, Date.now()); });
    this.vecCache.delete(t);
  }
  nearest(t: VecTable, to: ArrayLike<number>, k: number, skip?: (key: string) => boolean): { key: string; s: number }[] {
    const q = unit(to), out: { key: string; s: number }[] = [];
    for (const [key, v] of this.vecs(t)) if (!skip?.(key)) out.push({ key, s: dot(q, v) });
    return out.sort((a, b) => b.s - a.s).slice(0, k);
  }
  mapVectors(): Vec[] {
    const live = new Set(this.notes().map((n) => n.id));
    const of = new Map(this.pictures().map((p) => [p.url, p.block_id]));
    const out: Vec[] = [];
    for (const [id, v] of this.vecs("note_vec")) if (live.has(id)) out.push({ id, v: shorten([...v]) });
    for (const [url, v] of this.vecs("picture_vec")) { const id = of.get(url); if (id && live.has(id)) out.push({ id, url, v: shorten([...v]) }); }
    return out;
  }

  waiting(): Waiting[] { return (this.db.prepare("SELECT id, at, json FROM waiting ORDER BY at").all() as { id: string; at: string; json: string }[]).map((r) => ({ id: r.id, at: r.at, note: JSON.parse(r.json) as Waiting["note"] })); }
  addWaiting(w: Waiting) { this.db.prepare("INSERT OR REPLACE INTO waiting VALUES (?, ?, ?)").run(w.id, w.at, JSON.stringify(w.note)); this.noteCache = null; }
  dropWaiting(id: string) { this.db.prepare("DELETE FROM waiting WHERE id = ?").run(id); this.noteCache = null; }

  log(tool: string, summary: string, noteId: string | null, before: unknown) { this.db.prepare("INSERT INTO actions (at, tool, summary, note_id, before) VALUES (?, ?, ?, ?, ?)").run(new Date().toISOString(), tool, summary, noteId, JSON.stringify(before ?? null)); }
  actions(): AgentAction[] { return (this.db.prepare("SELECT * FROM actions ORDER BY id DESC LIMIT 100").all() as unknown as (AgentAction & { before: string })[]).map((a) => ({ ...a, before: JSON.parse(a.before) as unknown })); }
  markUndone(id: number) { this.db.prepare("UPDATE actions SET undone = 1 WHERE id = ?").run(id); }

  /** Everything of the account that was signed in here. */
  forget() {
    this.db.exec("DELETE FROM notes; DELETE FROM pictures; DELETE FROM previews; DELETE FROM files; DELETE FROM note_vec; DELETE FROM picture_vec; DELETE FROM eye_vec; DELETE FROM waiting; DELETE FROM actions; DELETE FROM kv; VACUUM;");
    this.noteCache = null;
    this.vecCache.clear();
  }
}
