import { useSyncExternalStore } from "react";

/** Chrome's own "install this app", kept until the button in Settings is pressed. */
interface Ask extends Event { prompt(): Promise<unknown> }
let ask: Ask | null = null;
const heard = new Set<() => void>(), tell = () => heard.forEach((f) => f());
export function watchInstall() {
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); ask = e as Ask; tell(); });
  window.addEventListener("appinstalled", () => { ask = null; tell(); });
}
export const installed = () => matchMedia("(display-mode: standalone)").matches;
export function useInstall(): (() => void) | null {
  const a = useSyncExternalStore((f) => { heard.add(f); return () => heard.delete(f); }, () => ask);
  return a && (() => { void a.prompt(); ask = null; tell(); });
}
