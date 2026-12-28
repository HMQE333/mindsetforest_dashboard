const TRACKING = /^(utm_\w+|fbclid|gclid|dclid|msclkid|igshid?|mibextid|mc_[ce]id|ref_src|__tn__|__cft__.*)$/i;

/** The address itself: out of a "you are leaving this site" link, and without what only tracks who shared it. */
export function plainLink(raw: string): string {
  try {
    let u = new URL(raw);
    const h = u.hostname.replace(/^www\./, "");
    const to = /^lm?\.(facebook|instagram)\.com$/.test(h) ? u.searchParams.get("u") : /^google\.[a-z.]+$/.test(h) && u.pathname === "/url" ? u.searchParams.get("q") ?? u.searchParams.get("url") : null;
    if (to && /^https?:\/\//i.test(to)) u = new URL(to);
    const drop = [...u.searchParams.keys()].filter((k) => TRACKING.test(k));
    // Untouched when there is nothing to drop: writing the query anew can change how a site reads it.
    if (!drop.length) return u.href;
    drop.forEach((k) => u.searchParams.delete(k));
    return u.href;
  } catch { return raw; }
}
export const isWeb = (url: string | undefined): url is string => /^https?:\/\//i.test(url ?? "");
/** "(3) Title" is the number of unread messages, not a name. */
export const plainTitle = (t: string | undefined) => (t ?? "").replace(/^\(\d+\+?\)\s*/, "").trim();
