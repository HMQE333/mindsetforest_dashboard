import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { displayName, formatSize, legacyShareFolder, MAX_SHARE_BYTES, SHARE_BUCKET, shareFolder, shareObjectName } from "./file-share";

const bucket = "archive-library-private";
const chunk = 6 * 1024 * 1024;
type Entry = { path: string; name: string; size: number; legacy: boolean };

async function list(folder: string, legacy = false) {
  const result: Entry[] = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await supabase.storage.from(legacy ? SHARE_BUCKET : bucket)
      .list(folder, { limit: 100, offset, sortBy: { column: "name", order: "desc" } });
    if (error) throw error;
    for (const f of data) if (f.id) result.push({ path: folder + "/" + f.name, name: displayName(f.name), size: Number(f.metadata?.size || 0), legacy });
    if (data.length < 100) return result;
  }
}

// A large upload can recover the server offset after a dropped response.
async function upload(file: File, uid: string, progress: (n: number) => void) {
  if (!file.size || file.size > MAX_SHARE_BYTES) throw Error("Choose a non-empty file up to 500 MB");
  const path = uid + "/" + shareObjectName(file.name, Date.now(), crypto.randomUUID().slice(0,8));
  if (file.size <= chunk) {
    const { error } = await supabase.storage.from(bucket).upload(path, file, { contentType: "application/octet-stream" });
    if (error) throw error;
    return;
  }
  const endpoint = new URL("/storage/v1/upload/resumable", import.meta.env.VITE_SUPABASE_URL);
  const auth = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session || session.user.id !== uid) throw Error("Sign in again");
    return { Authorization: "Bearer " + session.access_token, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, "Tus-Resumable": "1.0.0" };
  };
  const meta = { bucketName: bucket, objectName: path, contentType: "application/octet-stream" };
  const res = await fetch(endpoint, { method: "POST", headers: {
    ...await auth(), "Upload-Length": String(file.size),
    "Upload-Metadata": Object.entries(meta).map(([k,v]) => k + " " + btoa(v)).join(","),
  } });
  const location = res.headers.get("Location");
  if (!res.ok || !location) throw Error("Cannot start upload. Check the storage limit and migration.");
  const url = new URL(location, endpoint);
  if (url.origin !== endpoint.origin) throw Error("Unexpected upload origin");
  let offset = 0, retries = 0;
  while (offset < file.size) {
    try {
      const part = await fetch(url, { method: "PATCH", redirect: "error", headers: {
        ...await auth(), "Content-Type": "application/offset+octet-stream", "Upload-Offset": String(offset),
      }, body: file.slice(offset, offset + chunk) });
      const next = Number(part.headers.get("Upload-Offset"));
      if (!part.ok || next !== Math.min(file.size, offset + chunk)) throw Error("Upload interrupted");
      offset = next;
      retries = 0;
    } catch (err) {
      if (++retries > 3) throw err;
      await new Promise(resolve => setTimeout(resolve, retries * 1000));
      const head = await fetch(url, { method: "HEAD", redirect: "error", headers: await auth(), cache: "no-store" });
      const next = Number(head.headers.get("Upload-Offset"));
      if (!head.ok || !Number.isInteger(next) || next < offset || next > file.size) throw err;
      offset = next;
    }
    progress(Math.round(offset * 100 / file.size));
  }
}

export default function LibraryFiles() {
  const { user } = useAuth();
  const uid = user?.id;
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<Entry[]>([]);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const seq = useRef(0);
  const owner = useRef(uid);
  owner.current = uid;
  const reload = useCallback(async () => {
    if (!uid || uid !== owner.current) return;
    const token = ++seq.current;
    const results = await Promise.allSettled([list(uid), list(shareFolder(uid), true), list(legacyShareFolder(uid), true)]);
    if (seq.current !== token) return;
    setFiles(results.flatMap(r => r.status === "fulfilled" ? r.value : []));
    setMessage(results[0].status === "rejected" ? "Private storage unavailable. Check the Library migration." :
      results.some(r => r.status === "rejected") ? "Some older files could not be loaded." : "");
  }, [uid]);
  useEffect(() => {
    setFiles([]);
    if (open) void reload();
    return () => { seq.current++; };
  }, [open, reload]);
  async function send(batch: File[]) {
    if (!uid || busy) return;
    for (const file of batch) {
      if (owner.current !== uid) break;
      setBusy(file.name);
      try { await upload(file, uid, n => setBusy(file.name + " · " + n + "%")); }
      catch (err) { toast.error(file.name + " · " + (err instanceof Error ? err.message : "Upload failed")); }
    }
    setBusy("");
    await reload();
  }
  async function download(f: Entry) {
    const store = supabase.storage.from(f.legacy ? SHARE_BUCKET : bucket);
    const { data } = await store.createSignedUrl(f.path, 120, { download: f.name });
    const href = data?.signedUrl ?? (f.legacy ? store.getPublicUrl(f.path, { download: f.name }).data.publicUrl : null);
    if (!href) { toast.error("Download unavailable"); return; }
    const a = document.createElement("a");
    a.href = href;
    a.download = f.name;
    a.click();
  }
  return <details className="mb-4 rounded-2xl border border-white/10 bg-card/60 p-4 text-left" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer text-sm font-semibold">Files <span className="ml-2 text-xs font-normal text-muted-foreground">{busy || "Documents, audio, video and more"}</span></summary>
    {open && <div className="mt-4 space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <label className="gradient-purple cursor-pointer rounded-xl px-4 py-2 font-semibold text-white">Upload files
          <input type="file" multiple className="sr-only" disabled={!!busy} onChange={e => { void send(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        </label>
        <input aria-label="Search files" placeholder="Search files" value={query} onChange={e => setQuery(e.target.value)} className="min-w-0 flex-1 rounded-xl bg-white/5 px-3 py-2" />
        <button onClick={() => void reload()}>Refresh</button>
      </div>
      <p className="text-xs text-muted-foreground">Private uploads · Up to 500 MB per file, subject to your storage plan. Older public files retain their original access.</p>
      {message && <p role="status" className="text-amber-300">{message}</p>}
      <div className="max-h-72 overflow-auto divide-y divide-white/10">
        {files.filter(f => f.name.toLowerCase().includes(query.toLowerCase())).map(f => <div key={f.path} className="flex items-center gap-3 py-2">
          <button className="min-w-0 flex-1 truncate text-left hover:underline" onClick={() => void download(f)} title={"Download " + f.name}>{f.name}</button>
          <span className="text-xs text-muted-foreground">{f.legacy ? "Legacy · public · " : ""}{formatSize(f.size)}</span>
          {!f.legacy && <button className="text-xs text-rose-300" onClick={async () => {
            if (!window.confirm("Permanently delete " + f.name + "?")) return;
            const { error } = await supabase.storage.from(bucket).remove([f.path]);
            if (error) toast.error("Delete failed");
            else void reload();
          }}>Delete</button>}
        </div>)}
      </div>
    </div>}
  </details>;
}
