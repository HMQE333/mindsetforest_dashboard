import { zipSync, type Zippable } from "fflate";
import type { Book } from "@/lib/library-data";

/** A book's PDF file name in the zip: "<title>.pdf", unique and safe for every system. */
export function zipName(title: string, taken: Set<string>): string {
  const base = (title || "Book").replace(/[\\/:*?"<>|\x00-\x1f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "Book";
  let name = `${base}.pdf`;
  for (let i = 2; taken.has(name); i++) name = `${base} (${i}).pdf`;
  taken.add(name);
  return name;
}

export interface ZipResult { blob: Blob; included: string[]; missing: string[] }

/**
 * Every book that has its PDF, downloaded through short-lived links (the bucket is private, so
 * this runs as the signed-in user) and packed into one zip in the browser. A book whose file cannot
 * be fetched is listed as missing, the rest still go in. onProgress(done, total) for the button.
 */
export async function booksZip(books: Book[], onProgress?: (done: number, total: number) => void): Promise<ZipResult> {
  // Loaded here, not at import: the Supabase client reads storage when it loads, and this file is also tested alone.
  const { signedFileUrl } = await import("@/lib/book-files");
  const withFile = books.filter((b) => b.file?.path);
  const entries: Zippable = {};
  const included: string[] = [];
  const missing: string[] = [];
  const taken = new Set<string>();
  let done = 0;
  for (const b of withFile) {
    const name = zipName(b.title, taken);
    try {
      const url = await signedFileUrl(b.file!.path, 60 * 30);
      if (!url) throw new Error("no link");
      const res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      entries[name] = new Uint8Array(await res.arrayBuffer());
      included.push(name);
    } catch {
      missing.push(b.title || "Book");
    }
    onProgress?.(++done, withFile.length);
  }
  const data = zipSync(entries, { level: 0 }); // PDFs are already compressed: store them as they are
  return { blob: new Blob([data as BlobPart], { type: "application/zip" }), included, missing };
}

/** Saves the zip to the device. */
export function downloadZip(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
