import { useCallback, useEffect, useState } from "react";
import { endKey, makeKey, readAgents, setups, undoDid, type Did, type Key } from "./agents";
import { backend, cloudStore, MCP_URL } from "./client";
import Copy from "./Copy";

const DID: Record<string, string> = { save_note: "Saved", save_picture: "Saved a picture", add_tags: "Added tags" };
const when = (s: string) => new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** The MCP tab: let an agent in, see who is in, take back what they did. */
export default function Agents({ onOpen, refresh }: { onOpen: (id: string) => void; refresh: () => void }) {
  const [keys, setKeys] = useState<Key[] | null>(null), [did, setDid] = useState<Did[]>([]), [problem, setProblem] = useState("");
  const [name, setName] = useState(""), [save, setSave] = useState(true), [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<{ name: string; key: string } | null>(null), [way, setWay] = useState("claude"), [sure, setSure] = useState("");
  const db = cloudStore().db;
  const load = useCallback(async () => { try { const r = await readAgents(db); setKeys(r.keys); setDid(r.did); } catch (e) { setProblem(e instanceof Error ? e.message : "That did not work"); } }, [db]);
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 5000); return () => clearInterval(t); }, [load]);
  const go = async (f: () => Promise<void>) => { setBusy(true); setProblem(""); try { await f(); await load(); } catch (e) { setProblem(e instanceof Error ? e.message : "That did not work"); } setBusy(false); };

  const ways = fresh ? setups(MCP_URL, fresh.key) : [], now = ways.find((w) => w.id === way) ?? ways[0];
  const used = fresh && keys?.find((k) => fresh.key.startsWith(k.key_prefix))?.last_used_at;
  return (
    <section className="agents" aria-label="MCP">
      <h2>MCP</h2>
      <p>Let your AI agents use this board: they search it, look at the pictures and save new things here. They cannot delete or rewrite, they see nothing outside Grove, and notes that look like they hold a password are left out.</p>
      {problem && <p className="problem" role="alert">{problem}</p>}

      {fresh ? (
        <div className="fresh" role="region" aria-label="New key">
          <h3>Connect {fresh.name}</h3>
          <div className="ways" role="group" aria-label="Which agent">{ways.map((w) => <button key={w.id} aria-pressed={w.id === now.id} onClick={() => setWay(w.id)}>{w.name}</button>)}</div>
          <p>{now.how}</p>
          <Copy text={now.text} />
          <p>The key is in there. It is shown only now, so copy it before you close this.</p>
          <p role="status">{used ? "Connected: the agent has used its key." : "Waiting for the agent's first visit…"}</p>
          <button className="solid" onClick={() => setFresh(null)}>Done</button>
        </div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); const n = name.trim(); if (n) void go(async () => { setFresh({ name: n, key: await makeKey(db, n, save) }); setName(""); }); }}>
          <h3>Connect an agent</h3>
          <div className="row"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Its name, like Claude or Cursor" aria-label="Name of the agent" /><button className="solid" disabled={busy || !name.trim()}>Make a key</button></div>
          <label><input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} /> It may also save notes, pictures and tags</label>
          <p className="soft">For agents that take an address and a key. Apps where you can only sign in cannot connect yet.</p>
        </form>
      )}

      <h3>Connected</h3>
      {keys === null ? <p>Looking…</p> : !keys.length ? <p>No agent yet.</p> : (
        <ul className="did">{keys.map((k) => (
          <li key={k.id}>
            <span><b>{k.name}</b> <small>{k.scopes.includes("grove_save") ? "reads and saves" : "only reads"} · {k.last_used_at ? `last here ${when(k.last_used_at)}` : "not used yet"}</small></span>
            {sure === k.id ? <button className="quiet" disabled={busy} onClick={() => void go(async () => { await endKey(db, k.id); setSure(""); if (fresh?.key.startsWith(k.key_prefix)) setFresh(null); })}>Yes, disconnect</button> : <button className="quiet" aria-label={`Disconnect ${k.name}`} onClick={() => setSure(k.id)}>Disconnect</button>}
          </li>
        ))}</ul>
      )}

      {did.length > 0 && <>
        <h3>What agents did</h3>
        <ul className="did">{did.map((d) => (
          <li key={d.id}>
            <span>{d.status === "undone" || !d.target_id ? d.summary : <button className="name" onClick={() => onOpen(d.target_id!)}>{d.summary}</button>} <small>{DID[d.tool] ?? d.tool} · {d.agent_name} · {when(d.created_at)}</small></span>
            {d.status === "undone" ? <i>undone</i> : <button className="quiet" disabled={busy} onClick={() => void go(async () => { await undoDid(db, backend.store, d); refresh(); })}>Undo</button>}
          </li>
        ))}</ul>
      </>}
    </section>
  );
}
