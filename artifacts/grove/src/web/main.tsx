import "@fontsource/cormorant-garamond/latin-500-italic.css";
import "@fontsource/cormorant-garamond/latin-ext-500-italic.css";
import "@fontsource/cormorant-garamond/latin-600.css";
import "@fontsource/cormorant-garamond/latin-ext-600.css";
import "@fontsource/nunito-sans/latin-400.css";
import "@fontsource/nunito-sans/latin-ext-400.css";
import "@fontsource/nunito-sans/latin-700.css";
import "@fontsource/nunito-sans/latin-ext-700.css";
import "@fontsource/space-mono/latin-400.css";
import "@fontsource/space-mono/latin-ext-400.css";
import "./style.css";
import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import { backend, LANDED, LOCAL } from "./client";
import { watchInstall } from "./install";
import Share from "./Share";
import { waitingShares, type Shared } from "./shared";
import App from "./App";
import SignIn from "./SignIn";

function Root() {
  const [user, setUser] = useState<{ email: string } | null | undefined>(), [shares, setShares] = useState<Shared[] | null>(null);
  const [failed] = useState(() => new URLSearchParams(location.search).get("shared") === "failed");
  useEffect(() => {
    backend.store.user().then(setUser, () => setUser(null));
    // Also without being opened by a share: one that had no connection is still waiting here.
    if (LOCAL) setShares([]); else waitingShares().then(setShares, () => setShares([]));
    if (new URLSearchParams(location.search).has("shared")) history.replaceState(null, "", "/");
  }, []);
  const [open, setOpen] = useState(false), [fresh, setFresh] = useState(LANDED === "recovery");
  if (user === undefined || !shares) return null;
  if (!user) return <SignIn onDone={() => backend.store.user().then(setUser)} />;
  if (fresh) return <SignIn fresh onDone={() => setFresh(false)} />;
  if (!open && (shares.length || failed)) return <Share shares={shares} failed={failed} onOpen={() => setOpen(true)} />;
  return <App email={user.email} onSignOut={() => setUser(null)} />;
}
if (!LOCAL && import.meta.env.PROD && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
watchInstall();
document.documentElement.dataset.theme = localStorage.getItem("grove.theme") ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
createRoot(document.getElementById("root")!).render(<Root />);
