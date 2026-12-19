import { useCallback, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { fileNoteContent } from "@/lib/file-kind";

/** Pictures up to this size go to the archive-images bucket. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
/** Other files: the largest one the composer attaches. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export interface ComposerOptions {
  /** Puts one line ("[image] url", "📎 name\nurl") into the draft at the caret. */
  insertLine: (line: string) => void;
  /**
   * Saves a picture as its own note at once (mymind style). When given, a
   * picture pasted or dropped while the draft is empty is sent this way; with
   * text in the box it is inserted as a line, as before.
   */
  sendNow?: (content: string) => Promise<unknown>;
  /** Whether the draft is empty right now. */
  isEmpty?: () => boolean;
}

/** Where a picture or a file goes in storage: the user's folder, a time and a random part. */
function safeFileName(name: string): string {
  return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w.\- ]+/g, "_").replace(/\s+/g, "-").slice(-80) || "file";
}

/**
 * Attaching things to an Archive draft: uploads (pictures and other files to
 * the archive-images bucket), paste and drop. Shared by the Strumień's
 * composer and Quick Capture. Quiet: what went wrong is `error` (Polish, for
 * a line under the box), never a toast.
 */
export function useArchiveComposer({ insertLine, sendNow, isEmpty }: ComposerOptions) {
  const { user } = useAuth();
  const [uploads, setUploads] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opts = useRef({ insertLine, sendNow, isEmpty });
  opts.current = { insertLine, sendNow, isEmpty };

  const begin = () => setUploads((n) => n + 1);
  const end = () => setUploads((n) => Math.max(0, n - 1));

  const uploadImage = useCallback(async (file: File): Promise<string | null> => {
    if (!user) { setError("Zaloguj się, żeby dodawać obrazy."); return null; }
    if (!file.type.startsWith("image/")) { setError("To nie jest obraz."); return null; }
    if (file.size > MAX_IMAGE_BYTES) { setError("Obraz może mieć najwyżej 10 MB."); return null; }
    begin();
    try {
      const ext = file.name.split(".").pop() || "png";
      const path = `${user.id}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
      const { error } = await supabase.storage.from("archive-images").upload(path, file);
      if (error) throw error;
      return supabase.storage.from("archive-images").getPublicUrl(path).data.publicUrl;
    } catch (e) {
      console.error("Upload error:", e);
      setError(`Nie udało się wysłać obrazu${e instanceof Error && e.message ? `: ${e.message}` : "."}`);
      return null;
    } finally { end(); }
  }, [user]);

  /** Any file (not only a picture): stored next to the images; the note gets "📎 name" and the link. */
  const uploadFile = useCallback(async (file: File): Promise<{ name: string; url: string } | null> => {
    if (!user) { setError("Zaloguj się, żeby dodawać pliki."); return null; }
    if (file.size > MAX_FILE_BYTES) { setError(`${file.name}: plik może mieć najwyżej 25 MB.`); return null; }
    begin();
    try {
      const path = `${user.id}/files/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeFileName(file.name)}`;
      const { error } = await supabase.storage.from("archive-images").upload(path, file, { contentType: file.type || undefined });
      if (error) throw error;
      return { name: file.name, url: supabase.storage.from("archive-images").getPublicUrl(path).data.publicUrl };
    } catch (e) {
      console.error("Upload error:", e);
      setError(`Nie udało się wysłać pliku ${file.name}.`);
      return null;
    } finally { end(); }
  }, [user]);

  /**
   * Pictures keep their [image] line, every other file becomes a 📎 line. With
   * the draft empty (and `sendNow` given), each picture is its own note at once.
   */
  const attachFiles = useCallback(async (files: File[]) => {
    setError(null);
    const { sendNow: send, isEmpty: empty } = opts.current;
    const auto = !!send && (empty?.() ?? false);
    for (const file of files) {
      if (file.type.startsWith("image/")) {
        const url = await uploadImage(file);
        if (!url) continue;
        if (auto && send) {
          try { await send(`[image] ${url}`); } catch {
            // Not saved: the picture waits in the box instead, and says so.
            opts.current.insertLine(`[image] ${url}`);
            setError("Nie zapisano obrazu. Jest w polu, wyślij go jeszcze raz.");
          }
        } else opts.current.insertLine(`[image] ${url}`);
        continue;
      }
      const up = await uploadFile(file);
      if (up) opts.current.insertLine(fileNoteContent(up.name, up.url, file.type));
    }
  }, [uploadImage, uploadFile]);

  const handlePaste = useCallback((e: React.ClipboardEvent) => {
    const files = Array.from(e.clipboardData.files);
    if (files.length === 0) return;
    e.preventDefault();
    void attachFiles(files);
  }, [attachFiles]);

  const dropProps = {
    onDragOver: useCallback((e: React.DragEvent) => {
      if (!Array.from(e.dataTransfer.types).includes("Files")) return;
      e.preventDefault();
      setDragging(true);
    }, []),
    onDragLeave: useCallback((e: React.DragEvent) => {
      // Leaving for a child is not leaving.
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
      setDragging(false);
    }, []),
    onDrop: useCallback((e: React.DragEvent) => {
      const files = Array.from(e.dataTransfer.files);
      setDragging(false);
      if (files.length === 0) return;
      e.preventDefault();
      void attachFiles(files);
    }, [attachFiles]),
  };

  return { uploading: uploads > 0, dragging, error, setError, uploadImage, uploadFile, attachFiles, handlePaste, dropProps };
}
