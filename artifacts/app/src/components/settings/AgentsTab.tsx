import { useCallback, useEffect, useState } from "react";
import { Bot, Check, Copy, KeyRound, Laptop, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { AGENT_SCOPES, SCOPE_PRESETS, canUndo, mcpUrl, undoAgentAction, type AgentAction, type AgentKey } from "@/lib/agents";

const db = supabase as unknown as { from: (t: string) => any; rpc: (f: string, a: Record<string, unknown>) => any };

/**
 * Settings → Agents: keys for Grokbot, Claude and Fleet devices to reach
 * MindsetForest over MCP, and the log of what they did, each with Undo.
 */
export default function AgentsTab() {
  const { user } = useAuth();
  const [keys, setKeys] = useState<AgentKey[]>([]);
  const [actions, setActions] = useState<AgentAction[]>([]);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"agent" | "device">("agent");
  const [scopes, setScopes] = useState<string[]>(SCOPE_PRESETS.agent);
  const [fresh, setFresh] = useState<{ name: string; key: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    const [k, a] = await Promise.all([
      db.from("agent_keys").select("id,name,kind,key_prefix,scopes,created_at,last_used_at,revoked_at").order("created_at", { ascending: false }),
      db.from("agent_actions").select("id,agent_name,tool,summary,status,created_at,target_table,target_id,before,after").order("created_at", { ascending: false }).limit(50),
    ]);
    if (k.error && /agent_keys/.test(k.error.message ?? "")) { setKeys([]); return; }
    setKeys((k.data ?? []) as AgentKey[]);
    setActions((a.data ?? []) as AgentAction[]);
  }, [user]);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    const n = name.trim();
    if (!n || !scopes.length) { toast.error("Podaj nazwę i wybierz uprawnienia"); return; }
    setBusy(true);
    const { data, error } = await db.rpc("create_agent_key", { p_name: n, p_scopes: scopes, p_kind: kind });
    setBusy(false);
    if (error || !data?.[0]) { toast.error("Nie udało się utworzyć klucza"); return; }
    setFresh({ name: n, key: data[0].key });
    setName("");
    void load();
  };

  const revoke = async (k: AgentKey) => {
    const { error } = await db.from("agent_keys").update({ revoked_at: new Date().toISOString() }).eq("id", k.id);
    if (error) toast.error("Nie udało się odebrać dostępu");
    else { toast.success(`${k.name}: dostęp odebrany`); void load(); }
  };

  const undo = async (a: AgentAction) => {
    const res = await undoAgentAction(a);
    if (!res.ok) toast.error(res.error);
    else { toast.success("Cofnięte"); void load(); }
  };

  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast.success("Skopiowano"), () => toast.error("Nie udało się skopiować"));
  const active = keys.filter((k) => !k.revoked_at);

  return (
    <div className="space-y-5">
      <p className="text-xs text-muted-foreground">
        Agenci (Grokbot, Claude, urządzenia Fleet) łączą się przez MCP, każdy własnym kluczem i tylko z uprawnieniami, które tu dasz.
        Każda ich zmiana trafia do dziennika poniżej, a widżety usuniesz w Workspace.
      </p>

      <div className="rounded-xl border border-border p-3 space-y-1.5">
        <div className="text-xs font-semibold">Adres serwera MCP</div>
        <div className="flex items-center gap-2">
          <code className="flex-1 truncate rounded bg-secondary px-2 py-1 text-[11px]">{mcpUrl()}</code>
          <button onClick={() => copy(mcpUrl())} className="p-1.5 rounded hover:bg-secondary" aria-label="Kopiuj adres"><Copy className="h-3.5 w-3.5" /></button>
        </div>
        <p className="text-[11px] text-muted-foreground">Nagłówek: <code>Authorization: Bearer &lt;klucz&gt;</code></p>
      </div>

      {fresh && (
        <div className="rounded-xl border border-primary/50 bg-primary/10 p-3 space-y-2">
          <div className="text-xs font-semibold">Klucz dla „{fresh.name}”: skopiuj teraz, później nie będzie widoczny</div>
          <div className="flex items-center gap-2">
            <code className="flex-1 break-all rounded bg-background px-2 py-1 text-[11px]">{fresh.key}</code>
            <button onClick={() => copy(fresh.key)} className="p-1.5 rounded hover:bg-secondary" aria-label="Kopiuj klucz"><Copy className="h-3.5 w-3.5" /></button>
          </div>
          <button onClick={() => setFresh(null)} className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-1"><Check className="h-3 w-3" /> Zapisałem, ukryj</button>
        </div>
      )}

      <div className="rounded-xl border border-border p-3 space-y-3">
        <div className="text-xs font-semibold flex items-center gap-1.5"><KeyRound className="h-3.5 w-3.5" /> Nowy agent lub urządzenie</div>
        <div className="flex gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="np. Grokbot, Claude, Laptop"
            className="flex-1 rounded-lg bg-secondary px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-primary" />
          <select value={kind} onChange={(e) => { const k = e.target.value as "agent" | "device"; setKind(k); setScopes(SCOPE_PRESETS[k]); }}
            className="rounded-lg bg-secondary px-2 text-sm outline-none">
            <option value="agent">Agent</option>
            <option value="device">Urządzenie</option>
          </select>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {kind==="agent" && <button type="button" className="col-span-2 rounded-lg bg-purple-500/10 p-2 text-sm text-purple-300" onClick={()=>setScopes(["widgets"])}>Tylko widżety · bez dostępu do danych</button>}
          {AGENT_SCOPES.map((s) => (
            <label key={s.id} className={`flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-secondary/60 cursor-pointer ${s.live ? "" : "opacity-60"}`}>
              <input type="checkbox" className="mt-0.5" checked={scopes.includes(s.id)} disabled={kind === "device" && s.id === "read"}
                onChange={(e) => setScopes((cur) => (e.target.checked ? [...cur, s.id] : cur.filter((x) => x !== s.id)))} />
              <span><span className="text-xs font-medium">{s.label}</span><span className="block text-[11px] text-muted-foreground">{s.hint}</span></span>
            </label>
          ))}
        </div>
        <button onClick={create} disabled={busy} className="w-full rounded-lg gradient-purple py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">
          {busy ? "Tworzę…" : "Utwórz klucz"}
        </button>
      </div>

      <section className="space-y-2">
        <div className="text-xs font-semibold">Podłączeni ({active.length})</div>
        {!active.length && <p className="text-xs text-muted-foreground">Brak. Utwórz klucz i wklej go w konfiguracji agenta.</p>}
        {active.map((k) => (
          <div key={k.id} className="flex items-center gap-3 rounded-xl border border-border px-3 py-2">
            {k.kind === "device" ? <Laptop className="h-4 w-4 text-muted-foreground" /> : <Bot className="h-4 w-4 text-muted-foreground" />}
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium truncate">{k.name} <span className="text-[11px] text-muted-foreground font-normal">{k.key_prefix}…</span></div>
              <div className="text-[11px] text-muted-foreground truncate">
                {k.scopes.join(", ")} · {k.last_used_at ? `ostatnio ${new Date(k.last_used_at).toLocaleString("pl-PL")}` : "jeszcze nie użyty"}
              </div>
            </div>
            <button onClick={() => revoke(k)} className="p-1.5 rounded hover:bg-destructive/20 text-muted-foreground hover:text-destructive" title="Odbierz dostęp"><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <div className="text-xs font-semibold">Co zrobili agenci</div>
        {!actions.length && <p className="text-xs text-muted-foreground">Na razie nic.</p>}
        {actions.map((a) => (
          <div key={a.id} className={`flex items-center gap-3 rounded-lg px-3 py-1.5 ${a.status === "undone" ? "opacity-50" : ""}`}>
            <div className="min-w-0 flex-1">
              <div className={`text-xs truncate ${a.status === "undone" ? "line-through" : ""}`}>{a.summary || a.tool}</div>
              <div className="text-[11px] text-muted-foreground">{a.agent_name} · {a.tool} · {new Date(a.created_at).toLocaleString("pl-PL")}</div>
            </div>
            {canUndo(a) && (
              <button onClick={() => undo(a)} className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"><RotateCcw className="h-3 w-3" /> Cofnij</button>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
