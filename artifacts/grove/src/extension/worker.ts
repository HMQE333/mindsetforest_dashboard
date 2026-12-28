import { createClient } from "@supabase/supabase-js";
import { huesOf, paletteFromPixels } from "@app/image-palette";
import { cardOf, hostOf } from "../core/card";
import { CloudStore } from "../core/cloud";
import { buildIndex, spacesOf } from "../core/find";
import { MAX_PICTURE, PICTURE_TYPES, sniffPicture } from "../core/save";
import type { Note } from "../core/types";
import { addWords } from "../core/words";
import { parseVideo } from "../../../../supabase/functions/video-read/note.ts";
import { isWeb, plainLink, plainTitle } from "./links";
import type { Ask, Outcome, Status } from "./say";

declare const __SUPABASE_URL__: string, __SUPABASE_KEY__: string;
type Tab = chrome.tabs.Tab;

// ---- the database ------------------------------------------------------------------------

// The sign-in is kept where pages cannot read it.
void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
const kept = {
  getItem: async (k: string) => ((await chrome.storage.local.get(k))[k] as string | undefined) ?? null,
  setItem: (k: string, v: string) => chrome.storage.local.set({ [k]: v }),
  removeItem: (k: string) => chrome.storage.local.remove(k),
};
const store = new CloudStore(createClient(__SUPABASE_URL__, __SUPABASE_KEY__, { auth: { storage: kept, storageKey: "grove-auth", autoRefreshToken: false, detectSessionInUrl: false } }), () => void chrome.storage.local.remove(["grove-auth", "tags"]));

/** Chrome stops a worker it thinks is idle; while something is being saved it is not. */
let working = 0, beat: ReturnType<typeof setInterval> | undefined;
async function awake<T>(p: Promise<T>): Promise<T> {
  if (!working++) beat = setInterval(() => void chrome.runtime.getPlatformInfo(), 20_000);
  try { return await p; } finally { if (!--working) clearInterval(beat); }
}

// ---- what is not in the database yet -------------------------------------------------------

/** Written down before it is sent, so nothing is lost without a connection, a sign-in or a running worker. */
interface Job { id: string; at: number; title: string; text: string; source: string | null; pictures: string[]; host: string; problem?: string }
let turn: Promise<unknown> = Promise.resolve();
const jobs = async () => ((await chrome.storage.local.get("queue")).queue as Job[] | undefined) ?? [];
/** One change of the list at a time. */
const change = (f: (l: Job[]) => Job[]): Promise<void> => {
  const p = turn.then(async () => {
    const l = f(await jobs());
    await chrome.storage.local.set({ queue: l });
    await chrome.action.setBadgeBackgroundColor({ color: "#b93d18" });
    await chrome.action.setBadgeText({ text: l.length ? String(l.length) : "" });
    if (l.length) await chrome.alarms.create("again", { periodInMinutes: 2 }); else await chrome.alarms.clear("again");
  });
  turn = p.catch(() => undefined);
  return p;
};

const bytesOf = async (data: string) => (await fetch(data)).blob();
const dataUrl = async (b: Blob): Promise<string> => {
  const a = new Uint8Array(await b.arrayBuffer());
  let s = "";
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000));
  return `data:${b.type};base64,${btoa(s)}`;
};
/** Named by its bytes, whatever the site calls it; what the Archive does not take is redrawn. */
async function picture(b: Blob): Promise<Blob> {
  const type = sniffPicture(new Uint8Array(await b.slice(0, 16).arrayBuffer()));
  if (type && type in PICTURE_TYPES && b.size <= MAX_PICTURE) return b.slice(0, b.size, type);
  const bmp = await createImageBitmap(b).catch(() => { throw new Error("This kind of picture cannot be saved"); });
  const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height)), c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  return c.convertToBlob({ type: "image/webp", quality: 0.9 });
}
async function palette(b: Blob) {
  try {
    const bmp = await createImageBitmap(b), k = Math.min(1, 64 / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
    const x = new OffscreenCanvas(w, h).getContext("2d")!;
    x.drawImage(bmp, 0, 0, w, h);
    return paletteFromPixels(x.getImageData(0, 0, w, h).data);
  } catch { return []; }
}

const running = new Map<string, Promise<Outcome>>();
const whatOf = (j: Job): Outcome["what"] => ({ title: j.title && j.title !== "Image" ? j.title : j.text.slice(0, 160), host: j.host, picture: j.pictures[0] ?? "", video: !!parseVideo(j.text) });

/** Sends one thing. Its id is its own from the start: sent twice, it is still one note. */
function send(j: Job): Promise<Outcome> {
  const had = running.get(j.id);
  if (had) return had;
  const p = awake((async (): Promise<Outcome> => {
    const what = whatOf(j);
    try {
      const seen: { url: string; blob: Blob }[] = [];
      for (const [i, x] of j.pictures.entries()) {
        if (!x.startsWith("data:")) continue;
        const blob = await bytesOf(x), url = await store.upload(blob, blob.type);
        seen.push({ url, blob });
        // A second try does not upload it again.
        j.pictures[i] = url;
        await change((l) => l.map((o) => (o.id === j.id ? { ...o, pictures: [...j.pictures] } : o)));
      }
      const note = await store.add({ title: j.title, content: [...j.pictures.map((u) => `[image] ${u}`), j.text].filter(Boolean).join("\n\n"), source_url: j.source }, j.id, new Date(j.at).toISOString());
      await change((l) => l.filter((o) => o.id !== j.id));
      if (!j.pictures.length) await chrome.storage.session.set({ last: [{ id: j.id, key: j.text, at: Date.now() }, ...(await last())].slice(0, 30) });
      const c = cardOf(note);
      void awake((async () => (c.video && !c.video.read ? store.readVideo(j.id) : void (await Promise.all(c.pictures.map(async (u) => { const colours = await palette(seen.find((s) => s.url === u)?.blob ?? (await (await fetch(u)).blob())); return store.look(j.id, u, colours, huesOf(colours)); })))))().catch(() => undefined));
      return { state: "saved", what: { ...what, video: !!c.video }, tags: await tags() };
    } catch (e) {
      const m = e instanceof Error ? e.message : "That did not work";
      const state = /sign in first|jwt|refresh token/i.test(m) ? "signin" : /fetch|network/i.test(m) || !navigator.onLine ? "waiting" : "problem";
      const problem = state === "waiting" ? "No connection" : state === "signin" ? "Not signed in" : m;
      await change((l) => l.map((o) => (o.id === j.id ? { ...o, problem } : o)));
      return { state, problem: m, what, tags: [] };
    }
  })()).finally(() => running.delete(j.id));
  running.set(j.id, p);
  return p;
}
const sendAll = async () => { for (const j of await jobs()) if ((await send(j)).state === "signin") return; };

/** The tags the owner uses most, one tap away. Read again in the background, so nobody waits for them. */
async function tags(): Promise<string[]> {
  const had = (await chrome.storage.local.get("tags")).tags as { at: number; list: string[] } | undefined;
  const read = async () => {
    const [{ data }, sources] = await Promise.all([store.db.from("archive_blocks").select("id,tags").order("created_at", { ascending: false }).limit(1000), store.tagSources()]);
    const notes = ((data ?? []) as Pick<Note, "id" | "tags">[]).map((n) => ({ title: "", content: "", pillars: [], source_url: null, is_pinned: false, is_starred: false, created_at: "", updated_at: "", ...n, tags: n.tags ?? [] }));
    const list = spacesOf(notes, buildIndex(notes, [], sources), "mine").slice(0, 8).map((s) => s.tag);
    await chrome.storage.local.set({ tags: { at: Date.now(), list } });
    return list;
  };
  if (!had) return Promise.race([read().catch(() => []), new Promise<string[]>((r) => setTimeout(() => r([]), 1500))]);
  if (Date.now() - had.at > 1_800_000) void awake(read().catch(() => []));
  return had.list;
}

// ---- saving ------------------------------------------------------------------------------

const results = new Map<string, Promise<Outcome>>();
interface Last { id: string; key: string; at: number }
const last = async () => ((await chrome.storage.session.get("last")).last as Last[] | undefined) ?? [];

/** Shows the panel and saves at the same time: the page does not wait for one, nor the panel for the other. */
async function save(tab: Tab | undefined, make: () => Promise<Partial<Job>> | Partial<Job>, host: string) {
  const id = crypto.randomUUID();
  results.set(id, (async (): Promise<Outcome> => {
    let j: Job;
    try { j = { id, at: Date.now(), title: "", text: "", source: null, pictures: [], host, ...(await make()) }; }
    catch (e) { return { state: "problem", lost: true, problem: e instanceof Error ? e.message : "That did not work", what: { title: "", host, picture: "", video: false }, tags: [] }; }
    // The same thing twice in ten minutes is a second click, not a second note.
    const key = j.pictures.length ? "" : j.text, twin = key ? (await last()).find((x) => x.key === key && Date.now() - x.at < 600_000) : undefined;
    if (twin && (await store.notesById([twin.id]).catch(() => [])).length) { same.set(id, twin.id); return { state: "saved", again: true, what: whatOf(j), tags: await tags() }; }
    await change((l) => [...l, j]);
    return send(j);
  })());
  setTimeout(() => results.delete(id), 30 * 60_000);
  const [shown, r] = await Promise.all([show(tab, id), awake(results.get(id)!)]);
  if (!shown) await noPanel(id, r);
}
/** The note a panel speaks of, when that is one saved before. */
const same = new Map<string, string>();
const real = (id: string) => same.get(id) ?? id;

/** Chrome's own pages, the shop and PDFs take no panel: the icon says it, and a window opens only when there is something to do. */
async function noPanel(id: string, r: Outcome) {
  if (r.state !== "saved") return void (await win(id));
  await chrome.action.setBadgeBackgroundColor({ color: "#3f7d4e" });
  await chrome.action.setBadgeText({ text: "✓" });
  setTimeout(() => void change((l) => l), 2500);
}

const savePage = (tab: Tab) => {
  if (!isWeb(tab.url)) return quickNote(tab);
  const url = plainLink(tab.url);
  // A video is named by AI after what is in it.
  return save(tab, () => ({ text: url, title: parseVideo(url) ? "" : plainTitle(tab.title), source: url }), hostOf(url));
};
const saveLink = (tab: Tab | undefined, raw: string) => { const url = plainLink(raw); return save(tab, () => ({ text: url, source: isWeb(url) ? url : null }), hostOf(url)); };

/** Runs in the page: what is selected, with its line breaks. */
const selected = () => String(getSelection() ?? "");
/** Runs in the page: a picture only the page itself can read, and what it is called there. */
const fromPage = async (src: string) => {
  const a = await fetch(src);
  if (!a.ok) return "";
  const b = await a.blob();
  return new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsDataURL(b); });
};
const altOf = (src: string) => ([...document.images].find((i) => i.currentSrc === src || i.src === src)?.alt ?? "").replace(/\s+/g, " ").trim();
const inPage = async <A extends unknown[], T>(tab: Tab | undefined, frameId: number, func: (...a: A) => T, args: A): Promise<Awaited<T> | null> => {
  if (!tab?.id) return null;
  const r = await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [frameId] }, func, args }).catch(() => null);
  return (r?.[0]?.result ?? null) as Awaited<T> | null;
};
const savePicture = (tab: Tab | undefined, src: string, frame: number) => save(tab, async () => {
  const page = tab?.url && isWeb(tab.url) ? plainLink(tab.url) : null, alt = await inPage(tab, frame, altOf, [src]);
  let blob = src.startsWith("blob:") ? null : await fetch(src, { credentials: "include" }).then((r) => (r.ok ? r.blob() : null), () => null);
  // An answer that is a page saying no.
  if (!blob || /^text\/html/.test(blob.type)) { const d = await inPage(tab, frame, fromPage, [src]); blob = d ? await bytesOf(d) : null; }
  if (!blob) throw new Error("This site did not hand over the picture");
  return { pictures: [await dataUrl(await picture(blob))], title: alt && alt.length <= 90 ? alt : "Image", source: page };
}, tab?.url ? hostOf(tab.url) : "");
const saveText = (tab: Tab | undefined, plain: string, frame: number) => save(tab, async () => ({ text: ((await inPage(tab, frame, selected, [])) || plain).trim(), source: tab?.url && isWeb(tab.url) ? plainLink(tab.url) : null }), tab?.url ? hostOf(tab.url) : "");

async function quickNote(tab?: Tab) { if (!(await show(tab, "note"))) await win("note"); }

// ---- the panel ---------------------------------------------------------------------------

const panelUrl = (what: string) => chrome.runtime.getURL(`panel.html#${what}`);
const win = (what: string) => chrome.windows.create({ url: panelUrl(what), type: "popup", width: 400, height: 460 });

/** Runs in the page: the panel in its own frame, over everything, where the page can neither read nor style it. */
const frame = (src: string, focus: boolean) => {
  document.getElementById("save-to-grove")?.remove();
  const box = document.createElement("div"), f = document.createElement("iframe");
  box.id = "save-to-grove"; box.popover = "manual";
  box.style.cssText = "all:initial;position:fixed;inset:16px 16px auto auto;width:340px;max-width:calc(100vw - 32px);margin:0;padding:0;border:0;background:none;overflow:visible;z-index:2147483647;display:block".replace(/;/g, "!important;") + "!important";
  f.src = src; f.title = "Save to Grove";
  f.style.cssText = "all:initial;display:block;width:100%;height:112px;border:0;border-radius:14px;color-scheme:normal;background:#eff1f4;box-shadow:0 0 0 1px #0002,0 18px 50px -12px #0006";
  if (focus) f.addEventListener("load", () => f.focus());
  // Out of reach of the page's own styles.
  box.attachShadow({ mode: "open" }).append(f); document.documentElement.append(box);
  try { box.showPopover(); } catch { /* it still lies on top by its z-index */ }
};
const resize = (h: number) => { const f = document.getElementById("save-to-grove")?.shadowRoot?.querySelector("iframe"); if (f) f.style.height = `${h}px`; };
const unframe = () => { document.getElementById("save-to-grove")?.remove(); };
const heard = new Map<string, () => void>();

/** False when the panel cannot be shown there, or the page keeps it from loading. */
async function show(tab: Tab | undefined, what: string): Promise<boolean> {
  if (!tab?.id || !isWeb(tab.url)) return false;
  const key = `${what}:${tab.id}`, there = new Promise<boolean>((ok) => { heard.set(key, () => ok(true)); setTimeout(() => ok(false), 4000); });
  const put = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: frame, args: [panelUrl(what), what === "note"] }).then(() => true, () => false);
  const ok = put && (await there);
  heard.delete(key);
  if (put && !ok) await inPage(tab, 0, unframe, []);
  return ok;
}

async function answer(m: Ask, from: chrome.runtime.MessageSender): Promise<unknown> {
  // A panel in a page, unlike one in its own window, has a frame to size and close.
  const framed = from.tab && from.frameId ? from.tab : undefined;
  if (from.tab?.id) heard.get(`${new URL(from.url!).hash.slice(1)}:${from.tab.id}`)?.();
  switch (m.do) {
    case "wait": {
      const r = results.get(m.id);
      if (r) return r;
      const j = (await jobs()).find((x) => x.id === m.id);
      if (j) return send(j);
      throw new Error("This was saved a while ago. Find it in Grove.");
    }
    case "retry": { const j = (await jobs()).find((x) => x.id === m.id); if (!j) throw new Error("Save it once more from the page"); const r = send(j); results.set(m.id, r); return r; }
    case "words": return addWords(store, real(m.id), m.words, m.tags);
    case "undo": { await store.trash([real(m.id)]); const l = await last(); return chrome.storage.session.set({ last: l.filter((x) => x.id !== real(m.id)) }); }
    case "forget": return change((l) => l.filter((x) => x.id !== m.id));
    case "note": {
      const j: Job = { id: m.id, at: Date.now(), title: "", text: m.text.trim(), source: null, pictures: [], host: "" };
      for (const p of m.pictures) j.pictures.push(await dataUrl(await picture(await bytesOf(p))));
      if (!j.text && !j.pictures.length) throw new Error("There is nothing to save");
      if (!j.text) j.title = "Image";
      await change((l) => [...l.filter((x) => x.id !== j.id), j]);
      const r = send(j); results.set(m.id, r); return r;
    }
    case "signin": await store.signIn(m.email, m.password); await sendAll(); void tags(); return;
    case "signout": return store.signOut();
    case "status": return { email: (await store.user())?.email ?? null, waiting: (await jobs()).map((j) => ({ id: j.id, title: whatOf(j).title || "A picture", problem: j.problem ?? "On its way" })) } satisfies Status;
    case "size": if (framed) await inPage(framed, 0, resize, [Math.min(560, Math.max(60, Math.round(m.height)))]); return;
    case "close": if (framed) await inPage(framed, 0, unframe, []); return;
    case "open": return void (m.what === "note" ? await quickNote(from.tab) : await chrome.runtime.openOptionsPage());
  }
}

// ---- how it is called --------------------------------------------------------------------

chrome.runtime.onMessage.addListener((m: Ask, from, reply) => {
  if (from.id !== chrome.runtime.id || !from.url?.startsWith(chrome.runtime.getURL("panel.html"))) return;
  awake(answer(m, from)).then((value) => reply({ value }), (e: unknown) => reply({ error: e instanceof Error ? e.message : "That did not work" }));
  return true;
});
chrome.action.onClicked.addListener((tab) => void savePage(tab));
chrome.commands.onCommand.addListener((c, tab) => { if (c === "note") void quickNote(tab); });
chrome.contextMenus.onClicked.addListener((i, tab) => {
  if (i.menuItemId === "note") void quickNote(tab);
  else if (i.menuItemId === "link" && i.linkUrl) void saveLink(tab, i.linkUrl);
  else if (i.menuItemId === "picture" && i.srcUrl) void savePicture(tab, i.srcUrl, i.frameId ?? 0);
  else if (i.menuItemId === "text") void saveText(tab, i.selectionText ?? "", i.frameId ?? 0);
  else if (i.menuItemId === "page" && tab) void savePage(tab);
});
chrome.alarms.onAlarm.addListener(() => void sendAll());
chrome.runtime.onStartup.addListener(() => void change((l) => l).then(sendAll));
chrome.runtime.onInstalled.addListener(({ reason }) => {
  // Few entries on purpose: when only one fits, Chrome shows it without a submenu.
  chrome.contextMenus.removeAll(() => {
    const add = (id: string, title: string, contexts: `${chrome.contextMenus.ContextType}`[]) => chrome.contextMenus.create({ id, title, contexts: contexts as [`${chrome.contextMenus.ContextType}`] });
    add("page", "Save this page to Grove", ["page", "video"]);
    add("picture", "Save picture to Grove", ["image"]);
    add("link", "Save link to Grove", ["link"]);
    add("text", "Save text to Grove", ["selection"]);
    add("note", "Quick note", ["action"]);
  });
  if (reason === "install") void chrome.runtime.openOptionsPage();
});
