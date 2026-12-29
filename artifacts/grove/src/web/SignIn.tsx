import { useState, type FormEvent } from "react";
import { MIN_PASSWORD } from "../core/cloud";
import { backend, cloudStore, LANDED, LOCAL } from "./client";

/** The four forms of Supabase's own password block (supabase.com/ui, password-based-auth-react), in Grove's clothes. */
type Form = "in" | "up" | "forgot" | "new";
const TEXT: Record<Form, { title: string; button: string; busy: string }> = {
  in: { title: "Open my grove…", button: "Sign in", busy: "Opening…" },
  up: { title: "Plant my grove…", button: "Create account", busy: "Planting…" },
  forgot: { title: "Forgot it?", button: "Send me a link", busy: "Sending…" },
  new: { title: "A new password…", button: "Save password", busy: "Saving…" },
};

export default function SignIn({ onDone, fresh = false }: { onDone: () => void; fresh?: boolean }) {
  const [form, setForm] = useState<Form>(fresh ? "new" : LANDED === "expired" ? "forgot" : "in");
  const [busy, setBusy] = useState(false), [sent, setSent] = useState("");
  const [problem, setProblem] = useState(LANDED === "expired" && !fresh ? "That link is too old or was already used. Try to sign in, or ask for a new link." : "");
  const show = (f: Form) => { setForm(f); setProblem(""); setSent(""); };
  const go = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget), email = String(f.get("email") ?? "").trim(), password = String(f.get("password") ?? "");
    setBusy(true); setProblem("");
    try {
      if (form === "in") { await backend.store.signIn(email, password); onDone(); }
      else if (form === "up") { if (await cloudStore().signUp(email, password, location.origin)) onDone(); else setSent(`We sent a link to ${email}. Open it to finish, then your grove opens by itself.`); }
      else if (form === "forgot") { await cloudStore().forgot(email, location.origin); setSent(`If ${email} has a grove, a link to choose a new password is on its way.`); }
      else { await cloudStore().newPassword(password); onDone(); }
    } catch (x) { setProblem(x instanceof Error ? x.message : "That did not work"); }
    finally { setBusy(false); }
  };
  const t = TEXT[form], fills = form === "up" || form === "new";
  return (
    <main className="signin">
      {sent ? <form onSubmit={(e) => e.preventDefault()}>
        <h1>Check your email</h1>
        <p role="status">{sent}</p>
        <p>Nothing there after a few minutes? Look in spam.</p>
        <div className="ways"><button type="button" className="quiet" onClick={() => show("in")}>Back to sign in</button></div>
      </form> : <form key={form} onSubmit={go}>
        <h1>{t.title}</h1>
        {form === "up" && <p>Everything you save, in one place.</p>}
        {form === "forgot" && <p>We send a link to choose a new password.</p>}
        {form !== "new" && <label>Email<input name="email" type="email" autoComplete="username" required autoFocus /></label>}
        {form !== "forgot" && <label>{form === "new" ? "New password" : "Password"}
          <input name="password" type="password" autoComplete={fills ? "new-password" : "current-password"} minLength={fills ? MIN_PASSWORD : undefined} required autoFocus={form === "new"} />
          {fills && <small>At least {MIN_PASSWORD} characters.</small>}
        </label>}
        {problem && <p role="alert" className="problem">{problem}</p>}
        <button className="solid" disabled={busy}>{busy ? t.busy : t.button}</button>
        {!LOCAL && form !== "new" && <div className="ways">
          {form === "in" ? <><button type="button" className="quiet" onClick={() => show("up")}>Create an account</button><button type="button" className="quiet" onClick={() => show("forgot")}>Forgot password?</button></>
            : <button type="button" className="quiet" onClick={() => show("in")}>I have an account</button>}
        </div>}
      </form>}
    </main>
  );
}
