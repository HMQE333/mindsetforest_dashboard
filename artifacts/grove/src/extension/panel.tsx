import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Check, X } from "lucide-react";
import { ask, type Outcome, type Status } from "./say";

const FRAMED = window.top !== window, GROVE = "https://grove-khaki-kappa.vercel.app";
const close = () => (FRAMED ? void ask({ do: "close" }).catch(() => undefined) : window.close());
const said = (e: unknown) => (e instanceof Error ? e.message : "That did not work");
const Shut = () => <button className="x" aria-label="Close" onClick={close}><X /></button>;

/** Saved already; a tag or a few words can follow, or nothing. */
function Saved({ id, first }: { id: string; first?: Promise<Outcome> }) {
  const [r, setR] = useState<Outcome | null>(null), [problem, setProblem] = useState(""), [words, setWords] = useState(""), [on, setOn] = useState<string[]>([]);
  const [stay, setStay] = useState(false), [busy, setBusy] = useState(false), [gone, setGone] = useState("");
  const get = (p: Promise<Outcome>) => { setR(null); p.then(setR, (e) => setR({ state: "problem", problem: said(e), lost: true, what: { title: "", host: "", picture: "", video: false }, tags: [] })); };
  useEffect(() => get(first ?? ask<Outcome>({ do: "wait", id })), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const ends = gone || (r?.state === "saved" && !stay) || r?.state === "waiting";
  useEffect(() => { if (!ends) return; const t = setTimeout(close, gone ? 900 : r?.state === "waiting" ? 6000 : 4000); return () => clearTimeout(t); }, [ends, gone, r]);
  // Signing in happens in its own tab; here it only has to be noticed.
  useEffect(() => {
    if (r?.state !== "signin") return;
    const look = (c: Record<string, unknown>) => { if (c["grove-auth"]) get(ask<Outcome>({ do: "retry", id }).catch(() => ({ ...r, state: "saved" as const }))); };
    chrome.storage.local.onChanged.addListener(look);
    return () => chrome.storage.local.onChanged.removeListener(look);
  }, [r, id]);
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!words.trim() && !on.length) return close();
    setBusy(true); setProblem("");
    try { await ask({ do: "words", id, words, tags: on }); setGone("Added"); } catch (x) { setProblem(said(x)); } finally { setBusy(false); }
  };
  const act = async (m: Parameters<typeof ask>[0], then: string) => { try { await ask(m); setGone(then); } catch (x) { setProblem(said(x)); } };
  const head = gone || (!r ? "Saving…" : r.state === "saved" ? (r.again ? "Already saved" : "Saved") : r.state === "waiting" ? "Saved for later" : "Not saved yet");
  return (
    <form className="saved" onSubmit={(e) => void add(e)} onPointerEnter={() => setStay(true)} onPointerLeave={() => { if (!words && !on.length && !document.hasFocus()) setStay(false); }} onFocus={() => setStay(true)}>
      <Shut />
      <div className="top">{r?.what.picture && <img src={r.what.picture} alt="" />}<div>
        <h1 aria-live="polite">{(gone || r?.state === "saved") && <Check />}{head}</h1>
        {!gone && r && <p className="what">{r.state === "waiting" ? "No connection. It is kept in Chrome and sent by itself later." : r.state === "signin" ? "Sign in once; it is kept until then." : r.state === "problem" ? r.problem : r.what.video ? "AI will watch this video" : r.what.title || r.what.host}</p>}
      </div></div>
      {problem && <p role="alert" className="problem">{problem}</p>}
      {!gone && r?.state === "saved" && <>
        {r.tags.length > 0 && <div className="tags">{r.tags.map((t) => <button type="button" key={t} aria-pressed={on.includes(t)} onClick={() => setOn((l) => (l.includes(t) ? l.filter((x) => x !== t) : [...l, t]))}>{t}</button>)}</div>}
        <input aria-label="A few words or #tags" placeholder="A few words or #tags" value={words} onChange={(e) => setWords(e.target.value)} autoComplete="off" />
        <div className="row"><span>{!r.again && <button type="button" className="quiet" onClick={() => void act({ do: "undo", id }, "Taken back")}>Undo</button>}<button type="button" className="quiet" onClick={() => void ask({ do: "open", what: "note" })}>Quick note</button></span>
          {(words.trim() || on.length > 0) && <button className="solid" disabled={busy}>{busy ? "Adding…" : "Add"}</button>}</div>
      </>}
      {!gone && r?.state === "signin" && <button type="button" className="solid" onClick={() => void ask({ do: "open", what: "home" })}>Sign in</button>}
      {!gone && r?.state === "problem" && !r.lost && <div className="row"><button type="button" className="quiet" onClick={() => void act({ do: "forget", id }, "Left out")}>Do not save it</button><button type="button" className="solid" onClick={() => get(ask<Outcome>({ do: "retry", id }))}>Try again</button></div>}
    </form>
  );
}

const read = (f: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(r.error); r.readAsDataURL(f); });
function QuickNote() {
  const [text, setText] = useState(""), [pics, setPics] = useState<string[]>([]), [sent, setSent] = useState<{ id: string; first: Promise<Outcome> } | null>(null), box = useRef<HTMLTextAreaElement>(null), typed = useRef(false);
  // A half-written note is still there when the panel was closed by mistake.
  useEffect(() => { box.current?.focus(); void chrome.storage.local.get("draft").then((d) => { if (!typed.current && d.draft) setText(String(d.draft)); }); }, []);
  // In a page Chrome lets the box have the keyboard only once the frame has it.
  useEffect(() => { const on = () => { if (document.activeElement === document.body) box.current?.focus(); }; window.addEventListener("focus", on); return () => window.removeEventListener("focus", on); }, []);
  const write = (t: string) => { typed.current = true; setText(t); void chrome.storage.local.set({ draft: t }); };
  const take = async (l: FileList) => { const p = await Promise.all([...l].filter((f) => f.type.startsWith("image/")).map(read)); setPics((o) => [...o, ...p]); };
  const save = () => {
    if (!text.trim() && !pics.length) return;
    const id = crypto.randomUUID(), first = ask<Outcome>({ do: "note", id, text, pictures: pics });
    // The draft goes only once the worker has the note.
    first.then(() => chrome.storage.local.remove("draft"), () => undefined);
    setSent({ id, first });
  };
  if (sent) return <Saved id={sent.id} first={sent.first} />;
  return (
    <form className="note" onSubmit={(e) => { e.preventDefault(); save(); }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void take(e.dataTransfer.files); } }}>
      <Shut />
      <label htmlFor="t">Quick note</label>
      <textarea id="t" ref={box} value={text} placeholder="Write, or paste a picture. #tags work." onChange={(e) => write(e.target.value)} onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); void take(e.clipboardData.files); } }} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } }} />
      {pics.length > 0 && <div className="pics">{pics.map((p, i) => <button type="button" key={i} title="Leave this picture out" onClick={() => setPics((l) => l.filter((_, k) => k !== i))}><img src={p} alt={`Picture ${i + 1}`} /></button>)}</div>}
      <div className="row"><kbd>Ctrl + Enter</kbd><button className="solid" disabled={!text.trim() && !pics.length}>Save</button></div>
    </form>
  );
}

function Home() {
  const [s, setS] = useState<Status | null>(null), [problem, setProblem] = useState(""), [busy, setBusy] = useState(false), [keys, setKeys] = useState<Record<string, string>>({});
  const load = () => ask<Status>({ do: "status" }).then(setS, (e) => setProblem(said(e)));
  useEffect(() => { void load(); void chrome.commands.getAll().then((l) => setKeys(Object.fromEntries(l.map((c) => [c.name ?? "", c.shortcut ?? ""])))); }, []);
  const go = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setProblem("");
    try { await ask({ do: "signin", email: String(f.get("email")).trim(), password: String(f.get("password")) }); await load(); } catch (x) { setProblem(said(x)); } finally { setBusy(false); }
  };
  const run = (p: Promise<unknown>) => void p.then(load, (e) => setProblem(said(e)));
  const key = (n: string): ReactNode => (keys[n] ? <kbd>{keys[n]}</kbd> : <button className="quiet" onClick={() => void chrome.tabs.create({ url: "chrome://extensions/shortcuts" })}>set a shortcut</button>);
  if (!s) return <main>{problem && <p role="alert" className="problem">{problem}</p>}</main>;
  return (
    <main>
      <h1>{s.email ? "Ready to save" : "Save to my grove…"}</h1>
      {problem && <p role="alert" className="problem">{problem}</p>}
      {!s.email && <form onSubmit={(e) => void go(e)}>
        <p>Use your Grove account.</p>
        <label>Email<input name="email" type="email" autoComplete="username" required autoFocus /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        <button className="solid" disabled={busy}>{busy ? "Opening…" : "Sign in"}</button>
        <a className="quiet" href={GROVE} target="_blank" rel="noopener noreferrer">Create an account or a new password</a>
      </form>}
      {s.waiting.length > 0 && <section><h2>Not in Grove yet</h2><ul>{s.waiting.map((w) => <li key={w.id}><span>{w.title.slice(0, 80)}<small>{w.problem}</small></span><button className="quiet" onClick={() => run(ask({ do: "retry", id: w.id }))}>Try again</button><button className="quiet" onClick={() => run(ask({ do: "forget", id: w.id }))}>Do not save</button></li>)}</ul></section>}
      {s.email && <>
        <dl>
          <dt>This page</dt><dd>Click the Grove icon, or {key("_execute_action")}</dd>
          <dt>Quick note</dt><dd>{key("note")}, or right-click the icon</dd>
          <dt>Picture, link, text</dt><dd>Right-click it</dd>
        </dl>
        <p>Pin the icon: the puzzle piece at the top of Chrome, then the pin next to Save to Grove.</p>
        <div className="row"><a className="solid" href={GROVE} target="_blank" rel="noopener noreferrer">Open Grove</a><button className="quiet" title={s.email} onClick={() => run(ask({ do: "signout" }))}>Sign out</button></div>
      </>}
    </main>
  );
}

const what = location.hash.slice(1), root = document.getElementById("root")!;
document.body.className = what ? "panel" : "home";
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && what) close(); });
if (FRAMED) new ResizeObserver(() => void ask({ do: "size", height: root.getBoundingClientRect().height }).catch(() => undefined)).observe(root);
createRoot(root).render(!what ? <Home /> : what === "note" ? <QuickNote /> : <Saved id={what} />);
