import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { cardOf, hostOf } from "../core/card";
import type { Note } from "../core/types";
import { backend } from "./client";
import { Picture } from "./Card";
import { addWords, dropShare, saveShare, type Shared } from "./shared";

const known = (): string[] => { try { return (JSON.parse(localStorage.getItem("grove.tags") ?? "[]") as string[]).slice(0, 10); } catch { return []; } };

/** What opens after "Share → Grove": it is saved at once; a tag or a few words can follow, or nothing. */
export default function Share({ shares, failed, onOpen }: { shares: Shared[]; failed: boolean; onOpen: () => void }) {
  const [notes, setNotes] = useState<Note[]>([]), [state, setState] = useState<"saving" | "saved" | "problem" | "done">("saving"), [problem, setProblem] = useState("");
  const [words, setWords] = useState(""), [tags, setTags] = useState<string[]>([]), [touched, setTouched] = useState(false), [busy, setBusy] = useState(false);
  const jobs = useRef<Promise<unknown>[]>([]), left = useRef([...shares]), running = useRef(false);

  const save = async () => {
    if (running.current) return;
    running.current = true; setState("saving"); setProblem("");
    try {
      while (left.current.length) { const { note, after } = await saveShare(left.current[0]); jobs.current.push(after); left.current.shift(); setNotes((n) => [...n, note]); }
      if (failed && !shares.length) throw new Error("The phone did not hand over what you shared. Try once more.");
      setState("saved");
    } catch (e) {
      const m = e instanceof Error ? e.message : "That did not work";
      setProblem(/fetch|network|load failed/i.test(m) || !navigator.onLine ? "No connection. It is kept on this phone and saved when you open Grove next." : m); setState("problem");
    } finally { running.current = false; }
  };
  useEffect(() => { void save(); const on = () => { if (left.current.length) void save(); }; window.addEventListener("online", on); return () => window.removeEventListener("online", on); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Back to the app it was shared from. The browser lets the page close itself only when the share opened it. */
  const close = async () => { await Promise.race([Promise.all(jobs.current), new Promise((r) => setTimeout(r, 3000))]); window.close(); };
  useEffect(() => { if (state !== "saved" || touched) return; const t = setTimeout(() => void close(), 6000); return () => clearTimeout(t); }, [state, touched]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = async () => {
    setBusy(true); setProblem("");
    try { if (words.trim() || tags.length) for (const n of notes) await addWords(n.id, words, tags); setState("done"); await close(); }
    catch (e) { setProblem(e instanceof Error ? e.message : "The words were not added"); } finally { setBusy(false); }
  };
  const undo = async () => { try { await backend.store.trash(notes.map((n) => n.id)); setNotes([]); setState("done"); window.close(); } catch (e) { setProblem(e instanceof Error ? e.message : "That did not work"); } };
  const forget = async () => { for (const s of left.current) await dropShare(s.id); onOpen(); };

  const last = notes.at(-1), c = last && cardOf(last), first = shares[0];
  return (
    <main className="signin share">
      <form onSubmit={(e) => { e.preventDefault(); void done(); }} onPointerDown={() => setTouched(true)} onFocus={() => setTouched(true)}>
        <h1 aria-live="polite">{state === "saving" ? "Saving…" : state === "problem" ? "Not saved yet" : state === "done" && !notes.length ? "Taken back" : <><Check />Saved</>}</h1>
        {c?.pictures.length ? <Picture url={c.pictures[0]} alt="" /> : <p className="what">{c ? (c.kind === "video" ? `A video from ${c.host}. AI will watch it.` : c.link && !c.text ? c.link : last!.content.slice(0, 200)) : first && (first.text || first.title || hostOf(first.url)).slice(0, 200)}</p>}
        {notes.length > 1 && <p>{notes.length} things you shared</p>}
        {problem && <p role="alert" className="problem">{problem}</p>}
        {state === "saved" && <>
          {known().length > 0 && <div className="tags">{known().map((t) => <button type="button" key={t} className="tag" aria-pressed={tags.includes(t)} onClick={() => setTags((l) => (l.includes(t) ? l.filter((x) => x !== t) : [...l, t]))}>{t}</button>)}</div>}
          <input aria-label="A few words or #tags" placeholder="A few words or #tags" value={words} onChange={(e) => setWords(e.target.value)} enterKeyHint="done" autoComplete="off" />
          <button className="solid" disabled={busy}>{busy ? "Saving…" : "Done"}</button>
          <div className="row"><button type="button" className="quiet" onClick={() => void undo()}>Undo</button><button type="button" className="quiet" onClick={onOpen}>Open Grove</button></div>
        </>}
        {state === "problem" && <><button type="button" className="solid" onClick={() => void save()}>Try again</button><div className="row"><button type="button" className="quiet" onClick={() => void forget()}>Do not save it</button><button type="button" className="quiet" onClick={onOpen}>Open Grove</button></div></>}
        {state === "done" && <><p>You can go back to your app.</p><button type="button" className="quiet" onClick={onOpen}>Open Grove</button></>}
      </form>
    </main>
  );
}
