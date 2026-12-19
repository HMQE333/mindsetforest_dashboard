import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import type { ArchiveBlock } from "@/lib/archive-data";
import { linkLabel } from "@/lib/archive-links";
import { useArchiveLinks } from "@/hooks/useArchiveLinks";

/** Notes listed per side before "i jeszcze n". */
const MAX_LISTED = 12;

/**
 * Under a note in the peek and the reader: the notes it links to ("Linkuje
 * do") and the notes that link to it ("Linkuje tu"), each one press away.
 * Worked out from the notes' text (lib/archive-links.ts). Nothing shows when
 * a note has no links either way.
 */
export default function NoteConnections({ block, onOpen, className = "" }: { block: Pick<ArchiveBlock, "id">; onOpen: (id: string) => void; className?: string }) {
  const index = useArchiveLinks();
  if (!index) return null;
  const out = (index.outgoing.get(block.id) ?? []).filter((id) => index.byId.has(id));
  const back = (index.backlinks.get(block.id) ?? []).filter((id) => index.byId.has(id));
  if (!out.length && !back.length) return null;

  const list = (ids: string[], label: string, Icon: typeof ArrowUpRight) => (
    <div className="space-y-1">
      <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground/80">
        <Icon className="h-3 w-3" aria-hidden /> {label}
      </p>
      <ul className="space-y-0.5">
        {ids.slice(0, MAX_LISTED).map((id) => {
          const b = index.byId.get(id);
          if (!b) return null;
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => onOpen(id)}
                className="block w-full truncate rounded-md px-2 py-1 text-left text-[13px] text-foreground/85 transition-colors hover:bg-white/[0.06] hover:text-foreground"
                title={linkLabel(b)}
                data-connection={id}
              >
                {linkLabel(b)}
              </button>
            </li>
          );
        })}
      </ul>
      {ids.length > MAX_LISTED && <p className="px-2 text-[11px] text-muted-foreground/70">i jeszcze {ids.length - MAX_LISTED}</p>}
    </div>
  );

  return (
    <section aria-label="Powiązania" lang="pl" className={`space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-3 ${className}`}>
      {out.length > 0 && list(out, "Linkuje do", ArrowUpRight)}
      {back.length > 0 && list(back, "Linkuje tu", ArrowDownLeft)}
    </section>
  );
}
