import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { isIP } from "node:net";
import path from "node:path";
import { PRIVATE } from "../core/card";
import type { CloudStore } from "../core/cloud";
import { PICTURE_TYPES, sniffPicture } from "../core/save";
import type { Mirror } from "./db";

const MAX = 25 * 1024 * 1024;
export interface PictureFile { path: string; type: string; bytes: number }

/** Addresses of this computer or its network: a link in a note must never make this program knock there. */
export function isPrivateAddress(ip: string): boolean {
  const v4 = /^(?:::ffff:)?(\d+)\.(\d+)\.\d+\.\d+$/i.exec(ip);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19));
  }
  const s = ip.toLowerCase();
  return s === "::" || s === "::1" || s.startsWith("::ffff:") || /^f[cd]/.test(s) || /^fe[89ab]/.test(s) || s.startsWith("ff") || s.startsWith("64:ff9b");
}

/** Every picture of the Archive as a file on this computer: the board shows it offline, an agent can open it. */
export class Pictures {
  constructor(private readonly dir: string, private readonly mirror: Mirror, private readonly cloud: CloudStore, private readonly ownOrigin: string) { mkdirSync(dir, { recursive: true }); }

  private name(url: string, type: string) { return `${createHash("sha256").update(url).digest("hex").slice(0, 20)}.${PICTURE_TYPES[type]}`; }
  have(url: string): PictureFile | null {
    const r = this.mirror.db.prepare("SELECT name, type, bytes FROM files WHERE url = ? AND name IS NOT NULL").get(url) as { name: string; type: string; bytes: number } | undefined;
    const p = r && path.join(this.dir, r.name);
    return p && existsSync(p) ? { path: p, type: r.type, bytes: r.bytes } : null;
  }
  put(url: string, bytes: Uint8Array): PictureFile {
    const type = sniffPicture(bytes);
    if (!type) throw new Error("This is not a PNG, JPG, WebP, GIF or AVIF picture");
    const name = this.name(url, type), file = path.join(this.dir, name);
    writeFileSync(`${file}.part`, bytes);
    renameSync(`${file}.part`, file);
    this.mirror.db.prepare("INSERT INTO files VALUES (?, ?, ?, ?, NULL) ON CONFLICT(url) DO UPDATE SET name = excluded.name, type = excluded.type, bytes = excluded.bytes, failed_at = NULL").run(url, name, type, bytes.byteLength);
    return { path: file, type, bytes: bytes.byteLength };
  }
  /** Failed in the last day: not asked again on every look. */
  failedLately(url: string): boolean {
    const r = this.mirror.db.prepare("SELECT failed_at FROM files WHERE url = ?").get(url) as { failed_at: number | null } | undefined;
    return !!r?.failed_at && Date.now() - r.failed_at < 86_400_000;
  }

  private running = new Map<string, Promise<PictureFile>>();
  get(url: string): Promise<PictureFile> {
    const had = this.have(url);
    if (had) return Promise.resolve(had);
    let p = this.running.get(url);
    if (!p) {
      p = this.fetch(url).then((b) => this.put(url, b)).catch((e) => {
        this.mirror.db.prepare("INSERT INTO files VALUES (?, NULL, NULL, NULL, ?) ON CONFLICT(url) DO UPDATE SET failed_at = excluded.failed_at").run(url, Date.now());
        throw e;
      }).finally(() => this.running.delete(url));
      this.running.set(url, p);
    }
    return p;
  }

  private async fetch(url: string): Promise<Uint8Array> {
    if (url.startsWith(PRIVATE)) return new Uint8Array(await (await this.cloud.privatePicture(url)).arrayBuffer());
    return download(url, this.ownOrigin);
  }
  forget() { rmSync(this.dir, { recursive: true, force: true }); mkdirSync(this.dir, { recursive: true }); }
}

export async function download(start: string, ownOrigin: string): Promise<Uint8Array> {
  let url = start;
  for (let hop = 0; hop < 5; hop++) {
    const u = new URL(url);
    if (u.origin !== ownOrigin) {
      if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("Not a web address");
      const host = u.hostname.replace(/^\[|\]$/g, "");
      const ips = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
      if (!ips.length || ips.some(isPrivateAddress)) throw new Error("This address is not on the public web");
    }
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(30_000), headers: { "User-Agent": "Mozilla/5.0 (compatible; Grove)", Accept: "image/*" } });
    const to = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && to) { url = new URL(to, url).href; continue; }
    if (!res.ok || !res.body) throw new Error(`The picture did not load (${res.status})`);
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) { size += part.byteLength; if (size > MAX) throw new Error("The picture is larger than 25 MB"); parts.push(part); }
    return new Uint8Array(Buffer.concat(parts));
  }
  throw new Error("Too many redirects");
}

export const readPicture = (file: PictureFile) => readFileSync(file.path);

/** The videos AI has watched, as files on this computer: they play here offline and an agent can open them. */
export class Videos {
  private missing = new Map<string, number>();
  private running = new Map<string, Promise<string | null>>();
  constructor(private readonly dir: string, private readonly cloud: CloudStore) { mkdirSync(dir, { recursive: true }); }
  path(id: string): string | null { const p = path.join(this.dir, `${id}.mp4`); return /^[0-9a-f-]{36}$/i.test(id) && existsSync(p) ? p : null; }
  get(id: string): Promise<string | null> {
    const had = this.path(id);
    // Not there a moment ago: not asked again on every look.
    if (had || !/^[0-9a-f-]{36}$/i.test(id) || Date.now() - (this.missing.get(id) ?? 0) < 600_000) return Promise.resolve(had);
    let p = this.running.get(id);
    if (!p) {
      p = this.fetch(id).catch(() => null).then((r) => { if (!r) this.missing.set(id, Date.now()); return r; }).finally(() => this.running.delete(id));
      this.running.set(id, p);
    }
    return p;
  }
  private async fetch(id: string): Promise<string | null> {
    const url = await this.cloud.videoUrl(id), res = url ? await fetch(url, { signal: AbortSignal.timeout(120_000) }) : null;
    if (!res?.ok) return null;
    const file = path.join(this.dir, `${id}.mp4`);
    writeFileSync(`${file}.part`, new Uint8Array(await res.arrayBuffer()));
    renameSync(`${file}.part`, file);
    return file;
  }
  keepOnly(ids: Set<string>) { for (const f of readdirSync(this.dir)) if (f.endsWith(".mp4") && !ids.has(f.slice(0, -4))) rmSync(path.join(this.dir, f), { force: true }); }
  forget() { this.missing.clear(); rmSync(this.dir, { recursive: true, force: true }); mkdirSync(this.dir, { recursive: true }); }
}
