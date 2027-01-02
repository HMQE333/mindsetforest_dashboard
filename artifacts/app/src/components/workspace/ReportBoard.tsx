import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, GripVertical } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import type { ReportRow } from "@/hooks/useWorkspaceData";
import { thumbHostOk } from "@/lib/workspace-widget-spec";
import { reportGeometry, type Geometry } from "@/lib/card-geometry";
import { openAgentSettings } from "./shared";
import FreeResize, { MD_COL_SPAN, type Dim } from "./FreeResize";

type Item = { label: string; detail?: string; url?: string; image?: string; progress?: number };
type Report = { template: "courses" | "tasks" | "report"; text: string; screenshot?: string; items: Item[] };

function safeUrl(s: unknown): string | undefined {
  if (typeof s !== "string") return;
  try {
    const u = new URL(s);
    if (u.protocol === "https:" && !u.username && !u.password) return u.href;
  } catch { /* not a URL */ }
  return undefined;
}

/** A cover the server copied into this user's storage; nothing else is loaded. */
function coverOf(file: unknown, user: string | undefined): string | undefined {
  if (!user || typeof file !== "string" || !/^cover-[0-9a-f]{24}\.(?:jpg|png|webp|gif)$/.test(file)) return;
  return supabase.storage.from("archive-images").getPublicUrl(`${user}/${file}`).data.publicUrl;
}

/** Items with pictures: the cover on top, then the name, the detail and how far along it is. */
export function CoverGrid({ items }: { items: Item[] }) {
  return <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(min(100%,135px),1fr))] gap-x-4 gap-y-6">
    {items.map((item, index) => {
      const face = <>
        <span className="block aspect-video w-full overflow-hidden rounded-xl bg-white/[0.06]">
          {item.image && <img src={item.image} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" onError={(e) => (e.currentTarget.style.display = "none")} />}
        </span>
        <strong className="mt-2 line-clamp-3 text-[15px] leading-snug group-hover:underline">{item.label}</strong>
      </>;
      return <li key={index} className="min-w-0 text-sm">
        {item.url ? <a href={item.url} target="_blank" rel="noopener noreferrer" className="group block">{face}</a> : face}
        {item.detail && <div className="mt-1 text-xs text-muted-foreground">{item.detail}</div>}
        {item.progress !== undefined && <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
          <span role="progressbar" aria-label={item.label} aria-valuenow={item.progress} className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-white/10">
            <span className="block h-full rounded-full bg-purple-500" style={{ width: `${item.progress}%` }} />
          </span>{item.progress}%
        </div>}
      </li>;
    })}
  </ul>;
}

export function parse(raw: string, user?: string): Report | null {
  try {
    const r = JSON.parse(raw);
    if (!["courses", "tasks", "report"].includes(r.template) || typeof r.text !== "string" || !Array.isArray(r.items)) return null;
    return {
      template: r.template, text: r.text, screenshot: safeUrl(r.screenshot),
      items: r.items.slice(0, 12).filter((i: Item) => i && typeof i.label === "string")
        .map((i: Item) => ({
          label: i.label, url: safeUrl(i.url), image: coverOf(i.image, user), detail: typeof i.detail === "string" ? i.detail : undefined,
          progress: typeof i.progress === "number" && Number.isInteger(i.progress) && i.progress >= 0 && i.progress <= 100 ? i.progress : undefined,
        })),
    };
  } catch { return null; }
}

function Screenshot({ src }: { src: string }) {
  // Open by default: the screenshot is the report's main evidence. The toggle still hides it.
  const [state, set] = useState<"closed" | "open" | "failed">("open");
  return <div className="mt-4 text-xs text-purple-300">
    <button type="button" onClick={() => set(state === "open" ? "closed" : "open")}>
      {state === "closed" ? "View screenshot" : state === "failed" ? "Image unavailable · Retry" : "Hide screenshot"}
    </button>
    {state === "open" && <a href={src} target="_blank" rel="noopener noreferrer">
      <img src={src} referrerPolicy="no-referrer" alt="Report screenshot" className="mt-2 max-h-[320px] w-full rounded-lg object-contain" onError={() => set("failed")} />
    </a>}
  </div>;
}

function Card({
  row, defaultCols, editing, dragId, setDragId, onDropFrom, onShift,
}: {
  row: ReportRow; defaultCols: number; editing: boolean;
  dragId: string | null; setDragId: (id: string | null) => void;
  onDropFrom: (fromId: string) => void; onShift: (by: -1 | 1) => void;
}) {
  const [gone, setGone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const { user } = useAuth();
  const report = parse(row.summary, user?.id);
  const [preview, setPreview] = useState<Dim | null>(null);
  const [saved, setSaved] = useState<Dim | null>(null);
  // A fresh row from the server replaces the size shown after a save.
  const stored = JSON.stringify(row.geometry ?? null);
  useEffect(() => { setSaved(null); }, [stored]);
  const base = reportGeometry(row.geometry, defaultCols);
  const geo = preview ?? saved ?? base;
  // Saved on release; a failed write puts the size back.
  const commit = async (g: Dim) => {
    if (!user) { toast.error("Couldn't save the size"); return; }
    const before = saved ?? base;
    setSaved(g);
    const db = supabase as unknown as { from: (t: string) => any };
    const value: Geometry = g.h == null ? { cols: g.cols } : { cols: g.cols, h: g.h };
    const { error } = await db.from("agent_sessions").update({ geometry: value }).eq("id", row.id).eq("user_id", user.id);
    if (error) { setSaved(before); toast.error("Couldn't save the size"); }
  };
  // The owner can remove a report; the row is the agent's session record, so nothing else changes.
  const remove = async () => {
    if (!window.confirm(`Usunąć raport „${row.title}”?`)) return;
    setBusy(true);
    const db = supabase as unknown as { from: (t: string) => any };
    const { error } = await db.from("agent_sessions").delete().eq("id", row.id);
    setBusy(false);
    if (error) { toast.error("Nie udało się usunąć raportu"); return; }
    setGone(true);
  };
  if (gone) return null;
  return <div className={`col-span-1 min-w-0 ${MD_COL_SPAN[geo.cols]} ${dragId === row.id ? "opacity-40" : ""}`}>
  <div
    draggable={editing}
    onDragStart={(e) => { setDragId(row.id); e.dataTransfer.setData("text/plain", row.id); }}
    onDragEnd={() => { setDragId(null); setOver(false); }}
    onDragOver={(e) => { if (editing && dragId && dragId !== row.id) { e.preventDefault(); setOver(true); } }}
    onDragLeave={() => setOver(false)}
    onDrop={(e) => {
      e.preventDefault();
      setOver(false);
      if (dragId && dragId !== row.id) onDropFrom(dragId);
      setDragId(null);
    }}
    className={`h-full ${editing ? "cursor-grab active:cursor-grabbing" : ""}`}
  >
  <FreeResize cols={geo.cols} h={geo.h} enabled label={row.title} onPreview={setPreview} onCommit={(g) => void commit(g)}>
  <article className={`glass-card relative h-full min-w-0 rounded-2xl p-5 text-left [overflow-wrap:anywhere] ${over ? "ring-2 ring-primary/60" : ""} ${editing ? "pb-16" : ""}`}>
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
      <span className="font-semibold capitalize text-purple-300">{report?.template ?? "Report"} · {row.agent_name}</span>
      <span className="flex items-center gap-3">
        <time dateTime={row.updated_at}>{new Date(row.updated_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time>
        <button type="button" onClick={remove} disabled={busy} className="font-semibold text-muted-foreground hover:text-red-300 disabled:opacity-50">Usuń</button>
      </span>
    </div>
    <h3 className="mt-3 text-lg font-bold">{row.title}</h3>
    <div className={editing ? "pointer-events-none select-none opacity-80" : ""} aria-hidden={editing || undefined}>
    <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{report?.text ?? "This report could not be displayed. Ask the agent to republish it."}</p>
    {report?.items.some((i) => i.image) ? <CoverGrid items={report.items} /> : <ul className="mt-3 divide-y divide-white/10">
      {report?.items.map((item, index) => <li key={index} className="py-3 text-sm">
        {report.template === "tasks" && <span aria-hidden className="mr-2 text-purple-300">◆</span>}
        {item.url ? <a href={item.url} className="font-medium text-purple-300 hover:underline" target="_blank" rel="noopener noreferrer">{item.label} ↗</a> : <strong>{item.label}</strong>}
        {item.detail && <div className="mt-1 text-xs text-muted-foreground">{item.detail}</div>}
        {item.progress !== undefined && <div className="mt-2 flex items-center gap-3 text-xs">
          <progress aria-label={item.label} className="h-1.5 flex-1 accent-purple-500" max={100} value={item.progress} />{item.progress}%
        </div>}
      </li>)}
    </ul>}
    {/* The screenshot loads when the card opens, so it follows the same host allowlist as thumbnails. */}
    {report?.screenshot && thumbHostOk(report.screenshot) && <Screenshot key={report.screenshot} src={report.screenshot} />}
    </div>
    {editing && (
      <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
        <div className="pointer-events-auto flex items-center gap-0.5 rounded-full border border-white/10 bg-background/90 p-1 shadow-lg backdrop-blur">
          <span className="grid h-7 w-7 place-items-center text-muted-foreground" title="Drag to reorder"><GripVertical className="h-3.5 w-3.5" /></span>
          <button type="button" title="Move earlier" aria-label={`Move ${row.title} earlier`} onClick={() => onShift(-1)}
            className="grid h-7 w-7 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button type="button" title="Move later" aria-label={`Move ${row.title} later`} onClick={() => onShift(1)}
            className="grid h-7 w-7 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground">
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    )}
  </article>
  </FreeResize>
  </div>
  </div>;
}

export default function ReportBoard({
  rows, loading, editing = false, onReorder, onShift,
}: {
  rows: ReportRow[]; loading: boolean; editing?: boolean;
  onReorder?: (fromId: string, toId: string) => void;
  onShift?: (id: string, by: -1 | 1) => void;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  return <section aria-label="Agent reports" className="mt-6 text-left">
    <details className="mb-3 rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3 text-xs">
      <summary className="cursor-pointer font-semibold">{rows.length ? "Agent reports · Add another" : "Set up agent reports · University, courses and tasks"}</summary>
      <p className="my-3 leading-relaxed">Connect an MCP agent with Sessions permission. Give it access to the source and schedule updates there. For example, ask it to</p>
      <blockquote className="select-all rounded-lg bg-black/20 p-3">Every morning, review my university announcements and homework. Call publish_widget with key university, template tasks, a short summary in text and one item per deadline. Include source links. Reuse this key each day.</blockquote>
      <p className="my-3 leading-relaxed">For your courses with their covers</p>
      <blockquote className="select-all rounded-lg bg-black/20 p-3">Every day, open my course list. Call publish_widget with key udemy-progress, template courses and one item per course: label, progress, url, and image set to the address of the cover shown on that course. Send a real image for every item.</blockquote>
      <button onClick={openAgentSettings} className="mt-3 font-semibold text-purple-300">Open agent settings ↗</button>
    </details>
    {editing && rows.length > 1 && (
      <p className="mb-3 text-xs text-muted-foreground">Drag a report card to reorder it, or use the arrows. The order stays after a refresh.</p>
    )}
    {loading && !rows.length && <p className="text-xs text-muted-foreground">Loading reports…</p>}
    <div data-free-grid className="grid grid-cols-1 items-start gap-4 md:grid-cols-12">
      {rows.map(row => <Card key={row.id} row={row} defaultCols={rows.length === 1 ? 12 : 6} editing={editing}
        dragId={dragId} setDragId={setDragId}
        onDropFrom={(from) => onReorder?.(from, row.id)}
        onShift={(by) => onShift?.(row.id, by)} />)}
    </div>
  </section>;
}
