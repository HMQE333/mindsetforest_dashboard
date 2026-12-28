import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, Pin, Play, Sparkles, Star, Trash2, X } from "lucide-react";
import { normaliseTag } from "@app/archive-tags";
import { captionOf, cardOf, youtubeId } from "../core/card";
import type { Index } from "../core/find";
import type { LinkPreview, Note, NotePatch, TagChip } from "../core/types";
import { backend, lookAt, usePicture } from "./client";
import type { Videos } from "./videos";
import { splitBody, withBody } from "./body";
import Card, { Picture } from "./Card";

interface Base { title: string; content: string }
interface Props {
  videos: Videos;  note: Note; ix: Index; previews: Record<string, LinkPreview | null>; notes: Map<string, Note>; knownTags: string[];
  onClose: () => void; onOpen: (id: string) => void; onStep: (by: 1 | -1) => void; onTag: (tag: string, ai: boolean) => void;
  update: (id: string, p: NotePatch, was?: Base) => Promise<boolean>; retag: (id: string, add: string[], off: string[]) => Promise<boolean>; answer: (id: string, a: { tag: string; accepted: boolean; source: string }[]) => Promise<boolean>; say: (t: string) => void; remove: (ids: string[]) => void; refresh: () => void;
}

export default function Detail({ videos, note, ix, previews, notes, knownTags, onClose, onOpen, onStep, onTag, update, retag, say, answer, remove, refresh }: Props) {
  const c = cardOf(note), tags = ix.tags.get(note.id)!, meta = c.pictures.map((u) => ix.metaByUrl.get(u)).find(Boolean);
  // What the card is stays as it was when opened: typing a long note under a picture must not turn it into something else.
  const [kind] = useState(c.kind);
  const key = `grove.draft.${note.id}`;
  /** The version the draft was made from. Only a draft that differs from it is ever written. */
  const start = useRef<{ base: Base; title: string; text: string } | null>(null);
  if (!start.current) {
    const base: Base = { title: note.title, content: note.content };
    start.current = { base, title: base.title, text: splitBody(base.content).body };
    try { const d = JSON.parse(localStorage.getItem(key) ?? "null") as { base: Base; title: string; text: string } | null; if (d) start.current = d; } catch { /* an unreadable draft is no draft */ }
  }
  const [base, setBase] = useState(start.current.base), [title, setTitle] = useState(start.current.title), [text, setText] = useState(start.current.text), [saved, setSaved] = useState("");
  const [chips, setChips] = useState<TagChip[] | null>(null), [like, setLike] = useState<string[]>([]), [shot, setShot] = useState(0), [looking, setLooking] = useState(false), [problem, setProblem] = useState("");
  const box = useRef<HTMLDivElement>(null), saving = useRef<Promise<boolean> | null>(null), left = useRef(false);
  const { head, body } = splitBody(base.content);
  const dirty = (title.trim() !== "" && title !== base.title) || (text !== body && (text.trim() !== "" || head !== ""));
  const moved = note.title !== base.title || note.content !== base.content;
  const now = useRef({ base, title, text, head, body, dirty, moved, note }); now.current = { base, title, text, head, body, dirty, moved, note };

  const take = (b: Base) => { setBase(b); setTitle(b.title); setText(splitBody(b.content).body); };
  /** Changed elsewhere: an untouched card takes the new text over; a touched one asks. */
  const conflict = moved && dirty && !saving.current;
  useEffect(() => { if (moved && !dirty && !saving.current) take({ title: note.title, content: note.content }); }, [moved, dirty, note.title, note.content]);
  useEffect(() => { if (dirty) localStorage.setItem(key, JSON.stringify({ base, title, text })); else localStorage.removeItem(key); }, [key, dirty, base, title, text]);

  const save = (over?: Base): Promise<boolean> => (saving.current ??= (async () => {
    const d = now.current, from = over ?? d.base;
    if (!d.dirty && !over) return true;
    if ((d.moved && !over) || d.note.waiting) return false;
    const next: Base = { title: (d.title !== d.base.title && d.title.trim()) || from.title, content: d.text !== d.body ? withBody(from.content, d.text) : from.content }, p: NotePatch = {};
    if (next.title !== from.title) p.title = next.title;
    if (next.content !== from.content) p.content = next.content;
    setSaved("Saving…");
    const ok = !Object.keys(p).length || await update(d.note.id, p, from);
    if (ok) {
      setBase(next);
      if (d.title !== next.title) setTitle((t) => (t === d.title ? next.title : t));
      if (now.current.title === d.title && now.current.text === d.text) localStorage.removeItem(key);
      // Words with spaces at the ends are kept without them; the field follows only if nothing was typed since.
      setText((t) => (t === d.text ? splitBody(next.content).body : t));
    }
    setSaved(ok ? "Saved" : "Not saved");
    return ok;
  })().finally(() => { saving.current = null; }));
  const saveRef = useRef(save); saveRef.current = save;
  useEffect(() => { if (!dirty || moved) return; const t = setTimeout(() => void saveRef.current(), 1200); return () => clearTimeout(t); }, [title, text, dirty, moved]);
  useEffect(() => {
    let on = true;
    box.current?.focus();
    backend.store.related(note.id).then((r) => on && setLike(r.map((x) => x.id)), () => undefined);
    return () => { on = false; if (!left.current) void saveRef.current(); };
  }, [note.id]);
  /** Leaving never throws words away: what could not be saved stays on this computer and is there when the card is opened again. */
  const leave = async (go: () => void) => {
    if (saving.current) await saving.current;
    if (now.current.dirty && !(await saveRef.current())) say("Not saved yet. Your words are kept here: open the card again to save them");
    left.current = true;
    go();
    setTimeout(() => { left.current = false; }, 0); // at the end of the list there is nowhere to go
  };
  const close = () => leave(onClose), step = (by: 1 | -1) => void leave(() => onStep(by)), openOther = (id: string) => void leave(() => onOpen(id)), tagged = (t: string, ai: boolean) => void leave(() => onTag(t, ai));

  const setTag = (t: string, on: boolean) => retag(note.id, on ? [t] : [], on ? [] : [t]);
  const addMine = async (raw: string) => {
    const t = normaliseTag(raw);
    if (!t) return;
    // Typed by hand, a tag is yours, also when AI had given it before.
    if (await setTag(t, true)) await answer(note.id, [{ tag: t, accepted: true, source: "manual" }]);
  };
  const suggest = async () => {
    setChips([]); setProblem("");
    try { const s = (await backend.store.suggestTags(note.id)).filter((x) => !note.tags.includes(x.tag)); setChips(s.length ? s : null); if (!s.length) setProblem("No new ideas for this one"); }
    catch (e) { setChips(null); setProblem(e instanceof Error ? e.message : "No tag ideas right now"); }
  };
  const reply = async (s: TagChip, yes: boolean) => {
    setChips((l) => { const r = (l ?? []).filter((x) => x.tag !== s.tag); return r.length ? r : null; });
    // Whose tag it is goes in first, so an AI tag never passes for your own.
    if (await answer(note.id, [{ tag: s.tag, accepted: yes, source: s.source }]) && yes) await setTag(s.tag, true);
  };
  const look = async () => { setLooking(true); setProblem(""); const m = await lookAt(note.id, c.pictures[shot]).catch(() => null); setLooking(false); if (m) refresh(); else setProblem("The picture could not be read"); };

  const onNote = new Set(note.tags.map((t) => t.toLowerCase()));
  return (
    <div className="veil" onPointerDown={(e) => { if (e.target === e.currentTarget) void close(); }}>
      <div className="detail" role="dialog" aria-modal="true" aria-label={note.title} tabIndex={-1} ref={box}
        onKeyDown={(e) => {
          if (e.key === "Escape") { e.stopPropagation(); void close(); }
          if (/^(INPUT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)) return;
          if (e.key === "ArrowRight") step(1);
          if (e.key === "ArrowLeft") step(-1);
        }}>
        <section className={`stage ${kind}`}>
          {kind === "picture" ? <><Picture key={c.pictures[shot]} url={c.pictures[shot]} alt={meta?.description ?? note.title} />{c.pictures.length > 1 && <div className="strip">{c.pictures.map((u, i) => <button key={u} aria-label={`Picture ${i + 1}`} aria-pressed={i === shot} onClick={() => setShot(i)}><Picture url={u} alt="" /></button>)}</div>}</>
            : c.colours.length ? <div className="swatch big">{c.colours.map((h) => <button key={h} style={{ background: h }} onClick={() => { void navigator.clipboard?.writeText(h); setSaved(`${h} copied`); }}>{h}</button>)}</div>
            : kind === "video" && c.video ? <Player note={note} preview={previews[c.link!]} />
            : kind === "video" || kind === "link" ? <a className="linkface" href={c.link!} target="_blank" rel="noopener noreferrer">{(previews[c.link!]?.image ?? c.thumb) && <Picture url={previews[c.link!]?.image ?? c.thumb!} alt="" />}<b>{captionOf(c, previews[c.link!])}</b><p>{previews[c.link!]?.description}</p><small>{c.host} <ExternalLink /></small></a>
            
            : <>{c.pictures.length > 0 && <div className="strip">{c.pictures.map((u) => <button key={u} aria-label="Picture" aria-pressed="true"><Picture url={u} alt="" /></button>)}</div>}<textarea className="write" aria-label="Text" value={text} onChange={(e) => setText(e.target.value)} disabled={note.waiting} spellCheck={false} /></>}
        </section>
        <aside>
          <div className="bar">
            <button aria-label="Previous" onClick={() => step(-1)}><ChevronLeft /></button><button aria-label="Next" onClick={() => step(1)}><ChevronRight /></button>
            <span className="state" role="status">{saved}</span>
            <button aria-label="Close" onClick={() => void close()}><X /></button>
          </div>
          {conflict && <div className="clash" role="alert"><p>This note was changed on another device while you were writing.</p><button className="solid" onClick={() => void save({ title: note.title, content: note.content })}>Keep mine</button><button className="quiet" onClick={() => take({ title: note.title, content: note.content })}>Take the other</button></div>}
          <textarea className="title" aria-label="Title" rows={2} value={title} onChange={(e) => setTitle(e.target.value.replace(/\n/g, " "))} disabled={note.waiting} />
          <p className="date">{new Date(note.created_at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}{c.link && <> · <a href={c.link} target="_blank" rel="noopener noreferrer">{c.host}</a></>}</p>

          <h3>My tags</h3>
          <div className="tags">
            {[...(tags.type ? [tags.type] : []), ...tags.mine].map((t) => <span key={t} className="tag"><button onClick={() => tagged(t, false)}>{t}</button><button aria-label={`Remove ${t}`} onClick={() => void setTag(t, false)}><X /></button></span>)}
            <form onSubmit={(e) => { e.preventDefault(); const i = e.currentTarget.elements.namedItem("tag") as HTMLInputElement; void addMine(i.value); i.value = ""; }}><input name="tag" list="known-tags" placeholder="Add a tag" aria-label="Add a tag" disabled={note.waiting} /><datalist id="known-tags">{knownTags.map((t) => <option key={t} value={t} />)}</datalist></form>
          </div>
          <h3>AI tags <button className="quiet" onClick={suggest} disabled={note.waiting || chips?.length === 0}><Sparkles />{chips?.length === 0 ? "Thinking…" : "Suggest"}</button></h3>
          <div className="tags ai">
            {tags.ai.map((t) => <span key={t} className="tag" title={onNote.has(t) ? "Given by AI" : "What AI saw in the picture"}><button onClick={() => tagged(t, true)}>{t}</button><button aria-label={`Make ${t} mine`} title="Make it mine" onClick={() => void addMine(t)}>＋</button>{onNote.has(t) && <button aria-label={`Remove ${t}`} onClick={() => void setTag(t, false)}><X /></button>}</span>)}
            {chips?.map((s) => <span key={s.tag} className="tag idea" title={s.reason}><button onClick={() => void reply(s, true)}>＋ {s.tag}</button><button aria-label={`Not ${s.tag}`} onClick={() => void reply(s, false)}><X /></button></span>)}
          </div>
          {problem && <p className="problem" role="status">{problem}</p>}

          {kind === "picture" && (meta ? <><h3>What is in it</h3><p className="seen">{meta.description}</p>{meta.text_in_image && <details><summary>Text in the picture</summary><pre>{meta.text_in_image}</pre></details>}{meta.colors.length > 0 && <div className="swatch thin">{meta.colors.map((k) => <button key={k.hex} title={k.hex} aria-label={`Copy ${k.hex}`} style={{ background: k.hex, flexGrow: k.share }} onClick={() => { void navigator.clipboard?.writeText(k.hex); setSaved(`${k.hex} copied`); }} />)}</div>}</>
            : c.pictures[shot].startsWith("https://") && <button className="quiet" onClick={look} disabled={looking}><Sparkles />{looking ? "Looking…" : "Let AI look at it"}</button>)}
          {kind === "video" && c.video && <Watched note={note} videos={videos} />}
          {kind !== "note" && kind !== "quote" && <><h3>Note</h3><textarea className="write small" aria-label="Text" placeholder="Add a few words" value={text} onChange={(e) => setText(e.target.value)} disabled={note.waiting} spellCheck={false} /></>}

          {like.some((id) => notes.has(id)) && <><h3>More like this</h3><div className="like">{like.map((id) => notes.get(id)).filter((n): n is Note => !!n).slice(0, 6).map((n) => <Card key={n.id} note={n} preview={previews[cardOf(n).link ?? ""]} meta={ix.metaByUrl.get(cardOf(n).pictures[0])} selected={false} selecting={false} onOpen={openOther} onSelect={openOther} />)}</div></>}
          <div className="bar end">
            <button aria-pressed={note.is_pinned} title="Keep on top" onClick={() => void update(note.id, { is_pinned: !note.is_pinned })} disabled={note.waiting}><Pin /></button>
            <button aria-pressed={note.is_starred} title="Star" onClick={() => void update(note.id, { is_starred: !note.is_starred })} disabled={note.waiting}><Star /></button>
            <button title="Delete" onClick={() => remove([note.id])}><Trash2 /></button>
          </div>
        </aside>
      </div>
    </div>
  );
}

/** The film itself: the kept file, YouTube's own player once asked for, or the way to where it is. */
function Player({ note, preview }: { note: Note; preview?: LinkPreview | null }) {
  const c = cardOf(note), yt = youtubeId(c.link!), cover = c.thumb ?? preview?.image ?? null;
  const [on, setOn] = useState(false), [file, setFile] = useState<string | null>(null), src = usePicture(cover);
  useEffect(() => {
    if (yt || !c.video?.read) return;
    let live = true;
    backend.store.videoUrl(note.id).then((u) => live && setFile(u), () => undefined);
    return () => { live = false; };
  }, [note.id, yt, c.video?.read]);
  // YouTube refuses to play for a page that does not say which site it is.
  if (yt && on) return <iframe className="film" title={note.title} src={`https://www.youtube-nocookie.com/embed/${yt}?autoplay=1`} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />;
  if (file) return <video className="film" src={file} poster={src || undefined} controls playsInline preload="metadata" onError={() => setFile(null)} />;
  if (yt) return <button className="cover" aria-label="Play" onClick={() => setOn(true)}><Picture url={cover!} alt="" /><span className="play"><Play fill="currentColor" /></span></button>;
  return <a className="linkface" href={c.link!} target="_blank" rel="noopener noreferrer">{cover && <Picture url={cover} alt="" />}<b>{captionOf(c, preview)}</b>{!c.video?.read && <p>{preview?.description}</p>}<small>{c.host} <ExternalLink /></small></a>;
}

/** What AI saw and heard, or the button that has it look. */
function Watched({ note, videos }: { note: Note; videos: Videos }) {
  const v = cardOf(note).video!, state = videos.states.get(note.id);
  if (!v.shown && videos.busy.has(note.id)) return <p className="problem" role="status">AI is watching. This takes a minute or two; you can close the card.</p>;
  return (
    <>
      {v.points.length > 0 && <><h3>What it says</h3><ul className="points">{v.points.map((p, i) => <li key={i}>{p}</li>)}</ul></>}
      {v.shown && <><h3>What is in it</h3><p className="seen">{v.shown}</p></>}
      {v.transcript && <details><summary>Every word</summary><pre>{v.transcript}</pre></details>}
      {v.caption && <details><summary>Its caption</summary><pre>{v.caption}</pre></details>}
      {!v.shown && state?.state === "failed" && <p className="problem" role="status">{state.error}</p>}
      {!v.read && !note.waiting && <button className="quiet" onClick={() => videos.watch([note.id])}><Sparkles />{state?.state === "failed" ? "Try again" : "Let AI watch it"}</button>}
    </>
  );
}
