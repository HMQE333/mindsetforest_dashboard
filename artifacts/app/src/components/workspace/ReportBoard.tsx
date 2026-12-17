import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import type { ReportRow } from "@/hooks/useWorkspaceData";
import { thumbHostOk } from "@/lib/workspace-widget-spec";
import { reportGeometry, type Geometry } from "@/lib/card-geometry";
import { openAgentSettings } from "./shared";
import FreeResize, { MD_COL_SPAN, type Dim } from "./FreeResize";

type Item = { label: string; detail?: string; url?: string; progress?: number };
type Report = { template: "courses" | "tasks" | "report"; text: string; screenshot?: string; items: Item[] };

function safeUrl(s: unknown): string | undefined {
  if (typeof s !== "string") return;
  try {
    const u = new URL(s);
    if (u.protocol === "https:" && !u.username && !u.password) return u.href;
  } catch { /* not a URL */ }
  return undefined;
}

function parse(raw: string): Report | null {
  try {
    const r = JSON.parse(raw);
    if (!["courses", "tasks", "report"].includes(r.template) || typeof r.text !== "string" || !Array.isArray(r.items)) return null;
    return {
      template: r.template, text: r.text, screenshot: safeUrl(r.screenshot),
      items: r.items.slice(0, 12).filter((i: Item) => i && typeof i.label === "string")
        .map((i: Item) => ({
          label: i.label, url: safeUrl(i.url), detail: typeof i.detail === "string" ? i.detail : undefined,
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

function Card({ row, defaultCols }: { row: ReportRow; defaultCols: number }) {
  const report = parse(row.summary);
  const [gone, setGone] = useState(false);
  const [busy, setBusy] = useState(false);
  const { user } = useAuth();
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
  return <div className={`col-span-1 min-w-0 ${MD_COL_SPAN[geo.cols]}`}>
  <FreeResize cols={geo.cols} h={geo.h} enabled label={row.title} onPreview={setPreview} onCommit={(g) => void commit(g)}>
  <article className="glass-card h-full min-w-0 rounded-2xl p-5 text-left [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
      <span className="font-semibold capitalize text-purple-300">{report?.template ?? "Report"} · {row.agent_name}</span>
      <span className="flex items-center gap-3">
        <time dateTime={row.updated_at}>{new Date(row.updated_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time>
        <button type="button" onClick={remove} disabled={busy} className="font-semibold text-muted-foreground hover:text-red-300 disabled:opacity-50">Usuń</button>
      </span>
    </div>
    <h3 className="mt-3 text-lg font-bold">{row.title}</h3>
    <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{report?.text ?? "This report could not be displayed. Ask the agent to republish it."}</p>
    <ul className="mt-3 divide-y divide-white/10">
      {report?.items.map((item, index) => <li key={index} className="py-3 text-sm">
        {report.template === "tasks" && <span aria-hidden className="mr-2 text-purple-300">◆</span>}
        {item.url ? <a href={item.url} className="font-medium text-purple-300 hover:underline" target="_blank" rel="noopener noreferrer">{item.label} ↗</a> : <strong>{item.label}</strong>}
        {item.detail && <div className="mt-1 text-xs text-muted-foreground">{item.detail}</div>}
        {item.progress !== undefined && <div className="mt-2 flex items-center gap-3 text-xs">
          <progress aria-label={item.label} className="h-1.5 flex-1 accent-purple-500" max={100} value={item.progress} />{item.progress}%
        </div>}
      </li>)}
    </ul>
    {/* The screenshot loads when the card opens, so it follows the same host allowlist as thumbnails. */}
    {report?.screenshot && thumbHostOk(report.screenshot) && <Screenshot key={report.screenshot} src={report.screenshot} />}
  </article>
  </FreeResize>
  </div>;
}

export default function ReportBoard({ rows, loading }: { rows: ReportRow[]; loading: boolean }) {
  return <section aria-label="Agent reports" className="mt-6 text-left">
    <details className="mb-3 rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3 text-xs">
      <summary className="cursor-pointer font-semibold">{rows.length ? "Agent reports · Add another" : "Set up agent reports · University, courses and tasks"}</summary>
      <p className="my-3 leading-relaxed">Connect an MCP agent with Sessions permission. Give it access to the source and schedule updates there. For example, ask it to</p>
      <blockquote className="select-all rounded-lg bg-black/20 p-3">Every morning, review my university announcements and homework. Call publish_widget with key university, template tasks, a short summary in text and one item per deadline. Include source links. Reuse this key each day.</blockquote>
      <button onClick={openAgentSettings} className="mt-3 font-semibold text-purple-300">Open agent settings ↗</button>
    </details>
    {loading && !rows.length && <p className="text-xs text-muted-foreground">Loading reports…</p>}
    <div data-free-grid className="grid grid-cols-1 items-start gap-4 md:grid-cols-12">
      {rows.map(row => <Card key={row.id} row={row} defaultCols={rows.length === 1 ? 12 : 6} />)}
    </div>
  </section>;
}
