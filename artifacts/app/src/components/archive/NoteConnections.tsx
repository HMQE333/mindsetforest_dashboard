import { useEffect, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Link2, Sparkles } from "lucide-react";
import type { ArchiveBlock } from "@/lib/archive-data";
import { linkFor, linkLabel } from "@/lib/archive-links";
import { percent, relatedNotes, withRelatedLink } from "@/lib/related-notes";
import { useArchiveLinks } from "@/hooks/useArchiveLinks";
import { useRelatedNotes } from "@/hooks/useRelatedNotes";

/** Notes listed per side before "i jeszcze n". */
const MAX_LISTED = 12;

type UpdateBlock = (id: string, updates: Partial<ArchiveBlock>) => Promise<unknown>;

/** True once the element has been on screen (and from the start where there is no IntersectionObserver). */
function useSeen<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (seen || !ref.current) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setSeen(true);
        io.disconnect();
      }
    }, { rootMargin: "200px" });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [seen]);
  return { ref, seen };
}

/**
 * Under a note in the peek, the reader and the editor: the notes it links to
 * ("Linkuje do"), the notes that link to it ("Linkuje tu"), each one press
 * away, and the notes nearest it by meaning ("Podobne", up to 5, each with
 * "Połącz", which writes the link into the note). Links are read from the
 * notes' text (lib/archive-links.ts); the neighbours come from
 * related_archive_blocks, asked only once the section is on screen. A note
 * with nothing either way, or no neighbours yet, shows nothing.
 *
 * "Połącz" goes to `onConnect` when given (the editor puts it in its draft),
 * otherwise appends "Powiązane: [[X]]" to the saved note with `onUpdate`.
 */
export default function NoteConnections({
  block,
  onOpen,
  onUpdate,
  onConnect,
  draft,
  className = "",
}: {
  block: Pick<ArchiveBlock, "id">;
  onOpen: (id: string) => void;
  onUpdate?: UpdateBlock;
  onConnect?: (target: ArchiveBlock, link: string) => void;
  /** The editor's unsaved text: a note "Połącz" already wrote into it drops out of "Podobne". */
  draft?: string;
  className?: string;
}) {
  const index = useArchiveLinks();
  const { ref, seen } = useSeen<HTMLDivElement>();
  const related = useRelatedNotes(index ? block.id : null, seen);
  const [connecting, setConnecting] = useState<string | null>(null);
  if (!index) return null;
  const out = (index.outgoing.get(block.id) ?? []).filter((id) => index.byId.has(id));
  const back = (index.backlinks.get(block.id) ?? []).filter((id) => index.byId.has(id));
  const inDraft = draft
    ? (related.data ?? []).filter((r) => { const b = index.byId.get(r.id); return !!b && draft.includes(linkFor(index, b)); }).map((r) => r.id)
    : [];
  const similar = relatedNotes(related.data ?? [], index.byId, { self: block.id, exclude: [...out, ...back, ...inDraft] });
  const canConnect = !!onConnect || !!onUpdate;

  const connect = async (target: ArchiveBlock) => {
    const link = linkFor(index, target);
    if (onConnect) {
      onConnect(target, link);
      return;
    }
    const current = index.byId.get(block.id);
    if (!onUpdate || !current) return;
    setConnecting(target.id);
    try {
      await onUpdate(block.id, { content: withRelatedLink(current.content ?? "", link) });
    } finally {
      setConnecting(null);
    }
  };

  const heading = (label: string, Icon: typeof ArrowUpRight) => (
    <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground/80">
      <Icon className="h-3 w-3" aria-hidden /> {label}
    </p>
  );
  const noteButton = (b: ArchiveBlock) => (
    <button
      type="button"
      onClick={() => onOpen(b.id)}
      className="block min-w-0 flex-1 truncate rounded-md px-2 py-1 text-left text-[13px] text-foreground/85 transition-colors hover:bg-white/[0.06] hover:text-foreground"
      title={linkLabel(b)}
      data-connection={b.id}
    >
      {linkLabel(b)}
    </button>
  );

  const list = (ids: string[], label: string, Icon: typeof ArrowUpRight) => (
    <div className="space-y-1">
      {heading(label, Icon)}
      <ul className="space-y-0.5">
        {ids.slice(0, MAX_LISTED).map((id) => {
          const b = index.byId.get(id);
          if (!b) return null;
          return <li key={id} className="flex">{noteButton(b)}</li>;
        })}
      </ul>
      {ids.length > MAX_LISTED && <p className="px-2 text-[11px] text-muted-foreground/70">i jeszcze {ids.length - MAX_LISTED}</p>}
    </div>
  );

  const empty = !out.length && !back.length && !similar.length;

  return (
    <div ref={ref} className={empty ? "min-h-px" : undefined}>
      {!empty && (
        <section aria-label="Powiązania" lang="pl" className={`space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-3 ${className}`}>
          {out.length > 0 && list(out, "Linkuje do", ArrowUpRight)}
          {back.length > 0 && list(back, "Linkuje tu", ArrowDownLeft)}
          {similar.length > 0 && (
            <div className="space-y-1" data-related>
              {heading("Podobne", Sparkles)}
              <ul className="space-y-0.5">
                {similar.map(({ block: b, similarity }) => (
                  <li key={b.id} className="flex items-center gap-1">
                    {noteButton(b)}
                    <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground/70" title="Podobieństwo">{percent(similarity)}%</span>
                    {canConnect && (
                      <button
                        type="button"
                        onClick={() => void connect(b)}
                        disabled={connecting !== null}
                        title={`Dopisz link do „${linkLabel(b)}” w tej notatce`}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground disabled:opacity-40"
                      >
                        <Link2 className="h-3 w-3" aria-hidden /> Połącz
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
