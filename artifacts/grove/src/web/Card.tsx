import { memo, useRef, useState, type PointerEvent } from "react";
import { Check, FileText, Pin, Play, Star } from "lucide-react";
import { captionOf, cardOf, maybeVideo, type Card as CardInfo } from "../core/card";
import { isSecret } from "../core/cloud";
import type { LinkPreview, Note, PictureMeta } from "../core/types";
import { usePicture } from "./client";

export function Picture({ url, alt, onMissing }: { url: string; alt: string; onMissing?: () => void }) {
  const src = usePicture(url);
  const [state, set] = useState<"" | "in" | "gone">("");
  if (state === "gone") return <div className="gone">Picture unavailable</div>;
  return <img className={`pic ${state}`} src={src || undefined} alt={alt} loading="lazy" decoding="async" draggable={false} onLoad={() => set("in")} onError={() => { if (src) { set("gone"); onMissing?.(); } }} />;
}

/** The words on a card's face. A password is not left lying on the board for whoever looks at the screen. */
export function faceText(n: Note, c: CardInfo): string {
  if (isSecret(n)) return "••••••••\nLooks like a password. Open it to see it.";
  return c.kind === "file" ? c.fileName || c.caption : c.text || c.caption || c.host;
}

/** A finger held on a card selects it: a phone has no pointer to show the tick to. */
function useHold(act: () => void) {
  const at = useRef<{ timer: number; x: number; y: number } | null>(null), held = useRef(false);
  const stop = () => { clearTimeout(at.current?.timer); at.current = null; };
  return {
    onPointerDown: (e: PointerEvent) => {
      stop(); held.current = false;
      if (e.pointerType !== "touch" || !e.isPrimary) return;
      at.current = { x: e.clientX, y: e.clientY, timer: window.setTimeout(() => { at.current = null; held.current = true; navigator.vibrate?.(12); act(); }, 450) };
    },
    onPointerMove: (e: PointerEvent) => { if (at.current && Math.hypot(e.clientX - at.current.x, e.clientY - at.current.y) > 10) stop(); },
    onPointerUp: stop, onPointerCancel: stop, onPointerLeave: stop,
    onContextMenu: (e: { preventDefault: () => void }) => { if (at.current || held.current) e.preventDefault(); },
    // The click after a hold is only the finger leaving, wherever on the card it lands (the tick has just appeared under it).
    onClickCapture: (e: { preventDefault: () => void; stopPropagation: () => void }) => { if (held.current) { held.current = false; e.preventDefault(); e.stopPropagation(); } },
  };
}

interface Props { note: Note; preview?: LinkPreview | null; meta?: PictureMeta; selected: boolean; selecting: boolean; onOpen: (id: string) => void; onSelect: (id: string) => void }

export default memo(function Card({ note, preview, meta, selected, selecting, onOpen, onSelect }: Props) {
  const c = cardOf(note), caption = captionOf(c, preview, meta);
  const hold = useHold(() => onSelect(note.id));
  const [noThumb, setNoThumb] = useState(false);
  const thumb = noThumb ? null : c.thumb ?? preview?.image ?? null;
  let face;
  if (c.kind === "picture") face = <div className="face bare"><Picture url={c.pictures[0]} alt={meta?.description ?? caption} />{c.pictures.length > 1 && <span className="count">{c.pictures.length}</span>}</div>;
  else if (c.kind === "colour") face = <div className="face bare swatch" style={{ background: c.colours[0] }} />;
  else if (c.kind === "palette") face = <div className="face bare swatch">{c.colours.map((h) => <i key={h} style={{ background: h }} />)}</div>;
  else if (c.kind === "quote") face = <div className="face quote">“{c.text}”</div>;
  else if (c.kind === "file") face = <div className="face file"><FileText strokeWidth={1.2} /><b>{c.fileName || caption}</b></div>;
  else if ((c.kind === "link" || c.kind === "video") && thumb) face = <div className="face bare link"><Picture url={thumb} alt="" onMissing={() => setNoThumb(true)} />{c.video && !maybeVideo(c.video) && <span className="play"><Play fill="currentColor" /></span>}{c.video?.duration && <span className="count">{c.video.duration}</span>}</div>;
  else if (c.kind === "link" || c.kind === "video") face = <div className="face site"><b>{preview?.title ?? c.host}</b>{preview?.description && <p>{preview.description}</p>}<small>{c.host}</small></div>;
  else face = <div className="face words"><div>{faceText(note, c).slice(0, 600)}</div></div>;
  return (
    <article className={`card ${c.kind}${selected ? " on" : ""}${selecting ? " selecting" : ""}`} data-id={note.id} {...hold}>
      <button className="open" aria-label={`Open ${caption || note.title}`} onClick={(e) => (e.ctrlKey || e.metaKey || e.shiftKey || selecting ? onSelect(note.id) : onOpen(note.id))}>{face}</button>
      <button className="tick" aria-label={selected ? "Unselect" : "Select"} aria-pressed={selected} onClick={() => onSelect(note.id)}><Check /></button>
      <footer>{note.is_pinned && <Pin className="mark" aria-label="Pinned" />}{note.is_starred && <Star className="mark" aria-label="Starred" />}{note.waiting && <span className="wait" title={note.problem}>{note.problem ? "could not be sent" : "waiting to be sent"}{caption && " · "}</span>}{caption}</footer>
    </article>
  );
});
