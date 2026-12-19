// The open tab lives in the address as ?tab=<id> (Home has none), so the phone's back
// gesture steps through tabs and a refresh reopens the same one.

export function tabFromSearch<T extends string>(search: string, tabs: readonly T[], home: T): T {
  const tab = new URLSearchParams(search).get("tab");
  return tab && (tabs as readonly string[]).includes(tab) ? (tab as T) : home;
}

/** `search` with its tab set to `tab` (removed for Home); other parameters are kept. */
export function searchWithTab(search: string, tab: string, home: string): string {
  const params = new URLSearchParams(search);
  if (tab === home) params.delete("tab");
  else params.set("tab", tab);
  const s = params.toString();
  return s ? `?${s}` : "";
}
