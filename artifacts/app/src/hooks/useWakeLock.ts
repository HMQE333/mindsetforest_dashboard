import { useEffect, useState } from "react";

/**
 * Keeps the screen on while `active` (cooking: hands in the pan, phone on the counter).
 * The browser lets go of the lock when the page is hidden (another app, a locked phone),
 * so it is asked for again when the page comes back. Returns whether the lock is held;
 * false where the browser has no Wake Lock API, which just means the screen may dim.
 */
export function useWakeLock(active: boolean): boolean {
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!active || typeof navigator === "undefined" || !("wakeLock" in navigator)) { setHeld(false); return; }
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;

    const acquire = async () => {
      if (cancelled || document.visibilityState !== "visible" || sentinel) return;
      try {
        const s = await navigator.wakeLock.request("screen");
        if (cancelled) { void s.release(); return; }
        sentinel = s;
        setHeld(true);
        s.addEventListener("release", () => { if (sentinel === s) { sentinel = null; setHeld(false); } });
      } catch {
        setHeld(false); // refused (battery saver, no permission): the screen may dim
      }
    };
    const onVisible = () => { if (document.visibilityState === "visible") void acquire(); };

    void acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      void sentinel?.release();
      sentinel = null;
      setHeld(false);
    };
  }, [active]);

  return held;
}
