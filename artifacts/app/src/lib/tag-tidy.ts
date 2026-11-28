/**
 * Tags that look like the same thing, found without a model: case and accents, hyphens and
 * underscores, singular and plural, a typo (one letter missing, added or swapped). Only tags
 * under the same parent are compared (a/x with a/y, not with b/y), and a plain tag never with a folder.
 * Words that only share a likeness (health / wealth, mind / kind) stay apart: one letter
 * REPLACED is not a typo. The model's synonyms (praca / work) come from ai-tidy-tags.
 */
export interface TagCount { tag: string; count: number }
export interface TagGroup {
  /** Most used first. */
  tags: TagCount[];
  /** The tag the others merge into by default: the most used. */
  keep: string;
  source: "spelling" | "ai";
}

const parentOf = (t: string) => (t.includes("/") ? t.slice(0, t.lastIndexOf("/")) : "");
const leafOf = (t: string) => t.slice(t.lastIndexOf("/") + 1);

/** The comparison key of a tag's last part: lower case, no accents, no separators, singular. */
export function tagKey(tag: string): string {
  let k = leafOf(tag).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l").replace(/[^a-z0-9]+/g, "");
  if (k.length > 4) {
    if (k.endsWith("ies")) k = `${k.slice(0, -3)}y`;
    else if (/(ches|shes|xes|sses)$/.test(k)) k = k.slice(0, -2);
    else if (k.endsWith("s") && !k.endsWith("ss")) k = k.slice(0, -1);
  }
  return k;
}

/** One letter missing or added, or two neighbouring letters swapped; never one letter replaced. */
export function isTypo(a: string, b: string): boolean {
  if (a === b) return false;
  if (a.length < 6 || b.length < 6) return false;
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  let i = 0;
  while (i < s.length && s[i] === l[i]) i++;
  return s.slice(i) === l.slice(i + 1);
}

/** Groups of tags that look alike, most used first; groups with the most notes first. */
export function similarTagGroups(counts: ReadonlyMap<string, number>): TagGroup[] {
  const tags = [...counts].map(([tag, count]) => ({ tag, count }));
  // Union-find over tags under the same parent.
  const parent = new Map<string, string>(tags.map((t) => [t.tag, t.tag]));
  const find = (x: string): string => (parent.get(x) === x ? x : (parent.set(x, find(parent.get(x)!)), parent.get(x)!));
  const join = (a: string, b: string) => parent.set(find(a), find(b));

  const byParent = new Map<string, TagCount[]>();
  for (const t of tags) byParent.set(parentOf(t.tag), [...(byParent.get(parentOf(t.tag)) ?? []), t]);
  for (const list of byParent.values()) {
    const keys = list.map((t) => ({ t, k: tagKey(t.tag) })).filter((x) => x.k.length >= 2);
    for (let i = 0; i < keys.length; i++) {
      for (let j = i + 1; j < keys.length; j++) {
        if (keys[i].k === keys[j].k || isTypo(keys[i].k, keys[j].k)) join(keys[i].t.tag, keys[j].t.tag);
      }
    }
  }
  const groups = new Map<string, TagCount[]>();
  for (const t of tags) groups.set(find(t.tag), [...(groups.get(find(t.tag)) ?? []), t]);
  return [...groups.values()]
    .filter((g) => g.length > 1)
    .map((g) => {
      const sorted = [...g].sort((a, b) => b.count - a.count || a.tag.length - b.tag.length || a.tag.localeCompare(b.tag));
      return { tags: sorted, keep: sorted[0].tag, source: "spelling" as const };
    })
    .sort((a, b) => b.tags.reduce((n, t) => n + t.count, 0) - a.tags.reduce((n, t) => n + t.count, 0));
}

/** The model's groups as groups with counts; each tag must exist, a group needs two. */
export function aiGroups(raw: readonly { tags: string[]; keep: string }[], counts: ReadonlyMap<string, number>): TagGroup[] {
  const out: TagGroup[] = [];
  for (const g of raw) {
    const tags = g.tags.filter((t) => counts.has(t)).map((tag) => ({ tag, count: counts.get(tag)! })).sort((a, b) => b.count - a.count);
    if (tags.length < 2) continue;
    out.push({ tags, keep: tags.some((t) => t.tag === g.keep) ? g.keep : tags[0].tag, source: "ai" });
  }
  return out;
}

/** A stable id for a group (what "not these" remembers): its tags, sorted. */
export const groupId = (g: Pick<TagGroup, "tags">) => g.tags.map((t) => t.tag).sort().join("|");
