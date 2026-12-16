/**
 * Agents over MCP: scopes, the server address and the app-side Undo. The
 * server (supabase/functions/mcp) logs every write with the row before and
 * after; undoing here applies the same rule with the user's own session.
 */
export interface AgentKey {
  id: string; name: string; kind: "agent" | "device"; key_prefix: string; scopes: string[];
  created_at: string; last_used_at: string | null; revoked_at: string | null;
}
export interface AgentAction {
  id: string; agent_name: string; tool: string; summary: string; status: string; created_at: string;
  target_table: string | null; target_id: string | null; before: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}

/** Every scope create_agent_key accepts. `live` = the MCP server has tools for it today. */
export const AGENT_SCOPES: { id: string; label: string; hint: string; live: boolean }[] = [
  { id: "read", label: "Czytanie", hint: "notatki, smart notatki, przypomnienia, Stats, kontekst, stan pulpitu", live: true },
  { id: "notes", label: "Notatki", hint: "dodawanie i dopisywanie w Archive", live: true },
  { id: "reminders", label: "Przypomnienia", hint: "tworzenie przypomnień", live: true },
  { id: "metrics", label: "Stats", hint: "wpisy w metrykach (bez XP)", live: true },
  { id: "tasks", label: "Zadania", hint: "kolejka zadań: zlecanie, przejmowanie, wyniki", live: true },
  { id: "questions", label: "Pytania", hint: "pytania do Ciebie; odpowiadasz tylko Ty", live: true },
  { id: "sessions", label: "Rozmowy AI", hint: "raporty z sesji i co czeka na Ciebie", live: true },
  { id: "feed", label: "Feed", hint: "znaleziska w My Feed", live: true },
  { id: "suggestions", label: "Następne kroki", hint: "propozycje kroków w projektach", live: true },
  { id: "widgets", label: "Widgety", hint: "widgety w Workspace (listy, liczniki, tabele, linki); zmieniasz tylko swoje", live: true },
  { id: "missions", label: "Misje", hint: "wkrótce", live: false },
  { id: "devices", label: "Urządzenia", hint: "wkrótce: polecenia Fleet", live: false },
];

export const SCOPE_PRESETS: Record<"agent" | "device", string[]> = {
  agent: ["read", "notes", "reminders", "tasks", "questions", "sessions", "feed", "suggestions", "widgets"],
  device: ["read", "tasks", "questions"],
};

/** Any logged change to these can be put back from `before`. */
export const UNDOABLE = new Set(["archive_blocks", "reminders", "tracker_entries", "workspace_widgets"]);
/**
 * Here only a creation can be undone, and only while the row is untouched
 * (column = value). Mirrors UNDO_CREATE_ONLY in supabase/functions/mcp.
 */
export const UNDO_CREATE_ONLY: Record<string, [column: string, value: string]> = {
  agent_tasks: ["status", "queued"],
  feed_items: ["status", "new"],
  next_actions: ["status", "open"],
};

/** Whether the log entry offers Undo at all. The row may still have moved on. */
export function canUndo(a: Pick<AgentAction, "status" | "target_table" | "target_id" | "before">): boolean {
  if (a.status !== "done" || !a.target_table || !a.target_id) return false;
  if (UNDOABLE.has(a.target_table)) return true;
  return a.target_table in UNDO_CREATE_ONLY && a.before === null;
}

/** A logged row without its smart-note setup, so a restore never writes `smart`. */
export function omitSmart(row: Record<string, unknown>): Record<string, unknown> {
  const { smart: _smart, ...rest } = row;
  return rest;
}

export function mcpUrl(base = import.meta.env.VITE_SUPABASE_URL as string | undefined) {
  return `${(base ?? "").replace(/\/$/, "")}/functions/v1/mcp`;
}

/**
 * The fields an action changed, with the values to put back (updated_at left
 * out). Undo writes only these, so a column the action never touched (a note's
 * `smart`, a title edited since) is never overwritten. Mirrors undoPatch in
 * supabase/functions/mcp/index.ts.
 */
export function undoPatch(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const k of Object.keys(before)) {
    if (k === "updated_at" || !(k in after)) continue;
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) patch[k] = before[k];
  }
  return patch;
}

export async function undoAgentAction(a: AgentAction): Promise<{ ok: true } | { ok: false; error: string }> {
  if (a.status !== "done") return { ok: false, error: "Już cofnięte" };
  if (!canUndo(a) || !a.target_table || !a.target_id) return { ok: false, error: "Tej zmiany nie da się cofnąć" };
  const { supabase } = await import("@/integrations/supabase/client");
  const db = supabase as unknown as { from: (t: string) => any; rpc: (fn: string, args: Record<string, unknown>) => any };
  if (a.target_table === "workspace_widgets") {
    // Agent-made widgets are not writable under RLS by the owner, so the undo runs in
    // undo_widget_action (owner-checked, SECURITY DEFINER). It also marks the action undone.
    const res = await db.rpc("undo_widget_action", { p_action_id: a.id });
    if (res.error) {
      const msg = String(res.error.message ?? "");
      if (/changed|no longer exists/.test(msg)) return { ok: false, error: "Widget zmienił się od dodania albo już go nie ma, zostaje jak jest" };
      return { ok: false, error: "Nie udało się cofnąć" };
    }
    return { ok: true };
  }
  const guard = UNDO_CREATE_ONLY[a.target_table];
  if (guard) {
    const res = await db.from(a.target_table).delete().eq("id", a.target_id).eq(guard[0], guard[1]).select("id");
    if (res.error) return { ok: false, error: "Nie udało się cofnąć" };
    if (!res.data?.length) return { ok: false, error: "To już się zmieniło (przejęte, zapisane lub załatwione), zostaje jak jest" };
  } else {
    const isNote = a.target_table === "archive_blocks";
    if (a.before === null) {
      // A note made smart since keeps its setup: undoing the agent's creation must not delete it.
      let del = db.from(a.target_table).delete().eq("id", a.target_id);
      if (isNote) del = del.is("smart", null);
      const res = await del.select("id");
      if (res.error) return { ok: false, error: "Nie udało się cofnąć" };
      if (isNote && !res.data?.length) {
        const still = await db.from(a.target_table).select("id").eq("id", a.target_id).maybeSingle();
        if (still.data) return { ok: false, error: "To jest teraz smart notatka, zostaje jak jest" };
      }
    } else {
      // Write back only the fields the action changed, and only if nobody changed them since.
      if (!a.after) return { ok: false, error: "Tej zmiany nie da się cofnąć" };
      const after = a.after;
      const patch = omitSmart(undoPatch(a.before, after));
      const keys = Object.keys(patch);
      if (keys.length) {
        const cur = await db.from(a.target_table).select(keys.join(",")).eq("id", a.target_id).maybeSingle();
        if (cur.error) return { ok: false, error: "Nie udało się cofnąć" };
        if (!cur.data) return { ok: false, error: "Ten wpis już nie istnieje" };
        if (keys.some((k) => JSON.stringify(cur.data[k]) !== JSON.stringify(after[k]))) {
          return { ok: false, error: "Wpis zmienił się od tego czasu, więc nie da się tego cofnąć" };
        }
        const res = await db.from(a.target_table)
          .update({ ...patch, ...("updated_at" in after ? { updated_at: new Date().toISOString() } : {}) })
          .eq("id", a.target_id);
        if (res.error) return { ok: false, error: "Nie udało się cofnąć" };
      }
    }
  }
  await db.from("agent_actions").update({ status: "undone", undone_at: new Date().toISOString() }).eq("id", a.id);
  return { ok: true };
}
