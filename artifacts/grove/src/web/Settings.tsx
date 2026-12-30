import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import { cardOf } from "../core/card";
import type { Index } from "../core/find";
import type { Note } from "../core/types";
import type { Videos } from "./videos";
import Copy from "./Copy";
import { installed, useInstall } from "./install";
import { backend, forgetPictures, local, LOCAL, lookAt } from "./client";

interface Status { notes: number; waiting: number; pictures: number; here: number; seen: number; online: boolean; eye: "off" | "installing" | "on" | "failed"; eyeProblem: string }
interface Agents { port: number; token: string; command: string; script: string; home: string; actions: { id: number; at: string; tool: string; summary: string; undone: number }[] }
const DID: Record<string, string> = { save_note: "Saved a note", save_picture: "Saved a picture", add_tags: "Added tags" };

export default function Settings({ videos, email, notes, ix, onClose, onSignOut, refresh }: { videos: Videos; email: string; notes: Note[]; ix: Index; onClose: () => void; onSignOut: () => void; refresh: () => void }) {
  const [st, setSt] = useState<Status | null>(null), [ag, setAg] = useState<Agents | null>(null), [problem, setProblem] = useState(""), [left, setLeft] = useState<number | null>(null);
  const load = useCallback(() => { if (LOCAL) { void local<Status>("status").then(setSt, () => undefined); void local<Agents>("agents").then(setAg, () => undefined); } }, []);
  useEffect(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, [load]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k); }, [onClose]);
  const install = useInstall();
  const unread = notes.flatMap((n) => (cardOf(n).video ? [] : cardOf(n).pictures).filter((u) => u.startsWith("https://") && !ix.metaByUrl.has(u)).map((u) => [n.id, u] as const));
  const unseen = notes.filter((n) => { const v = cardOf(n).video; return v && !v.read && !n.waiting && !videos.busy.has(n.id); }).map((n) => n.id);
  const failed = unseen.filter((id) => videos.states.get(id)?.state === "failed"), fresh = unseen.filter((id) => !failed.includes(id));
  const readAll = async () => {
    const todo = [...unread]; let bad = 0; setLeft(todo.length);
    await Promise.all([0, 1].map(async () => { for (let x = todo.shift(); x; x = todo.shift()) { if (!(await lookAt(...x).catch(() => null))) bad++; setLeft(todo.length); } }));
    setLeft(null); refresh(); setProblem(bad ? `${bad} could not be read` : "");
  };
  const out = async () => { try { await backend.store.signOut(); forgetPictures(); onSignOut(); } catch (e) { setProblem(e instanceof Error ? e.message : "That did not work"); } };
  const q = (s: string) => (/\s/.test(s) ? `"${s}"` : s);
  return (
    <div className="veil" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Settings">
        <div className="bar"><h2>Settings</h2><button aria-label="Close" onClick={onClose}><X /></button></div>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!LOCAL && <>
          <h3>Save from your phone</h3>
          {installed() ? <p>Grove is installed. In any app choose Share, then Grove: links, text and pictures are saved at once.</p>
            : <><p>On Android install Grove once; then it is in the Share menu of every app, for links, text and pictures.{!install && " In Chrome open the ⋮ menu, then Add to Home screen, then Install."}</p>{install && <button className="solid" onClick={install}>Install Grove</button>}</>}
          {matchMedia("(hover: hover)").matches && <>
            <h3>Save from Chrome</h3>
            <p>One click or Alt+G saves the page you are on. Alt+N opens a quick note, and a right-click saves a picture, a link or selected text.</p>
            <a className="solid" href="/save-to-grove.zip" download>Download the extension</a>
            <ol>
              <li>Unpack the file into a folder that stays where it is.</li>
              <li>Open this address in Chrome and turn on Developer mode, top right:<Copy text="chrome://extensions" /></li>
              <li>Press Load unpacked and choose the save-to-grove folder.</li>
              <li>Sign in on the page that opens.</li>
            </ol>
            <p>To update, unpack the new file over the old folder and press the round arrow on the extension there.</p>
          </>}
        </>}
        {LOCAL && ag && <>
          <h3>Agents</h3>
          <p>Your agents can search this board, look at the pictures, use them in their work and save new things. These tools cannot delete or rewrite, and they leave out notes that look like they hold a password. An agent you let run commands on this computer can still open the files of the copy.</p>
          <p>Claude Code, once, in a terminal:</p>
          <Copy text={`claude mcp add grove --scope user -- ${q(ag.command)} ${q(ag.script)} mcp`} />
          <p>Any other agent (Codex, Cursor, Claude Desktop):</p>
          <Copy text={JSON.stringify({ mcpServers: { grove: { command: ag.command, args: [ag.script, "mcp"] } } })} />
          {ag.actions.length > 0 && <><h3>What agents did</h3><ul className="did">{ag.actions.slice(0, 12).map((a) => <li key={a.id}><span>{DID[a.tool] ?? a.tool}: {a.summary}</span>{a.undone ? <i>undone</i> : <button className="quiet" onClick={() => void local("undo", { id: a.id }).then(() => { load(); refresh(); }, (e: Error) => setProblem(e.message))}>Undo</button>}</li>)}</ul></>}
        </>}
        <h3>Pictures</h3>
        <p>{unread.length ? `AI has not read ${unread.length} of your pictures yet, so words and colours cannot find them.` : "AI has read every picture that has an address."}</p>
        {(unread.length > 0 || left !== null) && <button className="solid" disabled={left !== null} onClick={() => void readAll()}>{left !== null ? `${left} left…` : `Read ${unread.length} pictures`}</button>}
        <h3>Videos</h3>
        <p>{fresh.length ? `AI has not watched ${fresh.length} of your saved videos yet. It downloads them (YouTube it watches where it is), then writes the points, what can be seen and every word said into the note. A reel costs about 1 cent, a quarter of an hour about 10.` : videos.busy.size ? "AI is watching. Keep the board open until it is through." : "New videos you save here are watched by AI on their own."}</p>
        {videos.busy.size > 0 && <p role="status">{videos.busy.size} left…</p>}
        {fresh.length > 0 && <button className="solid" onClick={() => videos.watch(fresh)}>{`Watch ${fresh.length} ${fresh.length > 1 ? "videos" : "video"}`}</button>}
        {failed.length > 0 && <p>{failed.length} could not be watched; the card says why. <button className="quiet" onClick={() => videos.watch(failed)}>Try again</button></p>}
        {LOCAL && st && <>
          <h3>This computer</h3>
          <p>{st.notes} notes and {st.here} of {st.pictures} pictures are in {ag?.home}{st.online ? "." : ". No connection right now; you see the copy."}{st.waiting ? ` ${st.waiting} waiting to be sent.` : ""}</p>
          <h3>Own picture AI</h3>
          {st.eye === "on" ? <p>On. It has looked at {st.seen} of {st.here} pictures. Private screenshots are read only here.</p>
            : st.eye === "installing" ? <p role="status">Downloading, about 900 MB. You can keep using the board.</p>
            : <><p>Finds pictures by how they look, also private screenshots, in Polish and English, without sending them anywhere. Downloads about 900 MB once.</p>{st.eye === "failed" && <p className="problem">It did not install: {st.eyeProblem}</p>}<button className="solid" onClick={() => void local("eye").then(load)}>Turn on</button></>}
        </>}
        <h3>Account</h3>
        <p>{email}</p>
        <button className="quiet" onClick={() => void out()}>{LOCAL ? "Sign out and remove the copy from this computer" : "Sign out"}</button>
      </div>
    </div>
  );
}
