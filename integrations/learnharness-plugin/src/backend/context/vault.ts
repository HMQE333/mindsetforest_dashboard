/** Reading an Obsidian vault, or any folder of Markdown: read only, bounded, and never outside the
 * chosen folder. Links are not followed, hidden folders (.obsidian, .trash) are not entered. */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { looksLikeCredential } from "../services/redact.ts";
import type { Digest, FolderCheck } from "../../shared/types.ts";

const MAX_NOTES = 5000, MAX_ENTRIES = 40_000, MAX_DEPTH = 16;
const MAX_FILE = 512 * 1024, MAX_TOTAL = 24 * 1024 * 1024;

export interface VaultNote { /** Path inside the folder with "/", without ".md". */ name: string; title: string; text: string; mtime: number }
export interface VaultRead { notes: VaultNote[]; skipped: NonNullable<Digest["skipped"]>; /** A limit was reached: there is more. */ more: boolean }
interface Entry { file: string; name: string }

async function list(root: string, signal?: AbortSignal): Promise<{ entries: Entry[]; more: boolean }> {
	const entries: Entry[] = [], queue = [{ dir: root, rel: "", depth: 0 }];
	let seen = 0;
	for (let next = queue.shift(); next; next = queue.shift()) {
		signal?.throwIfAborted();
		let items;
		// The chosen folder must be readable; one locked folder inside it is no reason to stop.
		try { items = await fs.readdir(next.dir, { withFileTypes: true }); } catch (error) { if (next.depth === 0) throw error; continue; }
		items.sort((a, b) => a.name.localeCompare(b.name));
		for (const item of items) {
			if (++seen > MAX_ENTRIES || entries.length >= MAX_NOTES) return { entries, more: true };
			if (item.name.startsWith(".") || item.name === "node_modules" || item.isSymbolicLink()) continue;
			const rel = next.rel ? `${next.rel}/${item.name}` : item.name, file = path.join(next.dir, item.name);
			if (item.isDirectory()) { if (next.depth < MAX_DEPTH) queue.push({ dir: file, rel, depth: next.depth + 1 }); }
			else if (item.isFile() && /\.md$/i.test(item.name)) entries.push({ file, name: rel.replace(/\.md$/i, "") });
		}
	}
	return { entries, more: false };
}
/** Properties block ("---") off; its tags stay useful, so they are kept as a line. */
function body(text: string): string {
	const front = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
	if (!front) return text.replace(/^\uFEFF/, "");
	const tags = /^tags?:\s*(.*(?:\r?\n\s*-\s+.*)*)/im.exec(front[1]!)?.[1]?.replace(/[[\]"',\-\r\n]+/g, " ").trim();
	return `${tags ? `${tags.split(/\s+/).map((t) => (t.startsWith("#") ? t : `#${t}`)).join(" ")}\n` : ""}${text.slice(front[0].length)}`;
}

/** Reads a folder again only where files changed. One per activation; `forget` frees it. */
export function createVaultReader() {
	const cache = new Map<string, Map<string, { mtime: number; size: number; note?: VaultNote; why?: "looks-secret" | "too-big" | "unreadable" }>>();
	return {
		forget(folder?: string) { if (folder) cache.delete(folder); else cache.clear(); },
		async read(folder: string, signal?: AbortSignal): Promise<VaultRead> {
			const root = await fs.realpath(folder);
			const found = await list(root, signal);
			const before = cache.get(folder), now: typeof before = new Map();
			let total = 0, more = found.more;
			const load = async ({ file, name }: Entry) => {
				signal?.throwIfAborted();
				try {
					const stat = await fs.lstat(file);
					if (!stat.isFile()) return;
					const old = before?.get(file);
					if (old && old.mtime === stat.mtimeMs && old.size === stat.size) { total += stat.size; now.set(file, old); return; }
					const base = { mtime: stat.mtimeMs, size: stat.size };
					if (stat.size > MAX_FILE) { now.set(file, { ...base, why: "too-big" }); return; }
					if (total + stat.size > MAX_TOTAL) { more = true; return; }
					total += stat.size;
					const raw = await fs.readFile(file, "utf8"), title = name.split("/").at(-1)!;
					if (looksLikeCredential({ name: title, text: raw })) { now.set(file, { ...base, why: "looks-secret" }); return; }
					now.set(file, { ...base, note: { name, title, text: body(raw), mtime: stat.mtimeMs } });
				} catch (error) {
					if (signal?.aborted) throw error;
					now.set(file, { mtime: 0, size: 0, why: "unreadable" });
				}
			};
			for (let i = 0; i < found.entries.length; i += 32) await Promise.all(found.entries.slice(i, i + 32).map(load));
			cache.set(folder, now);
			const notes: VaultNote[] = [], skipped: VaultRead["skipped"] = [];
			for (const { file, name } of found.entries) {
				const row = now.get(file);
				if (row?.note) notes.push(row.note); else if (row?.why) skipped.push({ name, why: row.why });
			}
			return { notes, skipped, more };
		},
	};
}
export type VaultReader = ReturnType<typeof createVaultReader>;

/** The folder itself or the nearest parent that holds `.obsidian`. */
export async function vaultRoot(folder: string): Promise<string | undefined> {
	for (let at = path.resolve(folder); ; at = path.dirname(at)) {
		try { if ((await fs.stat(path.join(at, ".obsidian"))).isDirectory()) return at; } catch { /* go up */ }
		if (path.dirname(at) === at) return undefined;
	}
}
export async function checkFolder(reader: VaultReader, folder: string, signal?: AbortSignal): Promise<FolderCheck> {
	const { notes, skipped } = await reader.read(folder, signal);
	const sample = [...notes].sort((a, b) => b.mtime - a.mtime).slice(0, 5).map((n) => n.title);
	return { folder, isVault: !!(await vaultRoot(folder)), notes: notes.length, skipped: skipped.length, sample };
}

/** Obsidian's own list of vaults, in the places its installers use. */
export async function knownVaults(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): Promise<{ name: string; folder: string }[]> {
	const places = process.platform === "win32" ? [path.join(env.APPDATA ?? path.join(home, "AppData", "Roaming"), "obsidian")]
		: process.platform === "darwin" ? [path.join(home, "Library", "Application Support", "obsidian")]
		: [path.join(env.XDG_CONFIG_HOME ?? path.join(home, ".config"), "obsidian"), path.join(home, ".var", "app", "md.obsidian.Obsidian", "config", "obsidian"), path.join(home, "snap", "obsidian", "current", ".config", "obsidian")];
	const out = new Map<string, { name: string; folder: string; ts: number }>();
	for (const place of places) {
		let vaults: unknown;
		try { vaults = (JSON.parse(await fs.readFile(path.join(place, "obsidian.json"), "utf8")) as { vaults?: unknown }).vaults; } catch { continue; }
		for (const v of Object.values(vaults && typeof vaults === "object" ? vaults : {}) as { path?: unknown; ts?: unknown }[]) {
			if (typeof v?.path !== "string") continue;
			try { if (!(await fs.stat(v.path)).isDirectory()) continue; } catch { continue; }
			out.set(v.path, { name: path.basename(v.path), folder: v.path, ts: Number(v.ts) || 0 });
		}
	}
	return [...out.values()].sort((a, b) => b.ts - a.ts).map(({ name, folder }) => ({ name, folder }));
}

/** A file name that Windows, macOS and Obsidian links all accept. */
export function fileName(title: string): string {
	const clean = title.replace(/[<>:"/\\|?*#^[\]\p{Cc}]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 100).replace(/^\.+|[. ]+$/g, "");
	return !clean || /^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(clean) ? `Note ${clean}`.trim() : clean;
}
/** Add text to the end of `<vault>/<folder>/<title>.md`. One write in append mode: what is in the
 * file, also what Obsidian saved a moment ago, is never rewritten. Returns the path in the vault. */
export async function appendNote(vault: string, folder: string, title: string, markdown: string): Promise<string> {
	const root = await fs.realpath(vault);
	const inside = folder.split(/[\\/]+/).filter((p) => p && p !== "." && p !== "..").map(fileName);
	const dir = path.join(root, ...inside);
	await fs.mkdir(dir, { recursive: true });
	const real = await fs.realpath(dir), away = path.relative(root, real);
	if (away.startsWith("..") || path.isAbsolute(away)) throw new Error("The folder leads out of the vault");
	const file = path.join(real, `${fileName(title)}.md`);
	const stat = await fs.lstat(file).catch(() => undefined);
	if (stat && !stat.isFile()) throw new Error("The note is a link or a folder");
	const handle = await fs.open(file, "a");
	try {
		const data = Buffer.from(`${stat?.size ? "\n\n" : ""}${markdown.trim()}\n`, "utf8");
		const { bytesWritten } = await handle.write(data);
		if (bytesWritten !== data.length) throw new Error("The disk is full");
		await handle.sync();
	} finally { await handle.close(); }
	return [...inside, `${fileName(title)}.md`].join("/");
}
