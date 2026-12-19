import { CornerDownRight, X } from "lucide-react";
import type { ArchiveBlock } from "@/lib/archive-data";
import { linkLabel } from "@/lib/archive-links";
import { alreadyHave, type RelatedRow } from "@/lib/related-notes";
import { useArchiveLinks } from "@/hooks/useArchiveLinks";

/**
 * One muted line under a just-sent note: "Masz już: A · B · C", the notes
 * nearest it by meaning when the nearest is close (lib/related-notes.ts).
 * A name opens that note; "↪" writes the link into the sent note. Notes it
 * already links to drop out. Nothing renders when nothing is left.
 */
export default function AlreadyHaveLine({
  id,
  rows,
  onOpen,
  onLink,
  onDismiss,
}: {
  id: string;
  rows: readonly RelatedRow[];
  onOpen: (b: ArchiveBlock) => void;
  onLink: (target: ArchiveBlock) => void;
  onDismiss: () => void;
}) {
  const index = useArchiveLinks();
  if (!index) return null;
  const linked = new Set(index.outgoing.get(id) ?? []);
  const list = alreadyHave(rows.filter((r) => !linked.has(r.id)), index.byId, id);
  if (!list.length) return null;
  return (
    <p lang="pl" className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[11px] text-muted-foreground/80" data-already-have>
      <span>Masz już:</span>
      {list.map(({ block: b }, i) => (
        <span key={b.id} className="inline-flex min-w-0 items-center">
          {i > 0 && <span aria-hidden className="mr-1 text-muted-foreground/50">·</span>}
          <button
            type="button"
            onClick={() => onOpen(b)}
            className="max-w-[16rem] truncate text-foreground/75 underline-offset-2 hover:text-foreground hover:underline"
            title={linkLabel(b)}
          >
            {linkLabel(b)}
          </button>
          <button
            type="button"
            onClick={() => onLink(b)}
            className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded text-muted-foreground/70 hover:bg-white/[0.08] hover:text-foreground"
            title={`Połącz: dopisz link do „${linkLabel(b)}”`}
            aria-label={`Połącz z: ${linkLabel(b)}`}
          >
            <CornerDownRight className="h-3 w-3" aria-hidden />
          </button>
        </span>
      ))}
      <button
        type="button"
        onClick={onDismiss}
        className="ml-1 inline-flex h-4 w-4 items-center justify-center rounded text-muted-foreground/50 hover:text-foreground"
        aria-label="Ukryj"
        title="Ukryj"
      >
        <X className="h-3 w-3" aria-hidden />
      </button>
    </p>
  );
}
