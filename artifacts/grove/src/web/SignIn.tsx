import { useState, type FormEvent } from "react";
import { backend } from "./client";

export default function SignIn({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  const go = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setProblem("");
    try { await backend.store.signIn(String(f.get("email")).trim(), String(f.get("password"))); onDone(); }
    catch (x) { setProblem(x instanceof Error ? x.message : "That did not work"); }
    finally { setBusy(false); }
  };
  return (
    <main className="signin">
      <form onSubmit={go}>
        <h1>Open my grove…</h1>
        <p>Use your MindsetForest account.</p>
        <label>Email<input name="email" type="email" autoComplete="username" required autoFocus /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        {problem && <p role="alert" className="problem">{problem}</p>}
        <button className="solid" disabled={busy}>{busy ? "Opening…" : "Sign in"}</button>
      </form>
    </main>
  );
}
