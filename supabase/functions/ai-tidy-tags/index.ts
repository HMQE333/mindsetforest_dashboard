import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { callPlanner, corsHeaders, getUserClient, jsonResponse } from "../_shared/planner.ts";

/**
 * "Tidy tags": which of his tags mean the same thing (work / praca / jobs, ml / machine-learning,
 * the same word in two languages). { tags: { tag, count }[] } (at most 200, the tags only: no note
 * text is sent) -> { groups: { tags: string[], keep: string }[] }. Every tag in a group is one of
 * the tags sent, a group has at least two, and a tag is in at most one group; anything else the
 * model says is dropped. Signed-in users only.
 */
const MAX_TAGS = 200;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const caller = await getUserClient(req);
  if (!caller) return jsonResponse({ error: "Unauthorized" }, 401);
  const body = await req.json().catch(() => ({}));
  const raw = Array.isArray(body?.tags) ? body.tags : [];
  const tags: { tag: string; count: number }[] = raw
    .filter((t: { tag?: unknown; count?: unknown }) => typeof t?.tag === "string" && t.tag.length > 0 && t.tag.length <= 60)
    .slice(0, MAX_TAGS)
    .map((t: { tag: string; count?: unknown }) => ({ tag: t.tag, count: Number(t.count) || 0 }));
  if (tags.length < 2) return jsonResponse({ groups: [] });
  const known = new Set(tags.map((t) => t.tag));

  const list = tags.map((t) => `${t.tag} (${t.count})`).join(", ");
  let out: Record<string, unknown>;
  try {
    out = await callPlanner({
      systemPrompt:
        "You tidy a person's note tags. Find groups of tags that mean the SAME thing and could be merged into one: " +
        "synonyms, the same word in Polish and English (praca / work), singular and plural, abbreviations (ml / machine-learning), " +
        "spelling variants. Do NOT group tags that are only related (health and fitness stay apart), or broader and narrower " +
        "(food and recipes stay apart). When unsure, leave a tag out. Tags with a / are folders (a/b): never group a folder with " +
        "a tag of another parent. For each group, 'keep' is the tag to keep: the most used one, or the clearest. Use only the tags given, written exactly.",
      userPrompt: `Tags with how many notes use each:\n${list}`,
      toolName: "tag_groups",
      toolDescription: "Groups of tags that mean the same thing.",
      parameters: {
        type: "object",
        properties: {
          groups: {
            type: "array",
            items: {
              type: "object",
              properties: { tags: { type: "array", items: { type: "string" } }, keep: { type: "string" } },
              required: ["tags", "keep"],
            },
          },
        },
        required: ["groups"],
      },
    });
  } catch (e) {
    return jsonResponse({ error: e instanceof Error ? e.message : "The AI could not look at the tags" }, 502);
  }

  const used = new Set<string>();
  const groups: { tags: string[]; keep: string }[] = [];
  for (const g of Array.isArray(out.groups) ? (out.groups as { tags?: unknown; keep?: unknown }[]) : []) {
    const members = Array.isArray(g.tags) ? [...new Set(g.tags.filter((t): t is string => typeof t === "string" && known.has(t) && !used.has(t)))] : [];
    if (members.length < 2) continue;
    // A folder only merges with a folder of the same parent; a plain tag with a plain tag.
    const parent = (t: string) => (t.includes("/") ? t.slice(0, t.lastIndexOf("/")) : "");
    if (new Set(members.map(parent)).size > 1) continue;
    const keep = typeof g.keep === "string" && members.includes(g.keep) ? g.keep : members.sort((a, b) => (tags.find((t) => t.tag === b)?.count ?? 0) - (tags.find((t) => t.tag === a)?.count ?? 0))[0];
    members.forEach((t) => used.add(t));
    groups.push({ tags: members, keep });
  }
  return jsonResponse({ groups });
});
