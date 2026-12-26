/** Small per-person conveniences of this browser. Never needed: everything works without them. */
const PREFIX = "mfc:";
export const recall = (key: string): string | undefined => { try { return localStorage.getItem(PREFIX + key) ?? undefined; } catch { return undefined; } };
export const keep = (key: string, value: string): void => { try { localStorage.setItem(PREFIX + key, value); } catch { /* A private window. */ } };
