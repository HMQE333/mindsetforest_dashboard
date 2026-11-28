import { describe, expect, it } from "vitest";
import { aiGroups, groupId, isTypo, similarTagGroups, tagKey } from "@/lib/tag-tidy";
import { mergeTagsInto } from "@/components/archive/folder-ops";

const counts = (o: Record<string, number>) => new Map(Object.entries(o));

describe("tagKey / isTypo", () => {
  it("ignores case, accents, separators and plural", () => {
    expect(tagKey("Self-Help")).toBe(tagKey("selfhelp"));
    expect(tagKey("self_help")).toBe(tagKey("self help"));
    expect(tagKey("books")).toBe(tagKey("book"));
    expect(tagKey("categories")).toBe(tagKey("category"));
    expect(tagKey("żółć")).toBe("zolc");
    expect(tagKey("a/projekty")).toBe(tagKey("projekty"));
  });
  it("a typo is a letter missing, added or swapped, never replaced", () => {
    expect(isTypo("productivity", "productivty")).toBe(true);
    expect(isTypo("recipes", "reicpes")).toBe(true);
    expect(isTypo("colour", "colourr")).toBe(true);
    expect(isTypo("health", "wealth")).toBe(false);
    expect(isTypo("mind", "mine")).toBe(false);
    expect(isTypo("python", "python")).toBe(false);
  });
});

describe("similarTagGroups", () => {
  it("groups spelling variants, the most used first, and leaves others alone", () => {
    const g = similarTagGroups(counts({ "self-help": 4, selfhelp: 9, "self_help": 1, health: 8, wealth: 3, book: 5, books: 2, work: 7 }));
    expect(g.map((x) => x.tags.map((t) => t.tag))).toEqual([["selfhelp", "self-help", "self_help"], ["book", "books"]]);
    expect(g[0].keep).toBe("selfhelp");
  });
  it("compares only tags under the same parent", () => {
    expect(similarTagGroups(counts({ "work/tools": 3, "home/tool": 2, tools: 1 }))).toEqual([]);
    expect(similarTagGroups(counts({ "work/tools": 3, "work/tool": 2 }))).toHaveLength(1);
  });
  it("a group has a stable id, for remembering a no", () => {
    const g = similarTagGroups(counts({ books: 2, book: 5 }));
    expect(groupId(g[0])).toBe("book|books");
  });
});

describe("aiGroups", () => {
  it("keeps real tags only and needs two per group", () => {
    const c = counts({ praca: 5, work: 3, jobs: 1 });
    const g = aiGroups([{ tags: ["praca", "work", "invented"], keep: "work" }, { tags: ["jobs", "nothing"], keep: "jobs" }], c);
    expect(g).toHaveLength(1);
    expect(g[0].keep).toBe("work");
    expect(g[0].tags.map((t) => t.tag)).toEqual(["praca", "work"]);
  });
});

describe("mergeTagsInto", () => {
  it("moves each tag into the target once, sub-folders with it", () => {
    const notes = [
      { id: "a", tags: ["praca", "work"] },
      { id: "b", tags: ["praca/projekty", "type:note"] },
      { id: "c", tags: ["health"] },
    ];
    const list = mergeTagsInto(notes, ["praca", "jobs"], "work");
    expect(list.map((c) => [c.id, c.after])).toEqual([["a", ["work"]], ["b", ["work/projekty", "type:note"]]]);
  });
});
