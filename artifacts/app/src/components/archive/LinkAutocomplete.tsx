import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import type { ArchiveBlock } from "@/lib/archive-data";
import { applyLinkCompletion, linkCandidates, linkFor, linkLabel, normTitle, plainLinks, wikiQueryAt } from "@/lib/archive-links";
import { useArchiveLinks } from "@/hooks/useArchiveLinks";

/** Notes offered at once. */
const MAX_OFFERED = 6;

const MONTHS_SHORT = ["sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"];
function shortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const same = d.getFullYear() === new Date().getFullYear();
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}${same ? "" : ` ${d.getFullYear()}`}`;
}

const snippet = (content: string) => {
  const t = plainLinks(content.slice(0, 200)).replace(/\s+/g, " ").trim();
  return t.length > 48 ? `${t.slice(0, 47)}…` : t;
};

export interface LinkAutocompleteOptions {
  textareaRef: RefObject<HTMLTextAreaElement>;
  /** Puts the new text in the box (the box's own setter, so a draft is saved as usual). */
  setText: (text: string) => void;
  /** The note being edited: it is not offered as a link to itself. */
  excludeId?: string | null;
  /** Where the list opens: over the box (the composer at the bottom) or under it (the editor). */
  side?: "top" | "bottom";
}

/**
 * `[[` in a note's text offers the Archive's notes by title (newest first;
 * with nothing typed yet, the newest notes). ↑ ↓ choose, Enter or Tab writes
 * the link (`[[Tytuł]]`, or `[[#id8|Tytuł]]` when the title is not unique),
 * Esc closes the list. Outside the Archive (no index) it does nothing.
 *
 * The box calls `onKeyDown` first in its own key handler (a true return means
 * the key was used) and `onCaret` on change and on select; `popup` goes in a
 * `relative` box around the textarea.
 */
export function useLinkAutocomplete({ textareaRef, setText, excludeId = null, side = "top" }: LinkAutocompleteOptions) {
  const index = useArchiveLinks();
  const [at, setAt] = useState<{ start: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  /** Esc closes the list for this `[[` (its start); typing a new `[[` opens it again. */
  const [dismissed, setDismissed] = useState<number | null>(null);

  const onCaret = useCallback(() => {
    const el = textareaRef.current;
    if (!el || !index) return;
    const caret = el.selectionStart;
    const next = caret === el.selectionEnd ? wikiQueryAt(el.value, caret) : null;
    setAt((prev) => (prev?.start === next?.start && prev?.query === next?.query ? prev : next));
  }, [textareaRef, index]);

  const candidates = useMemo<ArchiveBlock[]>(
    () => (index && at ? linkCandidates(index, at.query, MAX_OFFERED, excludeId) : []),
    [index, at, excludeId],
  );
  useEffect(() => setActive(0), [at?.query, at?.start]);
  useEffect(() => {
    if (dismissed !== null && at?.start !== dismissed) setDismissed(null);
  }, [at?.start, dismissed]);

  const open = !!index && !!at && at.start !== dismissed && candidates.length > 0;

  const pick = useCallback((b: ArchiveBlock) => {
    const el = textareaRef.current;
    if (!el || !index || !at) return;
    const done = applyLinkCompletion(el.value, at.start, el.selectionStart, linkFor(index, b));
    setText(done.text);
    setAt(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(done.caret, done.caret);
    });
  }, [textareaRef, index, at, setText]);

  const live = useRef({ open, candidates, active, pick, at });
  live.current = { open, candidates, active, pick, at };

  /** The list's keys; true when the key was used (the box does nothing else with it). */
  const onKeyDown = useCallback((e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    const s = live.current;
    if (!s.open) return false;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = s.candidates.length;
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
      return true;
    }
    if ((e.key === "Enter" || e.key === "Tab") && plain && !e.shiftKey) {
      e.preventDefault();
      const b = s.candidates[s.active];
      if (b) s.pick(b);
      return true;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      if (s.at) setDismissed(s.at.start);
      return true;
    }
    return false;
  }, []);

  const popup = open ? (
    <div
      role="listbox"
      aria-label="Linkuj do notatki"
      lang="pl"
      className={`absolute left-0 right-0 z-30 max-w-md overflow-hidden rounded-xl border border-white/10 bg-background/95 p-1 shadow-xl backdrop-blur ${side === "top" ? "bottom-full mb-1" : "top-full mt-1"}`}
    >
      <p className="px-2 pb-1 pt-0.5 text-[10px] text-muted-foreground/70">
        {at?.query ? "Linkuj do notatki" : "Ostatnie notatki"} · ↑↓ · Enter · Esc
      </p>
      {candidates.map((b, i) => (
        <button
          key={b.id}
          type="button"
          role="option"
          aria-selected={i === active}
          // Keeps the focus (and the caret) in the box.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => pick(b)}
          onMouseEnter={() => setActive(i)}
          className={`flex w-full items-baseline gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] ${i === active ? "bg-primary/15 text-foreground" : "text-foreground/85"}`}
        >
          <span className="min-w-0 flex-1 truncate">
            {linkLabel(b)}
            {/* Two notes with one title: a few words of the text tell them apart. */}
            {(index?.titleCount.get(normTitle(b.title || "")) ?? 0) > 1 && (
              <span className="ml-1.5 text-[11px] text-muted-foreground/70">{snippet(b.content)}</span>
            )}
          </span>
          <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground/70">{shortDate(b.created_at)}</span>
        </button>
      ))}
    </div>
  ) : null;

  return { onKeyDown, onCaret, popup, open };
}
