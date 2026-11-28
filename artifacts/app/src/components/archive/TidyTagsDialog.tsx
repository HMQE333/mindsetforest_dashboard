import { useMemo, useState } from "react";
import { Loader2, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ArchiveBlock } from "@/lib/archive-data";
import { invokeFunction } from "@/lib/function-error";
import { aiGroups, groupId, type TagGroup } from "@/lib/tag-tidy";
import { openGroups } from "./tidy-groups";
import { mergeTagsInto } from "./folder-ops";
import { applyWithUndo, useSavedFolders, type SavedMove } from "./folder-store";

type UpdateBlock = (id: string, updates: Partial<ArchiveBlock>) => Promise<unknown>;

/**
 * Tidy tags: tags that look like the same thing, each group one click to merge. Found without a
 * model (spelling, plural, accents, typos); "Ask AI" adds synonyms and the same word in two
 * languages (only tag names and counts are sent). Merging is one pass over the notes with an
 * Undo, like every folder action. "Not the same" is remembered.
 */
export default function TidyTagsDialog({
  open,
  onOpenChange,
  blocks,
  counts,
  dismissed,
  onDismiss,
  updateBlock,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  blocks: ArchiveBlock[];
  counts: ReadonlyMap<string, number>;
  dismissed: readonly string[];
  onDismiss: (id: string) => void;
  updateBlock: UpdateBlock;
}) {
  const saved = useSavedFolders();
  const [ai, setAi] = useState<TagGroup[]>([]);
  const [asking, setAsking] = useState(false);
  const [asked, setAsked] = useState(false);
  // The tag each group keeps, when he picked another than the most used.
  const [keepOf, setKeepOf] = useState<Record<string, string>>({});
  const groups = useMemo(() => openGroups(counts, dismissed, ai), [counts, dismissed, ai]);

  const askAi = async () => {
    setAsking(true);
    try {
      const tags = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 200).map(([tag, count]) => ({ tag, count }));
      const r = await invokeFunction<{ groups: { tags: string[]; keep: string }[] }>("ai-tidy-tags", { tags });
      const found = aiGroups(r.groups ?? [], counts);
      setAi(found);
      setAsked(true);
      if (found.length === 0) toast("The AI found no more tags that mean the same");
    } catch (e) {
      toast.error("Couldn't ask the AI", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setAsking(false);
    }
  };

  const merge = async (g: TagGroup) => {
    const keep = keepOf[groupId(g)] ?? g.keep;
    const froms = g.tags.map((t) => t.tag).filter((t) => t !== keep);
    const list = mergeTagsInto(blocks, froms, keep);
    const follow = async () => {
      const moves: (SavedMove | null)[] = [];
      for (const f of froms) moves.push(await saved.rename(f, keep));
      return async () => { for (const m of moves) await saved.restore(m); };
    };
    await applyWithUndo(list, updateBlock, (n) => `Merged ${froms.map((f) => `#${f}`).join(", ")} into #${keep} on ${n} note${n === 1 ? "" : "s"}`, follow);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Tidy tags</DialogTitle>
          <DialogDescription>Tags that look like the same thing. Pick the one to keep (it starts as the most used) and merge.</DialogDescription>
        </DialogHeader>

        <div className="space-y-2.5">
          {groups.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">Your tags look tidy.</p>}
          {groups.map((g) => {
            const id = groupId(g);
            const keep = keepOf[id] ?? g.keep;
            return (
              <div key={id} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {g.tags.map((t) => (
                    <button
                      key={t.tag}
                      type="button"
                      onClick={() => setKeepOf((k) => ({ ...k, [id]: t.tag }))}
                      aria-pressed={keep === t.tag}
                      title={keep === t.tag ? "Kept" : "Keep this one instead"}
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors ${keep === t.tag ? "gradient-purple text-primary-foreground" : "bg-muted/50 text-muted-foreground hover:text-foreground"}`}
                    >
                      #{t.tag} <span className="tabular-nums opacity-70">{t.count}</span>
                    </button>
                  ))}
                  {g.source === "ai" && <Sparkles className="h-3 w-3 text-primary/70" aria-label="Found by the AI" />}
                </div>
                <div className="mt-2 flex items-center justify-end gap-1.5 text-xs">
                  <button type="button" onClick={() => onDismiss(id)} className="flex items-center gap-1 rounded-lg px-2 py-1 text-muted-foreground hover:text-foreground">
                    <X className="h-3 w-3" /> Not the same
                  </button>
                  <button type="button" onClick={() => void merge(g)} className="rounded-lg bg-primary/80 px-3 py-1 font-semibold text-primary-foreground hover:bg-primary">
                    Merge into #{keep}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void askAi()}
          disabled={asking || counts.size < 2}
          className="mx-auto flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
        >
          {asking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          {asked ? "Ask the AI again" : "Ask the AI for synonyms (praca / work)"}
        </button>
      </DialogContent>
    </Dialog>
  );
}
