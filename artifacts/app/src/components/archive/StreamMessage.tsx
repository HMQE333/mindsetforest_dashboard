import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CheckSquare, Maximize2, Paperclip, Pencil, Square, Star, Trash2 } from "lucide-react";
import type { ArchiveBlock } from "@/lib/archive-data";
import { safeUrl } from "@/lib/safe-url";
import { ratioFor, rememberRatio } from "@/lib/image-ratio";
import { LINK_REGEX } from "@/lib/archive-data";
import MosaicFace, { mosaicKind } from "./MosaicFace";
import PrivateShot from "./PrivateShot";
import { NoteTagChips } from "./TagChips";
import { noteTags } from "./archive-index";
import { messageParts, splitSource, type MessagePart } from "./stream-model";
import { splitMarks } from "./stream-find";

/** Characters of a text part drawn while it is folded; "Pokaż całość" draws up to EXPANDED_CHARS. */
const FOLDED_CHARS = 4_000;
const EXPANDED_CHARS = 40_000;
/** The largest a picture is drawn in the stream. */
const IMG_MAX_H = 320;
const IMG_MAX_W = 420;
/** Held this long, a touch opens the message's actions. */
const LONG_PRESS_MS = 500;

export interface StreamMessageProps {
  block: ArchiveBlock;
  /** First of its burst: shows the time; the rest show it on hover. */
  head: boolean;
  time: string;
  selected: boolean;
  /** Its actions are pinned open (a long press on a phone). */
  actionsOpen: boolean;
  onActions: (id: string | null) => void;
  onOpen: (b: ArchiveBlock) => void;
  onEdit: (b: ArchiveBlock) => void;
  onStar: (b: ArchiveBlock) => void;
  onDelete: (b: ArchiveBlock) => void;
  onSelect: (id: string) => void;
  /** Shown right under the message (the tag suggestions for what was just sent). */
  after?: ReactNode;
  /** Found by the find field ("hit"; "current": the one stepped to), or named by a link ("ring", once). */
  mark?: "hit" | "current" | "ring";
  /** The find field's query: its matches are marked in the text. Given only to a hit. */
  find?: string;
}

/** Plain text with the find field's matches marked. */
function marked(text: string, find: string | undefined, key: string): ReactNode[] {
  if (!find) return [text];
  return splitMarks(text, find).map((p, i) =>
    p.hit ? <mark key={`${key}-${i}`} className="rounded-[3px] bg-amber-300/35 px-px text-foreground">{p.text}</mark> : p.text,
  );
}

/** A URL inside text becomes a link; everything else stays text. */
function linkify(text: string, find?: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(new RegExp(LINK_REGEX.source, "g"))) {
    const i = m.index ?? 0;
    if (i > last) out.push(...marked(text.slice(last, i), find, `t${last}`));
    const href = safeUrl(m[0]);
    out.push(href ? (
      <a key={i} href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-2 hover:underline [overflow-wrap:anywhere]" onClick={(e) => e.stopPropagation()}>
        {m[0]}
      </a>
    ) : m[0]);
    last = i + m[0].length;
  }
  if (last < text.length) out.push(...marked(text.slice(last), find, `t${last}`));
  return out;
}

/** A text part, folded to about eight lines with "Pokaż całość" when it is longer. */
function StreamText({ text, onOpen, find }: { text: string; onOpen: () => void; find?: string }) {
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);
  const shown = open ? text.slice(0, EXPANDED_CHARS) : text.slice(0, FOLDED_CHARS);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && !open) setOverflows(el.scrollHeight > el.clientHeight + 1 || text.length > FOLDED_CHARS);
  }, [text, open]);
  const body = useMemo(() => linkify(shown, find), [shown, find]);
  return (
    <div>
      <p ref={ref} className={`whitespace-pre-wrap text-[14px] leading-[1.55] text-foreground/90 [overflow-wrap:anywhere] ${open ? "" : "line-clamp-[8]"}`}>
        {body}
      </p>
      {!open && overflows && (
        <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(true); }} className="mt-0.5 text-[12px] font-medium text-primary hover:underline">
          Pokaż całość
        </button>
      )}
      {open && text.length > EXPANDED_CHARS && (
        <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(); }} className="mt-0.5 text-[12px] font-medium text-primary hover:underline">
          Otwórz całą notatkę
        </button>
      )}
    </div>
  );
}

/** A picture in its reserved box (its remembered shape), so the stream does not jump as it loads. */
function StreamImage({ url }: { url: string }) {
  const href = safeUrl(url);
  const ratio = ratioFor(url);
  if (!href) return null;
  const h = Math.min(IMG_MAX_H, Math.round(IMG_MAX_W / ratio));
  const w = Math.round(h * ratio);
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="block w-fit max-w-full" title="Otwórz obraz">
      <img
        src={href}
        alt=""
        loading="lazy"
        decoding="async"
        width={w}
        height={h}
        style={{ width: w, maxWidth: "100%", height: "auto", aspectRatio: String(ratio) }}
        className="rounded-lg border border-white/10 bg-muted/30 object-cover"
        onLoad={(e) => rememberRatio(url, e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
      />
    </a>
  );
}

function FileChip({ name, url }: { name: string; url: string }) {
  const href = safeUrl(url);
  return (
    <a href={href ?? undefined} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[13px] text-foreground/90 hover:bg-white/[0.08]">
      <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <span className="truncate">{name}</span>
    </a>
  );
}

function Part({ part, onOpen, find }: { part: MessagePart; onOpen: () => void; find?: string }) {
  switch (part.t) {
    case "text": return <StreamText text={part.text} onOpen={onOpen} find={find} />;
    case "image": return <StreamImage url={part.url} />;
    case "shot": return <div className="max-w-[420px] [&_figure]:my-1 text-[12px] text-muted-foreground"><PrivateShot name={part.name} /></div>;
    case "file": return <FileChip name={part.name} url={part.url} />;
  }
}

const MARK_CLASS: Record<"hit" | "current" | "ring" | "none", string> = {
  none: "",
  hit: "bg-amber-300/[0.05] shadow-[inset_2px_0_0_rgba(252,211,77,0.45)]",
  current: "bg-amber-300/[0.10] shadow-[inset_2px_0_0_rgba(252,211,77,0.9)]",
  ring: "bg-primary/10 ring-2 ring-primary/70",
};

const actionBtn = "inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground";

/**
 * One note in the Strumień, as a chat message: the time in the gutter (only
 * on the first of a burst; the rest on hover), the note's text, pictures and
 * files, its origin ("Source: …" from the desktop tracker) and tags. Actions
 * on hover, or held open by a long press (context menu) on a phone.
 */
function StreamMessage({ block, head, time, selected, actionsOpen, onActions, onOpen, onEdit, onStar, onDelete, onSelect, after, mark, find }: StreamMessageProps) {
  const { body, source } = useMemo(() => splitSource(block.content), [block.content]);
  // A note that is mostly a link (or a YouTube video) shows its page, as the Library's mosaic does.
  const face = useMemo(() => mosaicKind(block, false), [block]);
  const parts = useMemo(() => messageParts(body), [body]);
  const tags = noteTags(block);
  const asFace = face.kind === "link" || face.kind === "video";
  const open = () => onOpen(block);
  // A long press by timer too: iOS Safari fires no contextmenu on a long press.
  const press = useRef<{ timer: number; fired: boolean; x: number; y: number } | null>(null);
  const cancelPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
  };
  useEffect(() => cancelPress, []);

  return (
    <div
      data-stream-id={block.id}
      onDoubleClick={open}
      onTouchStart={(e) => {
        cancelPress();
        if (e.touches.length !== 1) { press.current = null; return; }
        const p = { timer: 0, fired: false, x: e.touches[0].clientX, y: e.touches[0].clientY };
        p.timer = window.setTimeout(() => { p.fired = true; onActions(block.id); }, LONG_PRESS_MS);
        press.current = p;
      }}
      onTouchMove={(e) => {
        // A scroll is not a press; a finger's small wobble is.
        const p = press.current;
        const t = e.touches[0];
        if (p && t && Math.hypot(t.clientX - p.x, t.clientY - p.y) > 10) cancelPress();
      }}
      onTouchCancel={cancelPress}
      onTouchEnd={(e) => {
        cancelPress();
        // The press opened the actions: the finger lifting is not also a tap on what is under it.
        if (press.current?.fired && e.cancelable) e.preventDefault();
        press.current = null;
      }}
      onContextMenu={(e) => {
        // A long press on a touch screen: the actions stay open (a mouse keeps its own menu).
        // A tap elsewhere closes them (ArchiveStream).
        if (!window.matchMedia?.("(hover: none)").matches) return;
        e.preventDefault();
        onActions(block.id);
      }}
      data-stream-mark={mark}
      className={`group relative flex gap-3 rounded-md px-2 ${head ? "mt-3 pt-1" : "mt-0"} pb-1 transition-[background-color,box-shadow] duration-500 hover:bg-white/[0.03] ${selected ? "bg-primary/10 hover:bg-primary/15" : ""} ${actionsOpen ? "bg-white/[0.04]" : ""} ${MARK_CLASS[mark ?? "none"]}`}
    >
      <div className="w-11 shrink-0 pt-[3px] text-right text-[11px] tabular-nums text-muted-foreground/70 select-none">
        <time dateTime={block.created_at} className={head ? "" : "opacity-0 group-hover:opacity-100"}>{time}</time>
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        {asFace ? (
          <div className="max-w-[360px]">
            <MosaicFace block={block} sensitive={false} onImage={() => open()} />
          </div>
        ) : parts.length ? (
          parts.map((p, i) => <Part key={i} part={p} onOpen={open} find={find} />)
        ) : (
          <p className="text-[13px] italic text-muted-foreground">(pusta notatka)</p>
        )}
        {(source || tags.shown.length > 0) && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {source && <span className="truncate text-[11px] text-muted-foreground/70">z: {source}</span>}
            {tags.shown.length > 0 && <NoteTagChips tags={tags.shown} max={6} />}
          </div>
        )}
        {after}
      </div>

      <div
        role="toolbar"
        aria-label="Akcje notatki"
        className={`absolute -top-3 right-2 z-10 items-center gap-0.5 rounded-lg border border-white/10 bg-background/95 p-0.5 shadow-lg ${actionsOpen ? "flex" : "hidden group-hover:flex group-focus-within:flex"}`}
      >
        <button type="button" className={actionBtn} title="Otwórz" aria-label="Otwórz" onClick={open}><Maximize2 className="h-3.5 w-3.5" /></button>
        <button type="button" className={actionBtn} title="Edytuj" aria-label="Edytuj" onClick={() => onEdit(block)}><Pencil className="h-3.5 w-3.5" /></button>
        <button type="button" className={actionBtn} title={block.is_starred ? "Usuń gwiazdkę" : "Oznacz gwiazdką"} aria-label={block.is_starred ? "Usuń gwiazdkę" : "Oznacz gwiazdką"} aria-pressed={!!block.is_starred} onClick={() => onStar(block)}>
          <Star className={`h-3.5 w-3.5 ${block.is_starred ? "fill-amber-300 text-amber-300" : ""}`} />
        </button>
        <button type="button" className={actionBtn} title="Zaznacz" aria-label="Zaznacz" aria-pressed={selected} onClick={() => onSelect(block.id)}>
          {selected ? <CheckSquare className="h-3.5 w-3.5 text-primary" /> : <Square className="h-3.5 w-3.5" />}
        </button>
        <button type="button" className={`${actionBtn} hover:text-destructive`} title="Usuń" aria-label="Usuń" onClick={() => onDelete(block)}><Trash2 className="h-3.5 w-3.5" /></button>
      </div>
      {block.is_starred && <Star className="absolute right-2 top-1.5 h-3 w-3 fill-amber-300/70 text-amber-300/70 group-hover:hidden" aria-label="Z gwiazdką" />}
    </div>
  );
}

export default memo(StreamMessage);
