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

export const AGENT_SCOPES: { id: string; label: string; hint: string }[] = [
  { id: "read", label: "Czytanie", hint: "notatki, przypomnienia, Stats, kontekst" },
  { id: "notes", label: "Notatki", hint: "dodawanie i dopisywanie w Archive" },
  { id: "reminders", label: "Przypomnienia", hint: "tworzenie przypomnień" },
  { id: "metrics", label: "Stats", hint: "wpisy w metrykach (bez XP)" },
  { id: "missions", label: "Misje", hint: "wkrótce" },
  { id: "feed", label: "Feed", hint: "wkrótce" },
  { id: "sessions", label: "Rozmowy AI", hint: "wkrótce: raporty z sesji" },
  { id: "devices", label: "Urządzenia", hint: "wkrótce: polecenia Fleet" },
];

export const SCOPE_PRESETS: Record<"agent" | "device", string[]> = {
  agent: ["read", "notes", "reminders"],
  device: ["read"],
};

const UNDOABLE = new Set(["archive_blocks", "reminders", "tracker_entries"]);

export function mcpUrl(base = import.meta.env.VITE_SUPABASE_URL as string | undefined) {
  return `${(base ?? "").replace(/\/$/, "")}/functions/v1/mcp`;
}

export async function undoAgentAction(a: AgentAction): Promise<{ ok: true } | { ok: false; error: string }> {
  if (a.status !== "done") return { ok: false, error: "Już cofnięte" };
  if (!a.target_table || !UNDOABLE.has(a.target_table) || !a.target_id) return { ok: false, error: "Tej zmiany nie da się cofnąć" };
  const { supabase } = await import("@/integrations/supabase/client");
  const db = supabase as unknown as { from: (t: string) => any };
  const res = a.before === null
    ? await db.from(a.target_table).delete().eq("id", a.target_id)
    : await db.from(a.target_table).upsert(a.before);
  if (res.error) return { ok: false, error: "Nie udało się cofnąć" };
  await db.from("agent_actions").update({ status: "undone", undone_at: new Date().toISOString() }).eq("id", a.id);
  return { ok: true };
}
