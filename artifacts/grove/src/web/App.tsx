import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { flushSync } from "react-dom";
import { ArrowLeft, Bot, LayoutGrid, Map as MapIcon, Moon, Search, Settings as Gear, SlidersHorizontal, Sun, X } from "lucide-react";
import { cardOf, readablePreview } from "../core/card";
import { mergeTags, removeTags } from "@app/archive-tags";
import { isSecret } from "../core/cloud";
import { buildIndex, findWords, mergeMeaning, NO_FILTERS, readQuery, spacesOf, type Filters } from "../core/find";
import { autoTitle } from "../core/card";
import { justSaved, PICTURE_TYPES } from "../core/save";
import type { LinkPreview, MeaningResult, NewNote, Note, NotePatch, PictureMeta, TagSource } from "../core/types";
import Agents from "./Agents";
import Card, { faceText, Picture as PictureIn } from "./Card";
import { backend, local, LOCAL, lookAt } from "./client";
import Detail from "./Detail";
import { Active, FilterLine, WhoseTags } from "./FilterLine";
import MapView from "./MapView";
import { useVideos } from "./videos";
import Settings from "./Settings";

type View = "all" | "spaces" | "map" | "mcp";
const PAGE = 60;
const viewNow = (): View => (location.hash === "#spaces" ? "spaces" : location.hash === "#map" ? "map" : location.hash === "#mcp" && !LOCAL ? "mcp" : "all");
const remembered = (): Filters => { try { return { ...NO_FILTERS, ...(JSON.parse(localStorage.getItem("grove.filters") ?? "{}") as Partial<Filters>) }; } catch { return NO_FILTERS; } };
const message = (e: unknown) => (e instanceof Error ? e.message : "That did not work");

export default function App({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  const [notes, setNotes] = useState<Note[] | null>(null), [pictures, setPictures] = useState<PictureMeta[]>([]), [sources, setSources] = useState<TagSource[]>([]), [previews, setPreviews] = useState<Record<string, LinkPreview | null>>({});
  const [text, setText] = useState(""), [filters, setAll] = useState<Filters>(remembered), [showFilters, setShowFilters] = useState(false);
  const [found, setFound] = useState<{ q: string; r: MeaningResult } | null>(null), [thinking, setThinking] = useState(false), [only, setOnly] = useState<string[] | null>(null);
  const [view, setView] = useState<View>(viewNow), [inside, setInside] = useState(""), [openId, setOpenId] = useState<string | null>(null), [settings, setSettings] = useState(false);
  const [selected, setSelected] = useState<string[]>([]), [limit, setLimit] = useState(PAGE), [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null), [saving, setSaving] = useState(0), [drag, setDrag] = useState(false);
  const [theme, setTheme] = useState(document.documentElement.dataset.theme ?? "light"), [cols, setCols] = useState(4);
  const latest = useRef(new Map<string, Note>());
  const search = useRef<HTMLInputElement>(null), grid = useRef<HTMLDivElement>(null), end = useRef<HTMLDivElement>(null);

  const say = useCallback((t: string, undo?: () => void) => setToast({ text: t, undo }), []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), toast.undo ? 9000 : 4500); return () => clearTimeout(t); }, [toast]);
  const set = useCallback((p: Partial<Filters>) => setAll((f) => { const n = { ...f, ...p }; localStorage.setItem("grove.filters", JSON.stringify(n)); return n; }), []);
  const go = useCallback((v: View) => { history.pushState(null, "", v === "all" ? location.pathname : `#${v}`); setView(v); setInside(""); setOnly(null); }, []);

  // -- data
  const load = useCallback(async () => {
    try {
      const [n, p, s] = await Promise.all([backend.store.notes(), backend.store.pictures().catch(() => []), backend.store.tagSources().catch(() => [])]);
      setNotes((old) => { const had = new Map(old?.map((o) => [o.id, o])); const next = n.map((x) => { const o = had.get(x.id); return o && o.updated_at === x.updated_at && o.waiting === x.waiting && o.problem === x.problem ? o : x; }); return old && next.length === old.length && next.every((x, i) => x === old[i]) ? old : next; });
      setPictures((old) => same(old, p)); setSources((old) => (old.length === s.length && JSON.stringify(old) === JSON.stringify(s) ? old : s));
    } catch (e) { say(message(e)); setNotes((o) => o ?? []); }
  }, [say]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => backend.watch(() => void load(), (v) => { setView("all"); setSettings(false); setOpenId(null); if (v.ids) { setOnly(v.ids); setText(""); } else { setOnly(null); setText(v.query ?? ""); void deep(v.query ?? ""); } }), [load]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const pop = () => { setView(viewNow()); setInside(""); }; window.addEventListener("popstate", pop); return () => window.removeEventListener("popstate", pop); }, []);

  const reload = useCallback(() => void load(), [load]), videos = useVideos(notes, reload, say);

  const ix = useMemo(() => buildIndex(notes ?? [], pictures, sources, previews), [notes, pictures, sources, previews]);
  const query = useDeferredValue(text);
  const q = useMemo(() => readQuery(query, filters), [query, filters]);
  const words = useMemo(() => (only ? (notes ?? []).filter((n) => only.includes(n.id)) : findWords(notes ?? [], q.words, q.filters, ix)), [notes, q, ix, only]);
  const list = useMemo(() => (!only && found && found.q === q.plain && !q.filters.exact ? mergeMeaning(words, found.r, notes ?? [], q.filters, ix) : words), [words, found, q, notes, ix, only]);
  const byId = useMemo(() => new Map((notes ?? []).map((n) => [n.id, n])), [notes]);
  latest.current = byId;
  const tags = useMemo(() => spacesAll(notes ?? [], ix), [notes, ix]);
  // For the small page that opens after "Share → Grove", which does not read the whole board.
  useEffect(() => { if (notes?.length) localStorage.setItem("grove.tags", JSON.stringify(spacesOf(notes, ix, "mine").slice(0, 10).map((s) => s.tag))); }, [notes, ix]);
  const areas = useMemo(() => [...new Set((notes ?? []).flatMap((n) => n.pillars))].filter((p) => p !== "uncategorized").sort(), [notes]);
  const hues = useMemo(() => [...new Set(pictures.flatMap((p) => p.hues))], [pictures]);

  // -- finding by meaning: on Enter, or by itself when no words match
  const asked = useRef("");
  const deep = useCallback(async (raw: string) => {
    const p = readQuery(raw).plain;
    if (p.length < 2) return;
    asked.current = p; setThinking(true);
    try { const r = await backend.store.meaning(p); if (asked.current === p) { setFound({ q: p, r }); if (r.problem) say(r.problem); } }
    catch (e) { say(message(e)); }
    finally { if (asked.current === p) setThinking(false); }
  }, [say]);
  useEffect(() => {
    if (!notes || only || words.length || q.filters.exact || q.plain.length < 3 || asked.current === q.plain) return;
    const t = setTimeout(() => void deep(q.plain), 600);
    return () => clearTimeout(t);
  }, [notes, only, words.length, q, deep]);
  useEffect(() => { setLimit(PAGE); }, [q, only, view, inside]);

  // -- link previews, for the cards on screen
  const askedLinks = useRef(new Set<string>());
  useEffect(() => {
    const urls = [...new Set(list.slice(0, limit).map((n) => cardOf(n)).filter((c) => (c.kind === "link" || c.kind === "video") && c.link).map((c) => c.link!))].filter((u) => !askedLinks.current.has(u)).slice(0, 40);
    if (!urls.length) return;
    urls.forEach((u) => askedLinks.current.add(u));
    backend.store.previews(urls).then((p) => {
      if (Object.keys(p).length) setPreviews((o) => ({ ...o, ...Object.fromEntries(Object.entries(p).map(([u, x]) => [u, readablePreview(x)])) }));
      // The function reads a few pages per call; the rest are asked for again next time round.
      urls.filter((u) => !(u in p)).forEach((u) => setTimeout(() => askedLinks.current.delete(u), 3000));
    }, () => undefined);
  }, [list, limit, previews]);

  // -- saving
  const add = useCallback(async (n: NewNote): Promise<Note | null> => {
    const twin = justSaved(notes ?? [], n.content);
    if (twin) { say("You saved this a moment ago"); return twin; }
    setSaving((s) => s + 1);
    try {
      const saved = await backend.store.add(n);
      setNotes((o) => [saved, ...(o ?? []).filter((x) => x.id !== saved.id)]);
      say(saved.waiting ? "Saved here. It is sent when you are online" : "Saved", () => void remove([saved.id], true));
      const v = cardOf(saved).video;
      if (v && !v.read && !saved.waiting) videos.watch([saved.id]);
      if (!saved.waiting) for (const u of cardOf(saved).pictures) void lookAt(saved.id, u).then((m) => m && setPictures((p) => [...p.filter((x) => x.url !== u), m]), () => undefined);
      return saved;
    } catch (e) { say(message(e)); return null; } finally { setSaving((s) => s - 1); }
  }, [notes, say, videos.watch]); // eslint-disable-line react-hooks/exhaustive-deps
  const addFiles = useCallback(async (files: File[]) => {
    const good = files.filter((f) => f.type in PICTURE_TYPES);
    if (good.length < files.length) say(`${files.length - good.length} left out: only PNG, JPG, WebP, GIF and AVIF pictures`);
    // The space that is open, or the tags being looked at, is where a new picture goes.
    for (const f of good) {
      setSaving((s) => s + 1);
      try { const url = await backend.upload(f); await add({ content: `[image] ${url}`, title: /^(image|blob)\.\w+$/i.test(f.name) ? "Picture" : f.name.replace(/\.[^.]+$/, "").slice(0, 60), tags: q.filters.tags }); }
      catch (e) { say(message(e)); } finally { setSaving((s) => s - 1); }
    }
  }, [add, say, q.filters.tags]);
  const update = useCallback(async (id: string, p: NotePatch, was?: { title: string; content: string }) => {
    try { const n = await backend.store.update(id, p, was); latest.current.set(id, n); setNotes((o) => (o ?? []).map((x) => (x.id === id ? n : x))); return true; }
    catch (e) { say(message(e)); if (was) void load(); return false; }
  }, [say, load]);
  /** Tag changes go one after another, each from the note as the last one left it: two quick clicks keep both. */
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const retag = useCallback((id: string, add: string[], off: string[]): Promise<boolean> => {
    const job = line.current.then(async () => {
      const n = latest.current.get(id);
      if (!n) return false;
      const tags = removeTags(mergeTags(n.tags, add), off);
      return JSON.stringify(tags) === JSON.stringify(n.tags) || update(id, { tags });
    });
    line.current = job.catch(() => undefined);
    return job;
  }, [update]);
  const answer = useCallback(async (id: string, a: { tag: string; accepted: boolean; source: string }[]) => {
    try { await backend.store.answerTags(id, a); const at = new Date().toISOString(); setSources((s) => [...s, ...a.map((x) => ({ ...x, block_id: id, created_at: at }))]); return true; } catch (e) { say(message(e)); return false; }
  }, [say]);
  const remove = useCallback(async (ids: string[], quiet = false) => {
    try {
      await backend.store.trash(ids);
      setNotes((o) => (o ?? []).filter((n) => !ids.includes(n.id))); setSelected((s) => s.filter((i) => !ids.includes(i))); setOpenId((o) => (o && ids.includes(o) ? null : o));
      if (!quiet) say(ids.length > 1 ? `${ids.length} moved to the trash` : "Moved to the trash", () => void backend.store.restore(ids).then(load, (e) => say(message(e)))); else setToast(null);
    } catch (e) { say(message(e)); }
  }, [say, load]);

  const typing = (t: EventTarget | null) => t instanceof HTMLElement && /^(INPUT|TEXTAREA)$/.test(t.tagName);
  const paste = (e: ClipboardEvent) => {
    // Excel and Word put a picture of the text beside the text: in a field the text is meant.
    if (typing(e.target) && e.clipboardData.getData("text/plain").trim()) return;
    const files = [...e.clipboardData.files];
    if (files.length) { e.preventDefault(); void addFiles(files); return; }
    if (typing(e.target) || openId || settings) return;
    const t = e.clipboardData.getData("text/plain").trim();
    if (t) { e.preventDefault(); void add({ content: t, tags: q.filters.tags }); }
  };
  const drop = (e: DragEvent) => {
    e.preventDefault(); setDrag(false);
    const files = [...e.dataTransfer.files];
    if (files.length) void addFiles(files);
    else { const t = (e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain")).trim(); if (t) void add({ content: t, tags: q.filters.tags }); }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "/" && !typing(e.target) && !openId && !settings) { e.preventDefault(); search.current?.focus(); }
      if (e.key === "Escape" && !openId && !settings) { if (selected.length) setSelected([]); else if (only) setOnly(null); else if (text) setText(""); }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [openId, settings, selected.length, only, text]);

  // -- layout
  useEffect(() => {
    const el = grid.current; if (!el) return;
    const ro = new ResizeObserver(() => setCols(Math.max(1, Math.min(9, Math.floor((el.clientWidth + 24) / (el.clientWidth < 560 ? 170 : 236))))));
    ro.observe(el); return () => ro.disconnect();
  }, [view, inside, notes === null]);
  useEffect(() => {
    const el = end.current; if (!el) return;
    const io = new IntersectionObserver((x) => { if (x.some((i) => i.isIntersecting)) setLimit((l) => l + PAGE); }, { rootMargin: "1200px" });
    io.observe(el); return () => io.disconnect();
  }, [view, limit, list.length]);
  const columns = useMemo(() => {
    const out: Note[][] = Array.from({ length: cols }, () => []), tall = new Array<number>(cols).fill(0);
    if (!only && !q.words.length) tall[0] = 1.1; // the card for a new note
    for (const n of list.slice(0, limit)) {
      const c = cardOf(n), i = tall.indexOf(Math.min(...tall));
      out[i].push(n);
      tall[i] += c.kind === "picture" ? 1.25 : c.video && c.pictures.length ? 1.5 : c.kind === "colour" || c.kind === "palette" ? 0.75 : c.kind === "link" || c.kind === "video" ? 0.85 : 0.45 + Math.min(1.1, c.text.length / 330);
    }
    return out;
  }, [list, limit, cols, only, q.words.length]);

  const select = useCallback((id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])), []);
  useEffect(() => { if (LOCAL) void local("select", { ids: selected }).catch(() => undefined); }, [selected]);
  const open = useCallback((id: string) => setOpenId(id), []);
  const step = (by: 1 | -1) => { const i = list.findIndex((n) => n.id === openId), n = list[i + by]; if (n) setOpenId(n.id); };
  const forAgent = () => {
    const all = selected.map((id) => byId.get(id)).filter((n): n is Note => !!n), open = all.filter((n) => !isSecret(n, cardOf(n).pictures.map((u) => ix.metaByUrl.get(u)?.text_in_image ?? "").join("\n")));
    const left = all.length - open.length;
    const t = open.map((n) => { const c = cardOf(n); return [`## ${n.title}`, c.text, ...c.pictures.filter((u) => u.startsWith("http")).map((u) => `Picture: ${u}\n${ix.metaByUrl.get(u)?.description ?? ""}`), c.link ? `Link: ${c.link}` : ""].filter(Boolean).join("\n"); }).join("\n\n");
    navigator.clipboard.writeText(t).then(() => say(left ? `Copied. ${left} left out: ${left > 1 ? "they look" : "it looks"} like a password` : "Copied for your agent"), () => say("The browser did not allow copying"));
  };
  const flip = () => { const t = theme === "dark" ? "light" : "dark"; document.documentElement.dataset.theme = t; localStorage.setItem("grove.theme", t); setTheme(t); };
  const spaces = useMemo(() => (view === "spaces" ? spacesOf(notes ?? [], ix, filters.tagsFrom, inside) : []), [view, notes, ix, filters.tagsFrom, inside]);
  const openSpace = (tag: string, deeper: boolean) => { if (deeper) { setInside(tag); return; } set({ tags: [tag] }); setText(""); go("all"); };
  const current = openId ? byId.get(openId) : undefined;
  const page = view === "spaces" || view === "mcp"; // something other than the cards
  const filtering = !!q.plain || !!only || JSON.stringify(q.filters) !== JSON.stringify(NO_FILTERS);

  return (
    <div className={`app at-${view}`} onPaste={paste} onDragOver={(e) => { if (!openId && [...e.dataTransfer.types].some((t) => t === "Files" || t === "text/uri-list")) { e.preventDefault(); setDrag(true); } }} onDragLeave={(e) => { if (e.currentTarget === e.target) setDrag(false); }} onDrop={drop}>
      <nav aria-label="Views">
        <button className="logo" aria-label="Everything" aria-current={view === "all"} onClick={() => { go("all"); setText(""); }}><img src="/icon.svg" alt="" /><span>grove</span><small aria-hidden>All</small></button>
        <div>
          <button aria-label={theme === "dark" ? "Light" : "Dark"} title={theme === "dark" ? "Light" : "Dark"} onClick={flip}>{theme === "dark" ? <Sun /> : <Moon />}<small aria-hidden>{theme === "dark" ? "Light" : "Dark"}</small></button>
          <button aria-label="Map" title="Map" aria-current={view === "map"} onClick={() => go(view === "map" ? "all" : "map")}><MapIcon /><small aria-hidden>Map</small></button>
          <button aria-label="Spaces" title="Spaces" aria-current={view === "spaces"} onClick={() => go(view === "spaces" ? "all" : "spaces")}><LayoutGrid /><small aria-hidden>Spaces</small></button>
          {!LOCAL && <button aria-label="MCP" title="MCP: connect your agents" aria-current={view === "mcp"} onClick={() => go(view === "mcp" ? "all" : "mcp")}><Bot /><small aria-hidden>MCP</small></button>}
          <button aria-label="Settings" title="Settings" onClick={() => setSettings(true)}><Gear /><small aria-hidden>Settings</small></button>
        </div>
      </nav>
      <main>
        <header>
          <form role="search" onSubmit={(e) => { e.preventDefault(); if (page) go("all"); setOnly(null); if (!q.filters.exact) void deep(text); }}>
            <input ref={search} value={text} onChange={(e) => { setText(e.target.value); setOnly(null); if (page && e.target.value) go("all"); }} placeholder="Search my grove…" aria-label="Search my grove" spellCheck={false} />
            {text && <button type="button" aria-label="Clear" onClick={() => { setText(""); search.current?.focus(); }}><X /></button>}
            {view !== "mcp" && <button type="button" className={showFilters ? "on" : ""} aria-label="Filters" title="Filters" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}><SlidersHorizontal /></button>}
            <button aria-label="Search by meaning" title="Search by meaning (Enter)"><Search /></button>
          </form>
          {showFilters && view !== "mcp" && <FilterLine f={filters} set={set} areas={areas} hues={hues} anySmart={(notes ?? []).some((n) => n.smart)} />}
          {view !== "mcp" && <Active f={q.filters} set={(p) => { set(p); setText(q.plain); }} />}
          {(text || only) && !page && <p className="tip" role="status">{thinking ? "Looking for the meaning…" : only ? <>{list.length} your agent wants to show you. <button className="quiet" onClick={() => setOnly(null)}>Show everything</button></> : found?.q === q.plain && list.length > words.length ? `${words.length} with these words, ${list.length - words.length} close in meaning` : <>{list.length} found{!q.filters.exact && q.plain && found?.q !== q.plain ? <>. Press <kbd>Enter</kbd> to search by meaning</> : ""}</>}</p>}
        </header>
        {notes === null ? <p className="empty" role="status">Opening your grove…</p>
          : view === "mcp" ? <Agents onOpen={open} refresh={reload} />
          : view === "map" ? <MapView notes={list} ix={ix} previews={previews} from={filters.tagsFrom} onOpen={open} />
          : view === "spaces" ? (
            <section className="spaces" aria-label="Spaces">
              <div className="spacehead">{inside && <button className="quiet" onClick={() => setInside(inside.includes("/") ? inside.slice(0, inside.lastIndexOf("/")) : "")}><ArrowLeft />{inside}</button>}{!showFilters && <WhoseTags f={filters} set={set} />}</div>
              {inside && <Tile name={`All of ${inside}`} count={null} covers={[]} onClick={() => openSpace(inside, false)} ix={ix} previews={previews} />}
              {spaces.map((s) => <Tile key={s.tag} name={s.name} count={s.count} ai={s.by === "ai"} covers={s.covers} onClick={() => openSpace(s.tag, tags.some((t) => t.startsWith(`${s.tag}/`)))} ix={ix} previews={previews} />)}
              {!spaces.length && <p className="empty">Hashtags become spaces here. Write #something in a note.</p>}
            </section>
          ) : (
            <div className="grid" ref={grid}>
              {columns.map((col, i) => (
                <div key={i} className="col">
                  {i === 0 && !only && !q.words.length && <NewCard busy={saving > 0} onSave={(t) => add({ content: t, tags: q.filters.tags })} />}
                  {col.map((n) => { const c = cardOf(n); return <Card key={n.id} note={n} preview={c.link ? previews[c.link] : undefined} meta={ix.metaByUrl.get(c.pictures[0])} selected={selected.includes(n.id)} selecting={selected.length > 0} onOpen={open} onSelect={select} />; })}
                </div>
              ))}
              {!list.length && !thinking && <p className="empty">{filtering ? "Nothing here matches." : "Paste, drop or type anything to begin."}</p>}
              {limit < list.length && <div ref={end} className="more" />}
            </div>
          )}
      </main>
      {selected.length > 0 && <div className="selbar" role="toolbar" aria-label="Selected cards"><span>{selected.length} selected</span><button onClick={forAgent}>Copy for agent</button><form onSubmit={async (e) => { e.preventDefault(); const i = e.currentTarget.elements.namedItem("t") as HTMLInputElement, t = i.value.trim().replace(/^#/, "").toLowerCase().replace(/\s+/g, "-"); if (!t) return; i.value = ""; let ok = 0; for (const id of selected) { if (await retag(id, [t], [])) { ok++; await answer(id, [{ tag: t, accepted: true, source: "manual" }]); } } say(`#${t} on ${ok}`); }}><input name="t" placeholder="Add a tag" aria-label="Add a tag to all" /></form><button onClick={() => void remove(selected)}>Delete</button><button aria-label="Unselect all" onClick={() => setSelected([])}><X /></button></div>}
      {current && <Detail key={current.id} note={current} videos={videos} ix={ix} previews={previews} notes={byId} knownTags={tags} onClose={() => setOpenId(null)} onOpen={open} onStep={step} onTag={(t, ai) => { set({ tags: [t], ...(ai ? { tagsFrom: "all" as const } : {}) }); setText(""); setOpenId(null); go("all"); }} update={update} retag={retag} say={say} answer={answer} remove={(ids) => void remove(ids)} refresh={() => void load()} />}
      {settings && <Settings videos={videos} email={email} notes={notes ?? []} ix={ix} onClose={() => setSettings(false)} onSignOut={onSignOut} refresh={() => void load()} />}
      {toast && <div className="toast" role="status">{toast.text}{toast.undo && <button onClick={() => { toast.undo!(); setToast(null); }}>Undo</button>}</div>}
      {drag && <div className="dropping">Drop it in your grove</div>}
    </div>
  );
}
/** The same descriptions keep their objects, so nothing is worked out again for them. */
function same(old: PictureMeta[], now: PictureMeta[]): PictureMeta[] {
  const had = new Map(old.map((p) => [p.url, p])), next = now.map((p) => { const o = had.get(p.url); return o && (o === p || JSON.stringify(o) === JSON.stringify(p)) ? o : p; });
  return next.length === old.length && next.every((p, i) => p === old[i]) ? old : next;
}
const spacesAll = (notes: Note[], ix: ReturnType<typeof buildIndex>) => [...new Set(notes.flatMap((n) => ix.tags.get(n.id)?.mine ?? []))].sort();

function NewCard({ onSave, busy }: { onSave: (t: string) => Promise<Note | null>; busy: boolean }) {
  const [t, set] = useState(() => localStorage.getItem("grove.draft") ?? "");
  useEffect(() => { localStorage.setItem("grove.draft", t); }, [t]);
  const save = async () => { 
    if (!t.trim() || busy || !(await onSave(t))) return;
    // What was typed meanwhile stays. At once, or the next key press would bring the saved words back.
    flushSync(() => set((cur) => (cur.startsWith(t) ? cur.slice(t.length).trimStart() : cur)));
  };
  return (
    <div className="card new"><div className="face">
      <label htmlFor="new-note">Add new note</label>
      <textarea id="new-note" value={t} onChange={(e) => set(e.target.value)} placeholder="Start typing here…" onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void save(); } }} />
      {(t.trim() || busy) && <button className="solid" disabled={busy} title={`Save “${autoTitle(t).slice(0, 30)}” (Ctrl+Enter)`} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>}
    </div></div>
  );
}

function Tile({ name, count, ai, covers, onClick, ix, previews }: { name: string; count: number | null; ai?: boolean; covers: Note[]; onClick: () => void; ix: ReturnType<typeof buildIndex>; previews: Record<string, LinkPreview | null> }) {
  return <button className="space" onClick={onClick}><div className={`covers n${covers.length}`}>{covers.map((n) => { const c = cardOf(n); return <div key={n.id} className="mini"><Face n={n} src={c.pictures[0] ?? c.thumb ?? (c.link ? previews[c.link]?.image ?? null : null)} alt={ix.metaByUrl.get(c.pictures[0])?.description ?? ""} /></div>; })}</div><span>{name}{ai && <i> AI</i>}</span>{count !== null && <small>{count}</small>}</button>;
}
function Face({ n, src, alt }: { n: Note; src: string | null; alt: string }) {
  const c = cardOf(n), [gone, setGone] = useState(false);
  if (src && !gone) return <PictureIn url={src} alt={alt} onMissing={() => setGone(true)} />;
  if (c.colours.length) return <div className="swatch">{c.colours.map((h) => <i key={h} style={{ background: h }} />)}</div>;
  return <p>{faceText(n, c).slice(0, 120)}</p>;
}
