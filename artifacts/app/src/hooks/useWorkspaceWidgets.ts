import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";
import { validateWidgetSpec, type WidgetSize, type WidgetSource, type WidgetType } from "@/lib/workspace-widget-spec";
import { applyChanges, nextPosition, orderWidgets, type LayoutChange } from "@/lib/workspace-layout";
import type { Geometry } from "@/lib/card-geometry";
import { toast } from "sonner";

// The workspace tables are not in the generated types yet.
const db = supabase as unknown as { from: (t: string) => any };
// Layout writes go through a function (migration 20261217130000), typed loosely here.
const rpc = (name: string, args: Record<string, unknown>) =>
  (supabase as unknown as { rpc: (n: string, a: Record<string, unknown>) => Promise<{ error: { message: string } | null }> }).rpc(name, args);

/** A row of workspace_widgets as the app holds it. */
export interface WidgetRow {
  id: string;
  title: string;
  type: WidgetType;
  source: WidgetSource;
  size: WidgetSize;
  position: number;
  hidden: boolean;
  /** Free size; null means the preset in `size`. */
  geometry: Geometry | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

type Result = { ok: true; id?: string } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });

const COLUMNS = "id,title,type,source,size,position,hidden,geometry,created_by,created_at,updated_at";

/**
 * The user's Workspace widgets, live. Widgets exist only because someone asked
 * for them (the user through the assistant, an agent through MCP): there is
 * no predefined list. Layout changes apply at once and are written per row.
 */
export function useWorkspaceWidgets() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [rows, setRows] = useState<WidgetRow[]>([]);
  const [loading, setLoading] = useState(true);
  /** The workspace table is missing (migration 20261217120000 not applied). */
  const [missing, setMissing] = useState(false);

  const load = useCallback(async () => {
    if (!userId) { setRows([]); setLoading(false); return; }
    const { data, error } = await db.from("workspace_widgets").select(COLUMNS)
      .eq("user_id", userId).order("position", { ascending: true }).limit(200);
    if (error) {
      if (/42P01|PGRST205/.test(error.code ?? "") || /does not exist|schema cache/i.test(error.message ?? "")) setMissing(true);
    } else {
      setMissing(false);
      setRows((data ?? []) as WidgetRow[]);
    }
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  // Live: agents and the assistant add, change and hide widgets while the tab is open.
  useEffect(() => {
    if (!userId) return;
    const topic = `workspace-widgets-${userId}`;
    // A stale channel with the same topic (remount, HMR) would throw on .on() after subscribe().
    supabase.getChannels().filter((c) => c.topic === `realtime:${topic}`).forEach((c) => supabase.removeChannel(c));
    let timer: number | undefined;
    const ch = supabase.channel(topic).on(
      "postgres_changes",
      { event: "*", schema: "public", table: "workspace_widgets", filter: `user_id=eq.${userId}` },
      () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => void load(), 200);
      },
    );
    ch.subscribe();
    return () => {
      window.clearTimeout(timer);
      void supabase.removeChannel(ch);
    };
  }, [userId, load]);

  const ordered = useMemo(() => orderWidgets(rows), [rows]);

  /**
   * Layout changes: shown at once, then written row by row through the layout
   * function (works for agent-made widgets too; RLS would silently match nothing
   * for them). A failure reloads the truth, so nothing stays on screen unsaved.
   */
  const applyLayout = useCallback(async (changes: LayoutChange[]): Promise<Result> => {
    if (!userId || !changes.length) return { ok: true };
    setRows((r) => applyChanges(r, changes));
    const results = await Promise.all(changes.map((c) => rpc("set_workspace_widget_layout", {
      p_id: c.id,
      p_position: c.position ?? null,
      p_size: c.size ?? null,
      p_hidden: c.hidden ?? null,
    })));
    if (results.some((r) => r.error)) { void load(); return fail("Couldn't save the layout"); }
    return { ok: true };
  }, [userId, load]);

  /** A new widget from the app: the same validator as the server, created_by 'user'. */
  const create = useCallback(async (input: unknown): Promise<Result> => {
    if (!userId) return fail("Sign in first");
    const spec = validateWidgetSpec(input);
    if (!spec.ok) return fail(spec.error);
    const { data, error } = await db.from("workspace_widgets").insert({
      user_id: userId,
      created_by: "user",
      title: spec.value.title,
      type: spec.value.type,
      source: spec.value.source,
      size: spec.value.size,
      position: nextPosition(rows),
    }).select("id").single();
    if (error || !data) return fail("Couldn't add the widget");
    void load();
    return { ok: true, id: data.id as string };
  }, [userId, rows, load]);

  /**
   * Free size (width and height), shown at once and written on release. A failed write reloads
   * the saved size, so the card goes back to what is stored.
   */
  const saveGeometry = useCallback(async (w: WidgetRow, geometry: Geometry): Promise<Result> => {
    if (!userId) return fail("Sign in first");
    setRows((r) => r.map((x) => (x.id === w.id ? { ...x, geometry } : x)));
    const { error } = await db.from("workspace_widgets").update({ geometry }).eq("id", w.id).eq("user_id", userId);
    if (error) {
      void load();
      toast.error("Couldn't save the size");
      return fail("Couldn't save the size");
    }
    return { ok: true };
  }, [userId, load]);

  /** Delete is for widgets the user made (RLS allows nothing else). */
  const remove = useCallback(async (w: WidgetRow): Promise<Result> => {
    if (!userId) return fail("Sign in first");
    if (w.created_by !== "user") return fail("An agent made this widget: hide it instead");
    setRows((r) => r.filter((x) => x.id !== w.id));
    const { error } = await db.from("workspace_widgets").delete().eq("id", w.id).eq("user_id", userId);
    if (error) { void load(); return fail("Couldn't delete the widget"); }
    return { ok: true };
  }, [userId, load]);

  return { widgets: ordered, loading, missing, applyLayout, saveGeometry, create, remove, refresh: load };
}

export type WorkspaceWidgetsApi = ReturnType<typeof useWorkspaceWidgets>;
