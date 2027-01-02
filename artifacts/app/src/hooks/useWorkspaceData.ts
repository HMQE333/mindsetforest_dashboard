import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";
import { ARCHIVE_BLOCKS_CHANGED_EVENT } from "@/lib/archive-data";
import type { Geometry } from "@/lib/card-geometry";
import { applyReportOrder, orderReports, reorderReportChanges, shiftReportChanges } from "@/lib/report-layout";
import type { LayoutChange } from "@/lib/workspace-layout";
import {
  answerFor, answerPatch, feedNote, fleetTask,
  type AgentQuestion, type AgentSession, type AgentTask, type FeedItem, type NextAction, type QuestionReply, type SmartNote,
} from "@/lib/workspace-data";

// The agent tables are not in the generated types yet.
const db = supabase as unknown as { from: (t: string) => any };

export type ReportRow = {
  id: string; agent_name: string; title: string; summary: string; updated_at: string; created_at: string;
  position: number | null; geometry: Partial<Geometry> | null;
};
const REPORT_PREFIX = "widget:%";
type Table = "reports" | "agent_tasks" | "agent_questions" | "agent_sessions" | "feed_items" | "next_actions";
const LIVE: Exclude<Table, "reports">[] = ["agent_tasks", "agent_questions", "agent_sessions", "feed_items", "next_actions"];

export interface WorkspaceData {
  tasks: AgentTask[];
  questions: AgentQuestion[];
  sessions: AgentSession[];
  reports: ReportRow[];
  feed: FeedItem[];
  actions: NextAction[];
  smart: SmartNote[];
}
const EMPTY: WorkspaceData = { reports: [], tasks: [], questions: [], sessions: [], feed: [], actions: [], smart: [] };

type Result = { ok: true } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });

/**
 * Everything Workspace shows from the agent tables, kept live over one
 * realtime channel, plus the user's own writes to them. Agents never answer
 * questions or approve anything: only these calls, from the signed-in user, do.
 */
export function useWorkspaceData() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [data, setData] = useState<WorkspaceData>(EMPTY);
  const [loading, setLoading] = useState(true);
  /** The agent tables are missing (migration 20261210130000 not applied). */
  const [missing, setMissing] = useState(false);
  const seq = useRef<Record<string, number>>({});
  const reportsRef = useRef<ReportRow[]>([]);

  const fetchTable = useCallback(async (table: Table) => {
    if (!userId) return;
    const n = (seq.current[table] = (seq.current[table] ?? 0) + 1);
    let res: { data: unknown[] | null; error: { message?: string; code?: string } | null };
    switch (table) {
      case "agent_tasks":
        res = await db.from("agent_tasks")
          .select("id,created_by,assignee,title,instruction,project,status,progress,result,error,created_at,updated_at")
          .eq("user_id", userId).order("updated_at", { ascending: false }).limit(20);
        break;
      case "agent_questions":
        res = await db.from("agent_questions")
          .select("id,task_id,agent_name,kind,question,detail,options,status,created_at,task:agent_tasks(title)")
          .eq("user_id", userId).eq("status", "open").order("created_at", { ascending: true }).limit(30);
        break;
      case "reports": {
        // Order is the owner's position. A database that has not applied
        // 20270102120000 yet has no position column: keep the old updated_at order.
        const withPosition = await db.from("agent_sessions")
          .select("id,agent_name,title,summary,updated_at,created_at,geometry,position")
          .eq("user_id", userId).like("external_id", REPORT_PREFIX)
          .order("position", { ascending: true, nullsFirst: false })
          .order("created_at", { ascending: true }).limit(24);
        const missingPosition = !!withPosition.error && (
          withPosition.error.code === "42703" ||
          /column .*position.* does not exist|Could not find the 'position' column/i.test(withPosition.error.message ?? "")
        );
        if (missingPosition) {
          res = await db.from("agent_sessions")
            .select("id,agent_name,title,summary,updated_at,created_at,geometry")
            .eq("user_id", userId).like("external_id", REPORT_PREFIX)
            .order("updated_at", { ascending: false }).limit(24);
          if (!res.error) {
            res = { ...res, data: ((res.data ?? []) as ReportRow[]).map((r, i) => ({ ...r, position: i, created_at: r.created_at ?? r.updated_at })) };
          }
        } else {
          res = withPosition;
        }
        break;
      }
      case "agent_sessions":
        res = await db.from("agent_sessions")
          .select("id,agent_name,project,title,summary,status,pending,url,updated_at").not("external_id", "like", REPORT_PREFIX)
          .eq("user_id", userId).order("updated_at", { ascending: false }).limit(20);
        break;
      case "feed_items":
        res = await db.from("feed_items")
          .select("id,agent_name,kind,title,url,source,minutes,category,reason,thumbnail_url,status,feedback,created_at")
          .eq("user_id", userId).eq("status", "new").order("created_at", { ascending: false }).limit(24);
        break;
      case "next_actions":
        res = await db.from("next_actions")
          .select("id,agent_name,project,text,why,source,ref,status,created_at")
          .eq("user_id", userId).eq("status", "open").order("created_at", { ascending: true }).limit(60);
        break;
    }
    if (n !== seq.current[table]) return;
    if (res.error) {
      // 42P01 / PGRST205: no such table; 42703: no such column (smart). Shown as "not set up yet".
      if (/42P01|PGRST205|42703/.test(res.error.code ?? "") || /does not exist|schema cache/i.test(res.error.message ?? "")) setMissing(true);
      return;
    }
    const rows = (res.data ?? []) as never[];
    const key = ({ reports: "reports", agent_tasks: "tasks", agent_questions: "questions", agent_sessions: "sessions", feed_items: "feed", next_actions: "actions" } as const)[table];
    if (table === "reports") {
      const reports = orderReports(rows as ReportRow[]);
      reportsRef.current = reports;
      setData((d) => ({ ...d, reports }));
      return;
    }
    setData((d) => ({ ...d, [key]: rows }));
  }, [userId]);

  const loadAll = useCallback(async () => {
    if (!userId) { reportsRef.current = []; setData(EMPTY); setLoading(false); return; }
    await Promise.all((["agent_questions", "feed_items", "next_actions", "reports"] as const).map(fetchTable));
    setLoading(false);
  }, [userId, fetchTable]);

  useEffect(() => {
    for (const t of Object.keys(seq.current)) seq.current[t]++;
    setData(EMPTY);
    setMissing(false);
    setLoading(true);
    void loadAll();
  }, [loadAll]);

  // Live: one channel for the five agent tables. A burst of changes to one table reads it once.
  useEffect(() => {
    if (!userId) return;
    const timers = new Map<string, number>();
    const soon = (t: Table) => {
      window.clearTimeout(timers.get(t));
      timers.set(t, window.setTimeout(() => void fetchTable(t), 250));
    };
    const topic = `workspace-${userId}`;
    // A stale channel with the same topic (remount, HMR) would throw on .on() after subscribe().
    supabase.getChannels().filter((c) => c.topic === `realtime:${topic}`).forEach((c) => supabase.removeChannel(c));
    let ch = supabase.channel(topic);
    for (const t of LIVE) {
      ch = ch.on("postgres_changes", { event: "*", schema: "public", table: t, filter: `user_id=eq.${userId}` }, () => {
        if (t !== "agent_sessions" && t !== "agent_tasks") soon(t);
        if (t === "agent_sessions") soon("reports");
        // A task's title shows on its questions.
        if (t === "agent_tasks") soon("agent_questions");
      });
    }
    ch.subscribe(status => { if (status === "SUBSCRIBED") soon("reports"); });
    const refresh = () => { if (!document.hidden) soon("reports"); };
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      timers.forEach((id) => window.clearTimeout(id));
      void supabase.removeChannel(ch);
    };
  }, [userId, fetchTable]);

  // ---------------------------------------------------------------- writes (the user's own)

  const answer = useCallback(async (q: AgentQuestion, reply: QuestionReply): Promise<Result> => {
    if (!userId) return fail("Sign in first");
    const a = answerFor(q, reply);
    if (!a.ok) return a;
    setData((d) => ({ ...d, questions: d.questions.filter((x) => x.id !== q.id) }));
    const { error } = await db.from("agent_questions").update(answerPatch(a.answer))
      .eq("id", q.id).eq("user_id", userId).eq("status", "open");
    if (error) { void fetchTable("agent_questions"); return fail("Couldn't send the answer"); }
    return { ok: true };
  }, [userId, fetchTable]);

  const cancelTask = useCallback(async (t: AgentTask): Promise<Result> => {
    if (!userId) return fail("Sign in first");
    setData((d) => ({ ...d, tasks: d.tasks.map((x) => (x.id === t.id ? { ...x, status: "cancelled" } : x)) }));
    const { error } = await db.from("agent_tasks").update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("id", t.id).eq("user_id", userId).in("status", ["queued", "running"]);
    void fetchTable("agent_tasks");
    return error ? fail("Couldn't cancel the task") : { ok: true };
  }, [userId, fetchTable]);

  const askFleet = useCallback(async (text: string): Promise<Result> => {
    if (!userId) return fail("Sign in first");
    const row = fleetTask(text);
    if (!row) return fail("Write what Fleet should do");
    const { error } = await db.from("agent_tasks").insert({ user_id: userId, ...row });
    if (error) return fail("Couldn't hand it to Fleet");
    void fetchTable("agent_tasks");
    return { ok: true };
  }, [userId, fetchTable]);

  const setActionStatus = useCallback(async (a: NextAction, status: "accepted" | "dismissed"): Promise<Result> => {
    if (!userId) return fail("Sign in first");
    setData((d) => ({ ...d, actions: d.actions.filter((x) => x.id !== a.id) }));
    const { error } = await db.from("next_actions").update({ status, updated_at: new Date().toISOString() })
      .eq("id", a.id).eq("user_id", userId);
    if (error) { void fetchTable("next_actions"); return fail("Couldn't update the action"); }
    return { ok: true };
  }, [userId, fetchTable]);

  const saveFeedItem = useCallback(async (f: FeedItem): Promise<Result> => {
    if (!userId) return fail("Sign in first");
    const note = feedNote(f);
    const { data: block, error } = await db.from("archive_blocks")
      .insert({ user_id: userId, ...note, pillars: ["uncategorized"], directions: [], is_pinned: false })
      .select("id").single();
    if (error || !block) return fail("Couldn't save it to the Archive");
    window.dispatchEvent(new CustomEvent(ARCHIVE_BLOCKS_CHANGED_EVENT));
    setData((d) => ({ ...d, feed: d.feed.filter((x) => x.id !== f.id) }));
    const { error: e2 } = await db.from("feed_items").update({ status: "saved", saved_note_id: block.id })
      .eq("id", f.id).eq("user_id", userId);
    if (e2) void fetchTable("feed_items");
    return { ok: true };
  }, [userId, fetchTable]);

  const dismissFeedItem = useCallback(async (f: FeedItem): Promise<Result> => {
    if (!userId) return fail("Sign in first");
    setData((d) => ({ ...d, feed: d.feed.filter((x) => x.id !== f.id) }));
    const { error } = await db.from("feed_items").update({ status: "dismissed" }).eq("id", f.id).eq("user_id", userId);
    if (error) { void fetchTable("feed_items"); return fail("Couldn't dismiss it"); }
    return { ok: true };
  }, [userId, fetchTable]);

  /**
   * Report-card order: shown at once, then written per row. Only `position` is
   * touched, so a republish that lands in the same moment keeps the new place.
   * A failure reloads the saved order.
   */
  const applyReportLayout = useCallback(async (changes: LayoutChange[]): Promise<Result> => {
    if (!userId || !changes.length) return { ok: true };
    const next = orderReports(applyReportOrder(reportsRef.current, changes));
    reportsRef.current = next;
    setData((d) => ({ ...d, reports: next }));
    const results = await Promise.all(changes.map((c) =>
      db.from("agent_sessions").update({ position: c.position }).eq("id", c.id).eq("user_id", userId).like("external_id", REPORT_PREFIX),
    ));
    if (results.some((r) => r.error)) { void fetchTable("reports"); return fail("Couldn't save the card order"); }
    return { ok: true };
  }, [userId, fetchTable]);

  const reorderReports = useCallback(async (fromId: string, toId: string): Promise<Result> => {
    return applyReportLayout(reorderReportChanges(reportsRef.current, fromId, toId));
  }, [applyReportLayout]);

  const shiftReport = useCallback(async (id: string, by: -1 | 1): Promise<Result> => {
    return applyReportLayout(shiftReportChanges(reportsRef.current, id, by));
  }, [applyReportLayout]);

  /** More / less like this; the same choice again clears it. */
  const feedFeedback = useCallback(async (f: FeedItem, feedback: "more" | "less"): Promise<Result> => {
    if (!userId) return fail("Sign in first");
    const next = f.feedback === feedback ? null : feedback;
    setData((d) => ({ ...d, feed: d.feed.map((x) => (x.id === f.id ? { ...x, feedback: next } : x)) }));
    const { error } = await db.from("feed_items").update({ feedback: next }).eq("id", f.id).eq("user_id", userId);
    if (error) { void fetchTable("feed_items"); return fail("Couldn't save that"); }
    return { ok: true };
  }, [userId, fetchTable]);

  return {
    ...data, loading, missing,
    answer, cancelTask, askFleet, setActionStatus, saveFeedItem, dismissFeedItem, feedFeedback,
    reorderReports, shiftReport,
    refresh: loadAll,
  };
}

export type WorkspaceApi = ReturnType<typeof useWorkspaceData>;
