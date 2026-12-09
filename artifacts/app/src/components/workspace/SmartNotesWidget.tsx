import { Sparkles } from "lucide-react";
import { smartPurpose } from "@/lib/workspace-data";
import type { WorkspaceApi } from "@/hooks/useWorkspaceData";
import { EmptyState, openArchiveNote, openModule } from "./shared";

/**
 * Smart notes: Archive notes the user gave a purpose and AI instructions
 * (archive_blocks.smart). Written by the user only; agents read them.
 */
export default function SmartNotesWidget({ ws, compact }: { ws: WorkspaceApi; compact: boolean }) {
  if (!ws.smart.length) {
    return (
      <EmptyState
        icon="🧠"
        title="No smart notes yet"
        action={
          <button onClick={() => openModule("archive")} className="rounded-xl bg-primary/15 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/25">
            Open the Archive
          </button>
        }
      >
        A smart note is an Archive note with a purpose and instructions for AI: what it is for, what to read into it, how to keep it up to date.
        You write them; agents only read them.
      </EmptyState>
    );
  }
  return (
    <ul className="flex flex-col gap-1">
      {ws.smart.slice(0, compact ? 4 : 8).map((n) => {
        const purpose = smartPurpose(n.smart);
        const title = n.title?.trim() || "Untitled note";
        return (
          <li key={n.id}>
            <button
              onClick={() => openArchiveNote(title)}
              title="Find it in the Archive"
              className="flex w-full items-start gap-2.5 rounded-xl px-1.5 py-1.5 text-left transition-colors hover:bg-white/[0.04]"
            >
              <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-primary/10"><Sparkles className="h-3.5 w-3.5 text-primary" /></span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{title}</span>
                <span className="block line-clamp-2 text-xs text-muted-foreground">{purpose || "No purpose written yet"}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
