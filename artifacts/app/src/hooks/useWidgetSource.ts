import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";
import { todayKey } from "@/lib/today";
import { metricToday, noteViewRows, feedViewRows, type ArchiveNoteRow, type ViewRow } from "@/lib/workspace-data";
import type { WidgetSource } from "@/lib/workspace-widget-spec";
import type { WidgetRow } from "./useWorkspaceWidgets";

// Not in the generated types yet.
const db = supabase as unknown as { from: (t: string) => any };

export interface FetchedSource {
  loading: boolean;
  rows: ViewRow[];
  total: number;
  share: number | null;
}
const EMPTY: FetchedSource = { loading: false, rows: [], total: 0, share: null };

/**
 * The sources the Workspace does not already hold: notes by tag, a metric's
 * total for today, and feed items with a status other than new. Read live
 * once per widget and cached only in React state (the rows are shown, not kept).
 */
export function useFetchedSource(w: WidgetRow): FetchedSource {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const s: WidgetSource = w.source;
  const key = JSON.stringify(s);
  const [state, setState] = useState<FetchedSource>(EMPTY);

  useEffect(() => {
    const wanted = s.kind === "notes" || s.kind === "metric" || (s.kind === "feed" && !!s.status && s.status !== "new");
    if (!userId || !wanted) { setState(EMPTY); return; }
    let alive = true;
    setState((x) => ({ ...x, loading: true }));
    (async () => {
      if (s.kind === "notes") {
        const { data } = await db.from("archive_blocks").select("id,title,content,source_url")
          .eq("user_id", userId).contains("tags", s.tags).order("updated_at", { ascending: false }).limit(s.limit);
        const rows = noteViewRows((data ?? []) as ArchiveNoteRow[], s.limit);
        if (alive) setState({ loading: false, rows, total: rows.length, share: null });
      } else if (s.kind === "metric") {
        const today = todayKey();
        const { data } = await db.from("tracker_entries").select("value,date")
          .eq("user_id", userId).eq("metric_id", s.metric_id).eq("date", today);
        const m = metricToday((data ?? []) as { value: number; date: string }[], today, s.goal);
        if (alive) setState({ loading: false, rows: [], total: m.total, share: m.share });
      } else if (s.kind === "feed") {
        const { data } = await db.from("feed_items")
          .select("id,agent_name,kind,title,url,source,minutes,category,reason,thumbnail_url,status,feedback,created_at")
          .eq("user_id", userId).eq("status", s.status).order("created_at", { ascending: false }).limit(s.limit);
        const rows = feedViewRows((data ?? []) as never[], s.limit);
        if (alive) setState({ loading: false, rows, total: rows.length, share: null });
      }
    })().catch(() => { if (alive) setState({ ...EMPTY }); });
    return () => { alive = false; };
    // The source is compared by its JSON, so an equal spec does not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, key]);

  return state;
}
