import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Loader2, Paperclip, Upload, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useArchiveState } from "@/hooks/useArchiveState";
import { useArchiveComposer } from "@/hooks/useArchiveComposer";
import { formatHotkey, matchesHotkey } from "@/lib/hotkeys";
import { useHotkeys } from "@/hooks/useHotkeys";
import { imageUrlsIn, insertLineAt, quickCaptureImage, quickCaptureNote, removeImageFrom } from "./quick-capture-model";

interface Props {
  open: boolean;
  onClose: () => void;
}

/**
 * Szybki zapis: a title, a box, and pictures. A picture pasted, dropped, taken
 * with the camera or picked from the gallery while the box is empty is saved
 * at once as its own [image] note (as in the Strumień); with text in the box it
 * becomes a line of it. Quiet: the modal closing is the receipt, a failure is
 * a line under the box and the text stays.
 */
const QuickCaptureModal = ({ open, onClose }: Props) => {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const { addBlocks } = useArchiveState({ live: false });
  const hotkeys = useHotkeys();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  // The latest box for the upload callbacks (an upload ends after a few renders).
  const draft = useRef({ title, content });
  draft.current = { title, content };

  const insertLine = useCallback((line: string) => {
    const el = textareaRef.current;
    const caret = el && document.activeElement === el ? el.selectionStart : null;
    const next = insertLineAt(draft.current.content, caret, line);
    draft.current.content = next.text;
    setContent(next.text);
    requestAnimationFrame(() => {
      const box = textareaRef.current;
      if (box && document.activeElement === box) box.setSelectionRange(next.caret, next.caret);
    });
  }, []);

  const finish = useCallback(() => {
    setTitle("");
    setContent("");
    setFailed(false);
    onClose();
  }, [onClose]);

  const isEmptyNow = useCallback(() => !draft.current.title.trim() && !draft.current.content.trim(), []);

  /**
   * A picture from an empty box: its own note, now. Throws when not saved (the
   * composer then puts it in the box). Something typed while the picture was
   * uploading or saving is never wiped: the picture joins it as a line instead,
   * or the modal stays open with it.
   */
  const sendNow = useCallback(async (picture: string) => {
    if (!isEmptyNow()) { insertLine(picture); return []; }
    const url = picture.replace(/^\[image\]\s*/, "");
    const note = quickCaptureImage(url);
    const saved = await addBlocks([{ ...note, pillars: [], directions: [] }]);
    if (isEmptyNow()) finish();
    return saved;
  }, [addBlocks, finish, insertLine, isEmptyNow]);

  const composer = useArchiveComposer({
    insertLine,
    sendNow,
    isEmpty: isEmptyNow,
  });

  // A message from an earlier opening (a picture too large, a failed save) is stale on the next one; the text stays.
  const { setError: setComposerError } = composer;
  useEffect(() => {
    if (open) return;
    setComposerError(null);
    setFailed(false);
  }, [open, setComposerError]);

  const note = quickCaptureNote(title, content);
  const busy = saving || composer.uploading;

  const handleSave = async () => {
    if (!note || busy) return;
    setSaving(true);
    setFailed(false);
    try {
      await addBlocks([{ ...note, pillars: [], directions: [] }]);
      finish();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (matchesHotkey(e.nativeEvent, hotkeys.inboxSave)) {
      e.preventDefault();
      void handleSave();
    }
  };

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (list.length) void composer.attachFiles(list);
  };

  const removeImage = (url: string) => {
    setContent(removeImageFrom(content, url));
  };

  const images = imageUrlsIn(content);
  const empty = !title.trim() && !content.trim();
  const iconBtn =
    "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground disabled:opacity-35 disabled:pointer-events-none";

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="glass-card border-white/10 max-w-md"
        onKeyDown={handleKeyDown}
        {...composer.dropProps}
      >
        {composer.dragging && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-lg border-2 border-dashed border-primary/50 bg-primary/10 backdrop-blur-sm">
            <div className="flex flex-col items-center gap-2 text-primary">
              <Upload size={24} />
              <span className="text-sm font-semibold">{empty ? "Upuść, żeby od razu zapisać" : "Upuść, żeby dodać do tekstu"}</span>
            </div>
          </div>
        )}
        <DialogHeader>
          <DialogTitle className="text-gradient-purple text-sm">Szybki zapis</DialogTitle>
          <DialogDescription className="sr-only">Notatka trafia do Archiwum, do Strumienia.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onPaste={composer.handlePaste}
            placeholder="Tytuł (opcjonalnie)"
            className="bg-background/50 border-white/10 text-sm"
            autoFocus
          />
          {images.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {images.map((url, i) => (
                <div key={`${i}:${url}`} className="group relative h-14 w-14 overflow-hidden rounded-md border border-white/10 bg-white/[0.04]">
                  <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => removeImage(url)}
                    aria-label="Usuń obraz z notatki"
                    title="Usuń obraz z notatki"
                    className="absolute right-0.5 top-0.5 rounded-full bg-background/80 p-0.5 text-muted-foreground hover:text-foreground"
                  >
                    <X size={10} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <Textarea
            ref={textareaRef}
            value={content}
            onChange={(e) => { setContent(e.target.value); if (failed) setFailed(false); }}
            onPaste={composer.handlePaste}
            placeholder="Wpisz, wklej albo upuść obraz…"
            className="min-h-[100px] bg-background/50 border-white/10 text-sm"
          />
          <input ref={fileInputRef} type="file" multiple className="hidden" onChange={pick} />
          {/* The phone's camera: opens it straight away; the picture goes like a pasted one. */}
          <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={pick} />
          {(composer.error || failed) && (
            <p className="text-[11px] text-destructive" role="status">
              {failed ? (
                <>
                  Nie zapisano ·{" "}
                  <button type="button" className="underline underline-offset-2" onClick={() => void handleSave()}>Ponów</button>
                </>
              ) : composer.error}
            </p>
          )}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              disabled={composer.uploading}
              title="Zrób zdjęcie"
              aria-label="Zrób zdjęcie"
              className={iconBtn}
            >
              <Camera size={15} />
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={composer.uploading}
              title="Dodaj zdjęcie z galerii albo plik (do 25 MB)"
              aria-label="Dodaj zdjęcie albo plik"
              className={iconBtn}
            >
              {composer.uploading ? <Loader2 size={15} className="animate-spin" /> : <Paperclip size={15} />}
            </button>
            <span className="ml-1 flex-1 text-[10px] text-muted-foreground">
              {hotkeys.inboxSave ? `${formatHotkey(hotkeys.inboxSave)} zapisz` : ""}
            </span>
            <Button
              onClick={() => void handleSave()}
              disabled={busy || !note}
              className="gradient-purple text-primary-foreground font-bold text-sm glow-sm"
              size="sm"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : "Zapisz"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default QuickCaptureModal;
