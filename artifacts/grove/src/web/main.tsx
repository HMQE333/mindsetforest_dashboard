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
import { backend } from "./client";
import App from "./App";
import SignIn from "./SignIn";

function Root() {
  const [user, setUser] = useState<{ email: string } | null | undefined>();
  useEffect(() => { backend.store.user().then(setUser, () => setUser(null)); }, []);
  if (user === undefined) return null;
  return user ? <App email={user.email} onSignOut={() => setUser(null)} /> : <SignIn onDone={() => backend.store.user().then(setUser)} />;
}
document.documentElement.dataset.theme = localStorage.getItem("grove.theme") ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
createRoot(document.getElementById("root")!).render(<Root />);
