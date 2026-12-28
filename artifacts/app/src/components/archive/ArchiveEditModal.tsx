import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { usePillars } from "@/hooks/usePillars";
import PillarIcon from "@/components/shared/PillarIcon";
import { shortTitle, tagsFromInput, type ArchiveBlock } from "@/lib/archive-data";
import TagLibraryPopover from "@/components/shared/TagLibraryPopover";
import { deleteWithUndo } from "./pending-deletes";
import { keyedPillars } from "./TagChips";
import SmartNoteSection from "./SmartNoteSection";
import { draftFromSmart, sameSmart, smartFromDraft, type SmartDraft } from "@/lib/smart-note";
import { useLinkAutocomplete } from "./LinkAutocomplete";
import NoteConnections from "./NoteConnections";
import { useArchiveLinks } from "@/hooks/useArchiveLinks";
import { withRelatedLink } from "@/lib/related-notes";
import { findImage, imagesIn, removeImage, shortAddress } from "@/lib/note-images";
import { X } from "lucide-react";

interface Props {
  block: ArchiveBlock | null;
  open: boolean;
  onClose: () => void;
  onSave: (id: string, updates: Partial<ArchiveBlock>) => Promise<unknown>;
  onDelete: (id: string) => Promise<unknown>;
  /** Opens another note in the editor: shows the note's links and "Podobne" under it. */
  onEditBlock?: (block: ArchiveBlock) => void;
}

const ArchiveEditModal = ({ block, open, onClose, onSave, onDelete, onEditBlock }: Props) => {
  const allPillars = usePillars();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [pillars, setPillars] = useState<string[]>([]);
  const [tags, setTags] = useState("");
  const [smart, setSmart] = useState<SmartDraft>(() => draftFromSmart(null));
  const [saving, setSaving] = useState(false);
  const links = useArchiveLinks();
  // Numbered as in the peek: 1-8 are his life areas (Uncategorized has no key).
  const keyed = useMemo(() => keyedPillars(allPillars), [allPillars]);
  // "[[" in the text offers the Archive's notes to link (not this one).
  const contentRef = useRef<HTMLTextAreaElement>(null);
  const autocomplete = useLinkAutocomplete({ textareaRef: contentRef, setText: setContent, excludeId: block?.id ?? null, side: "bottom" });

  useEffect(() => {
    if (block) {
      setTitle(block.title);
      setContent(block.content);
      setPillars(block.pillars);
      setTags(block.tags.join(", "));
      setSmart(draftFromSmart(block.smart));
    }
  }, [block]);

  const imageUrls = useMemo(() => imagesIn(content), [content]);
  /** Selects a picture's link in the text and scrolls to it. */
  const showLink = (url: string) => {
    const box = contentRef.current, at = findImage(content, url);
    if (!box || !at) return;
    box.focus();
    box.setSelectionRange(at[0], at[1]);
    // A copy of the box holding only the text up to the link says how far down it is.
    const copy = box.cloneNode() as HTMLTextAreaElement;
    copy.removeAttribute("id");
    Object.assign(copy.style, { position: "absolute", visibility: "hidden", width: `${box.offsetWidth}px`, height: "0", minHeight: "0" });
    copy.value = content.slice(0, at[1]);
    box.parentElement!.appendChild(copy);
    box.scrollTop = copy.scrollHeight - box.clientHeight / 2;
    copy.remove();
  };

  const togglePillar = useCallback((id: string) =>
    setPillars((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id])), []);

  // Digits 1-8 toggle the pillar with that number on its chip (as in the peek), when not typing.
  // They replace the first-letter keys, which collided (M: Mind and Money, E: Expression and Exploration).
  const handlePillarKey = useCallback((e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
    if (tag === "input" || tag === "textarea" || (e.target as HTMLElement)?.isContentEditable) return;
    if (e.ctrlKey || e.metaKey || e.altKey || !/^[1-9]$/.test(e.key)) return;
    const pillar = keyed[Number(e.key) - 1];
    if (!pillar) return;
    e.preventDefault();
    setPillars((prev) => (prev.includes(pillar.id) ? prev.filter((p) => p !== pillar.id) : [...prev, pillar.id]));
  }, [keyed]);

  useEffect(() => {
    if (!open || !block) return;
    window.addEventListener("keydown", handlePillarKey);
    return () => window.removeEventListener("keydown", handlePillarKey);
  }, [open, block, handlePillarKey]);

  if (!block) return null;

  const handleSave = async () => {
    setSaving(true);
    await onSave(block.id, {
      title,
      content,
      pillars,
      // Read with the tag rules: "Książki" is "książki", one type at most (the last one written wins).
      tags: tagsFromInput(tags, block.tags ?? []),
      // Written only when it changed, so an ordinary edit never touches the column.
      ...(sameSmart(smartFromDraft(smart), block.smart ?? null) ? {} : { smart: smartFromDraft(smart) }),
    });
    setSaving(false);
    onClose();
  };

  // The note hides at once and the Undo toast shows; the delete is sent when it ends.
  const handleDelete = () => {
    deleteWithUndo([block.id], onDelete, { label: shortTitle(block.title, 48) });
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="glass-card border-white/10 w-[calc(100vw-1rem)] max-w-lg max-h-[85vh] overflow-y-auto"
        // Esc with the [[ list open closes the list, not the editor.
        onEscapeKeyDown={(e) => { if (autocomplete.open) e.preventDefault(); }}
      >
        <DialogHeader>
          <DialogTitle className="text-gradient-purple">Edit note</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" className="bg-background/50 border-white/10" onKeyDown={(e) => e.stopPropagation()} />
          <div className="relative">
            <Textarea
              ref={contentRef}
              value={content}
              onChange={(e) => { setContent(e.target.value); autocomplete.onCaret(); }}
              onSelect={autocomplete.onCaret}
              placeholder="Content"
              className="min-h-[120px] bg-background/50 border-white/10"
              onKeyDown={(e) => {
                e.stopPropagation();
                autocomplete.onKeyDown(e);
              }}
            />
            {autocomplete.popup}
          </div>

          {imageUrls.length > 0 && (
            <div className="flex gap-2 flex-wrap">
              {imageUrls.map((url) => (
                <div key={url} className="group relative w-16 h-16 rounded-lg border border-white/10 bg-muted/50">
                  <button type="button" onClick={() => showLink(url)} title={`${shortAddress(url)}: show its link in the text`} aria-label={`Show the link of ${shortAddress(url)}`} className="block w-full h-full overflow-hidden rounded-lg">
                    <img src={url} alt="" className="w-full h-full object-cover" loading="lazy" onError={(e) => (e.currentTarget.style.display = "none")} />
                  </button>
                  {/* Into the draft: Save writes it, Cancel drops it. */}
                  <button type="button" onClick={() => setContent((c) => removeImage(c, url))} title="Remove this picture and its link" aria-label={`Remove ${shortAddress(url)}`} className="absolute -right-1.5 -top-1.5 rounded-full bg-black/80 p-1 text-white hover:bg-destructive">
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div>
            <p className="text-xs font-semibold text-muted-foreground mb-2">Pillars {keyed.length > 0 && <span className="font-normal opacity-70">· keys 1-{keyed.length}</span>}</p>
            <div className="flex flex-wrap gap-1.5">
              {allPillars.map((p) => {
                const digit = keyed.indexOf(p) + 1;
                return (
                <button
                  key={p.id}
                  onClick={() => togglePillar(p.id)}
                  title={digit ? `${p.name} (key ${digit})` : p.name}
                  aria-pressed={pillars.includes(p.id)}
                  className={`text-xs px-3 py-1.5 rounded-full font-semibold transition-all flex items-center gap-1.5 ${
                    pillars.includes(p.id) ? "text-white" : "opacity-40 hover:opacity-70"
                  }`}
                  style={{ backgroundColor: pillars.includes(p.id) ? p.color : p.color + "22", color: pillars.includes(p.id) ? "#fff" : p.color }}
                >
                  {digit > 0 && <span className="w-4 h-4 rounded-full bg-black/30 text-[9px] font-bold flex items-center justify-center shrink-0 tabular-nums" aria-hidden>{digit}</span>}
                  <PillarIcon icon={p.icon} iconUrl={p.iconUrl} size={14} className="inline-block" /> {p.name}
                </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="flex items-center gap-2 mb-1">
              <p className="text-xs font-semibold text-muted-foreground">Tags</p>
              <TagLibraryPopover
                module="archive"
                currentTags={tags.split(",").map(t => t.trim()).filter(Boolean)}
                onAddTag={(tag) => setTags(prev => {
                  const current = prev.split(",").map(t => t.trim()).filter(Boolean);
                  if (current.includes(tag)) return prev;
                  return current.length > 0 ? `${prev}, ${tag}` : tag;
                })}
              />
            </div>
            <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Custom tags (comma separated)" className="bg-background/50 border-white/10" onKeyDown={(e) => e.stopPropagation()} />
          </div>

          <SmartNoteSection key={block.id} value={smart} onChange={setSmart} />

          {onEditBlock && (
            <NoteConnections
              block={block}
              onOpen={(id) => { const b = links?.byId.get(id); if (b) onEditBlock(b); }}
              // Into the draft: Save writes it with the rest, Cancel drops it.
              onConnect={(_, link) => setContent((c) => withRelatedLink(c, link))}
              draft={content}
            />
          )}

          <div className="flex flex-wrap gap-2 sm:gap-3 pt-2">
            <Button variant="destructive" className="font-bold" onClick={handleDelete} title="Move to Trash (kept 7 days)">
              🗑️ Delete
            </Button>
            <div className="flex-1" />
            <Button onClick={onClose} variant="outline" className="border-white/10 font-bold">
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={saving} className="gradient-purple text-primary-foreground font-bold glow-sm">
              {saving ? "⏳ Saving..." : "💾 Save"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default ArchiveEditModal;
