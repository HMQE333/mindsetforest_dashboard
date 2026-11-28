import { groupId, similarTagGroups, type TagGroup } from "@/lib/tag-tidy";

/** The groups that are not "no, these are different": what the menu counts and the dialog lists. */
export function openGroups(counts: ReadonlyMap<string, number>, dismissed: readonly string[], ai: readonly TagGroup[] = []): TagGroup[] {
  const no = new Set(dismissed);
  const local = similarTagGroups(counts);
  const used = new Set(local.flatMap((g) => g.tags.map((t) => t.tag)));
  const extra = ai.filter((g) => g.tags.every((t) => !used.has(t.tag)));
  return [...local, ...extra].filter((g) => !no.has(groupId(g)));
}
