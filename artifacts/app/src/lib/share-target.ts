// Keep unacknowledged shares scoped to this tab, never replace an Inbox draft.
const KEY = "mf.inbox.pending.v2";
const OPEN = "mf.openArchiveInbox";
export function sharedContent(parts: string[]) {
  const unique = Array.from(new Set(parts.map(p => p.trim()).filter(Boolean)));
  return unique.filter(p => !unique.some(o => o.length > p.length && o.includes(p))).join("\n");
}
function pending(): string[] {
  try {
    const rows = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
    return Array.isArray(rows) ? rows.filter(x => typeof x === "string" && x.trim()) : [];
  } catch { return []; }
}
export function takeSharedIntoInbox() {
  const q = new URLSearchParams(location.search);
  const text = sharedContent(["share_title", "share_text", "share_url"].map(k => q.get(k) || ""));
  try {
    if (text) {
      sessionStorage.setItem(KEY, JSON.stringify([...pending(),text]));
      for (const k of ["share_title","share_text","share_url"]) q.delete(k);
      history.replaceState(history.state, "", location.pathname + (q.size ? "?" + q : "") + location.hash);
    }
    if (pending().length) sessionStorage.setItem(OPEN,"1");
  } catch { /* Leave the shared URL intact when storage is disabled. */ }
}
export function sharedOpenArchive(): boolean {
  try {
    if (sessionStorage.getItem(OPEN) !== "1") return false;
    sessionStorage.removeItem(OPEN);
    return true;
  } catch { return false; }
}

let running: Promise<void> | null = null;
export function savePendingShares(save: (text: string) => Promise<void>): Promise<void> {
  if (running) return running;
  running = (async () => {
    while (true) {
      const first = pending()[0];
      if (!first) return;
      await save(first);
      const rows = pending();
      if (rows[0] !== first) return;
      sessionStorage.setItem(KEY, JSON.stringify(rows.slice(1)));
    }
  })().finally(() => { running = null; });
  return running;
}
