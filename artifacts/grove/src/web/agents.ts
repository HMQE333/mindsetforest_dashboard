import type { SupabaseClient } from "@supabase/supabase-js";
import type { Store } from "../core/types";

/** Grove's own keys for agents, and what the agents did with them. A key opens this board and nothing else. */
export interface Key { id: string; name: string; key_prefix: string; scopes: string[]; created_at: string; last_used_at: string | null; revoked_at: string | null }
export interface Did { id: string; agent_name: string; tool: string; summary: string; status: string; created_at: string; target_id: string | null; before: { tags?: string[] } | null; after: { tags?: string[] } | null }

const check = (e: { message?: string } | null) => { if (e) throw new Error(e.message || "The database did not answer"); };

export async function readAgents(db: SupabaseClient): Promise<{ keys: Key[]; did: Did[] }> {
  const k = await db.from("agent_keys").select("id,name,key_prefix,scopes,created_at,last_used_at,revoked_at").order("created_at", { ascending: false });
  check(k.error);
  const all = ((k.data ?? []) as Key[]).filter((x) => x.scopes.includes("grove"));
  if (!all.length) return { keys: [], did: [] };
  const d = await db.from("agent_actions").select("id,agent_name,tool,summary,status,created_at,target_id,before,after").in("agent_key_id", all.map((x) => x.id)).order("created_at", { ascending: false }).limit(30);
  check(d.error);
  return { keys: all.filter((x) => !x.revoked_at), did: (d.data ?? []) as Did[] };
}
/** The key comes back once; the database keeps only its fingerprint. */
export async function makeKey(db: SupabaseClient, name: string, save: boolean): Promise<string> {
  const { data, error } = await db.rpc("create_agent_key", { p_name: name, p_scopes: save ? ["grove", "grove_save"] : ["grove"], p_kind: "agent" });
  check(error);
  const key = (data as { key: string }[] | null)?.[0]?.key;
  if (!key) throw new Error("The key was not made");
  return key;
}
export async function endKey(db: SupabaseClient, id: string) { check((await db.from("agent_keys").update({ revoked_at: new Date().toISOString() }).eq("id", id)).error); }

/** A saved note goes to the trash (7 days); tags that were added come off, whatever else changed since. */
export async function undoDid(db: SupabaseClient, store: Store, d: Did) {
  const note = (await store.notes()).find((n) => n.id === d.target_id);
  if (note && !d.before) await store.trash([note.id]);
  else if (note && d.before) {
    const added = (d.after?.tags ?? []).filter((t) => !d.before!.tags?.includes(t));
    await store.update(note.id, { tags: note.tags.filter((t) => !added.includes(t)) });
  }
  check((await db.from("agent_actions").update({ status: "undone", undone_at: new Date().toISOString() }).eq("id", d.id)).error);
}

/** Ready to paste, for the ways agents take a server. */
export const setups = (url: string, key: string) => [
  { id: "claude", name: "Claude Code", how: "Once, in a terminal:", text: `claude mcp add --transport http --scope user grove ${url} --header "Authorization: Bearer ${key}"` },
  { id: "cursor", name: "Cursor", how: "In the file .cursor/mcp.json in your home folder:", text: JSON.stringify({ mcpServers: { grove: { url, headers: { Authorization: `Bearer ${key}` } } } }, null, 2) },
  { id: "other", name: "Other", how: "Any agent that takes a remote MCP server (Streamable HTTP) with a header. The address, then the header:", text: `${url}\nAuthorization: Bearer ${key}` },
];
