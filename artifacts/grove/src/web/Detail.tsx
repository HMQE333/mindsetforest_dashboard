import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, Pin, Sparkles, Star, Trash2, X } from "lucide-react";
import { mergeTags, normaliseTag, removeTags } from "@app/archive-tags";
import { captionOf, cardOf } from "../core/card";
import type { Index } from "../core/find";
import type { LinkPreview, Note, NotePatch, TagChip } from "../core/types";
import { backend, lookAt } from "./client";
import { joinBody, splitBody } from "./body";
import Card, { Picture } from "./Card";

interface Props {
  note: Note; ix: Index; previews: Record<string, LinkPreview | null>; notes: Map<string, Note>; knownTags: string[];
  onClose: () => void; onOpen: (id: string) => void; onStep: (by: 1 | -1) => void; onTag: (tag: string, ai: boolean) => void;
  update: (id: string, p: NotePatch) => Promise<boolean>; answer: (id: string, a: { tag: string; accepted: boolean; source: string }[]) => Promise<void>; remove: (ids: string[]) => void; refresh: () => void;
}

export default function Detail({ note, ix, previews, notes, knownTags, onClose, onOpen, onStep, onTag, update, answer, remove, refresh }: Props) {
  const c = cardOf(note), tags = ix.tags.get(note.id)!, meta = c.pictures.map((u) => ix.metaByUrl.get(u)).find(Boolean);
  const { fixed, body } = splitBody(note.content, c.kind);
  const [title, setTitle] = useState(note.title), [text, setText] = useState(body), [saved, setSaved] = useState("");
  const [chips, setChips] = useState<TagChip[] | null>(null), [like, setLike] = useState<string[]>([]), [shot, setShot] = useState(0), [looking, setLooking] = useState(false), [problem, setProblem] = useState("");
  const box = useRef<HTMLDivElement>(null), draft = useRef({ title, text, body, fixed, note, update });
  draft.current = { title, text, body, fixed, note, update };

  const save = async () => {
    const d = draft.current, p: NotePatch = {};
    if (d.title.trim() && d.title !== d.note.title) p.title = d.title.trim();
    if (d.text !== d.body && (d.text.trim() || d.fixed.length)) p.content = joinBody(d.fixed, d.text);
    if (!Object.keys(p).length) return true;
    setSaved("Saving…");
    const ok = await d.update(d.note.id, p);
    setSaved(ok ? "Saved" : "Not saved");
    return ok;
  };
  const saveRef = useRef(save); saveRef.current = save;
  useEffect(() => { const t = setTimeout(() => void saveRef.current(), 1200); return () => clearTimeout(t); }, [title, text]);
  useEffect(() => {
    let on = true;
    box.current?.focus();
    backend.store.related(note.id).then((r) => on && setLike(r.map((x) => x.id)), () => undefined);
    return () => { on = false; const d = draft.current; if (d.note.id === note.id) void saveRef.current(); };
  }, [note.id]);
  const close = async () => { if (await save()) onClose(); };

  const setTag = (t: string, on: boolean) => update(note.id, { tags: on ? mergeTags(note.tags, [t]) : removeTags(note.tags, [t]) });
  const addMine = async (raw: string) => {
    const t = normaliseTag(raw);
    if (!t) return;
    // Typed by hand, a tag is yours, also when AI had given it before.
    if (note.tags.includes(t) || await setTag(t, true)) await answer(note.id, [{ tag: t, accepted: true, source: "manual" }]);
  };
  const suggest = async () => {
    setChips([]); setProblem("");
    try { const s = (await backend.store.suggestTags(note.id)).filter((x) => !note.tags.includes(x.tag)); setChips(s.length ? s : null); if (!s.length) setProblem("No new ideas for this one"); }
    catch (e) { setChips(null); setProblem(e instanceof Error ? e.message : "No tag ideas right now"); }
  };
  const take = async (s: TagChip, yes: boolean) => {
    setChips((l) => { const r = (l ?? []).filter((x) => x.tag !== s.tag); return r.length ? r : null; });
    await answer(note.id, [{ tag: s.tag, accepted: yes, source: s.source }]);
    if (yes) await setTag(s.tag, true);
  };
  const look = async () => { setLooking(true); setProblem(""); const m = await lookAt(note.id, c.pictures[shot]).catch(() => null); setLooking(false); if (m) refresh(); else setProblem("The picture could not be read"); };

  const onNote = new Set(note.tags.map((t) => t.toLowerCase()));
  return (
    <div className="veil" onPointerDown={(e) => { if (e.target === e.currentTarget) void close(); }}>
      <div className="detail" role="dialog" aria-modal="true" aria-label={note.title} tabIndex={-1} ref={box}
        onKeyDown={(e) => {
          if (e.key === "Escape") { e.stopPropagation(); void close(); }
          if (/^(INPUT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)) return;
          if (e.key === "ArrowRight") onStep(1);
          if (e.key === "ArrowLeft") onStep(-1);
        }}>
        <section className={`stage ${c.kind}`}>
          {c.kind === "picture" ? <><Picture key={c.pictures[shot]} url={c.pictures[shot]} alt={meta?.description ?? note.title} />{c.pictures.length > 1 && <div className="strip">{c.pictures.map((u, i) => <button key={u} aria-label={`Picture ${i + 1}`} aria-pressed={i === shot} onClick={() => setShot(i)}><Picture url={u} alt="" /></button>)}</div>}</>
            : c.colours.length ? <div className="swatch big">{c.colours.map((h) => <button key={h} style={{ background: h }} onClick={() => { void navigator.clipboard?.writeText(h); setSaved(`${h} copied`); }}>{h}</button>)}</div>
            : c.kind === "video" || c.kind === "link" ? <a className="linkface" href={c.link!} target="_blank" rel="noopener noreferrer">{(previews[c.link!]?.image ?? c.thumb) && <Picture url={previews[c.link!]?.image ?? c.thumb!} alt="" />}<b>{captionOf(c, previews[c.link!])}</b><p>{previews[c.link!]?.description}</p><small>{c.host} <ExternalLink /></small></a>
            : <textarea className="write" aria-label="Text" value={text} onChange={(e) => setText(e.target.value)} disabled={note.waiting} spellCheck={false} />}
        </section>
        <aside>
          <div className="bar">
            <button aria-label="Previous" onClick={() => onStep(-1)}><ChevronLeft /></button><button aria-label="Next" onClick={() => onStep(1)}><ChevronRight /></button>
            <span className="state" role="status">{saved}</span>
            <button aria-label="Close" onClick={() => void close()}><X /></button>
          </div>
          <textarea className="title" aria-label="Title" rows={2} value={title} onChange={(e) => setTitle(e.target.value.replace(/\n/g, " "))} disabled={note.waiting} />
          <p className="date">{new Date(note.created_at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}{c.link && <> · <a href={c.link} target="_blank" rel="noopener noreferrer">{c.host}</a></>}</p>

          <h3>My tags</h3>
          <div className="tags">
            {[...(tags.type ? [tags.type] : []), ...tags.mine].map((t) => <span key={t} className="tag"><button onClick={() => onTag(t, false)}>{t}</button><button aria-label={`Remove ${t}`} onClick={() => void setTag(t, false)}><X /></button></span>)}
            <form onSubmit={(e) => { e.preventDefault(); const i = e.currentTarget.elements.namedItem("tag") as HTMLInputElement; void addMine(i.value); i.value = ""; }}><input name="tag" list="known-tags" placeholder="Add a tag" aria-label="Add a tag" disabled={note.waiting} /><datalist id="known-tags">{knownTags.map((t) => <option key={t} value={t} />)}</datalist></form>
          </div>
          <h3>AI tags <button className="quiet" onClick={suggest} disabled={note.waiting || chips?.length === 0}><Sparkles />{chips?.length === 0 ? "Thinking…" : "Suggest"}</button></h3>
          <div className="tags ai">
            {tags.ai.map((t) => <span key={t} className="tag" title={onNote.has(t) ? "Given by AI" : "What AI saw in the picture"}><button onClick={() => onTag(t, true)}>{t}</button><button aria-label={`Make ${t} mine`} title="Make it mine" onClick={() => void addMine(t)}>＋</button>{onNote.has(t) && <button aria-label={`Remove ${t}`} onClick={() => void setTag(t, false)}><X /></button>}</span>)}
            {chips?.map((s) => <span key={s.tag} className="tag idea" title={s.reason}><button onClick={() => void take(s, true)}>＋ {s.tag}</button><button aria-label={`Not ${s.tag}`} onClick={() => void take(s, false)}><X /></button></span>)}
          </div>
          {problem && <p className="problem" role="status">{problem}</p>}

          {c.kind === "picture" && (meta ? <><h3>What is in it</h3><p className="seen">{meta.description}</p>{meta.text_in_image && <details><summary>Text in the picture</summary><pre>{meta.text_in_image}</pre></details>}{meta.colors.length > 0 && <div className="swatch thin">{meta.colors.map((k) => <button key={k.hex} title={k.hex} aria-label={`Copy ${k.hex}`} style={{ background: k.hex, flexGrow: k.share }} onClick={() => { void navigator.clipboard?.writeText(k.hex); setSaved(`${k.hex} copied`); }} />)}</div>}</>
            : c.pictures[shot].startsWith("https://") && <button className="quiet" onClick={look} disabled={looking}><Sparkles />{looking ? "Looking…" : "Let AI look at it"}</button>)}
          {c.kind !== "note" && c.kind !== "quote" && <><h3>Note</h3><textarea className="write small" aria-label="Text" placeholder="Add a few words" value={text} onChange={(e) => setText(e.target.value)} disabled={note.waiting} spellCheck={false} /></>}

          {like.some((id) => notes.has(id)) && <><h3>More like this</h3><div className="like">{like.map((id) => notes.get(id)).filter((n): n is Note => !!n).slice(0, 6).map((n) => <Card key={n.id} note={n} preview={previews[cardOf(n).link ?? ""]} meta={ix.metaByUrl.get(cardOf(n).pictures[0])} selected={false} selecting={false} onOpen={onOpen} onSelect={onOpen} />)}</div></>}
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
