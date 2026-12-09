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
  { id: "missions", label: "Misje", hint: "wkrótce", live: false },
  { id: "devices", label: "Urządzenia", hint: "wkrótce: polecenia Fleet", live: false },
];

export const SCOPE_PRESETS: Record<"agent" | "device", string[]> = {
  agent: ["read", "notes", "reminders", "tasks", "questions", "sessions", "feed", "suggestions"],
  device: ["read", "tasks", "questions"],
};

/** Any logged change to these can be put back from `before`. */
export const UNDOABLE = new Set(["archive_blocks", "reminders", "tracker_entries"]);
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

export function mcpUrl(base = import.meta.env.VITE_SUPABASE_URL as string | undefined) {
  return `${(base ?? "").replace(/\/$/, "")}/functions/v1/mcp`;
}

export async function undoAgentAction(a: AgentAction): Promise<{ ok: true } | { ok: false; error: string }> {
  if (a.status !== "done") return { ok: false, error: "Już cofnięte" };
  if (!canUndo(a) || !a.target_table || !a.target_id) return { ok: false, error: "Tej zmiany nie da się cofnąć" };
  const { supabase } = await import("@/integrations/supabase/client");
  const db = supabase as unknown as { from: (t: string) => any };
  const guard = UNDO_CREATE_ONLY[a.target_table];
  if (guard) {
    const res = await db.from(a.target_table).delete().eq("id", a.target_id).eq(guard[0], guard[1]).select("id");
    if (res.error) return { ok: false, error: "Nie udało się cofnąć" };
    if (!res.data?.length) return { ok: false, error: "To już się zmieniło (przejęte, zapisane lub załatwione), zostaje jak jest" };
  } else {
    const res = a.before === null
      ? await db.from(a.target_table).delete().eq("id", a.target_id)
      : await db.from(a.target_table).upsert(a.before);
    if (res.error) return { ok: false, error: "Nie udało się cofnąć" };
  }
  await db.from("agent_actions").update({ status: "undone", undone_at: new Date().toISOString() }).eq("id", a.id);
  return { ok: true };
}
