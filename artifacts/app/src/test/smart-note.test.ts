import { describe, it, expect } from "vitest";
import {
  draftFromSmart,
  isSmartNote,
  parseSmart,
  sameSmart,
  serializeSmart,
  smartBadgeText,
  smartFromDraft,
  smartTagsFromInput,
  SMART_INSTRUCTION_MAX,
  SMART_PURPOSE_MAX,
  SMART_TAGS_MAX,
  type SmartNote,
} from "../lib/smart-note";
import { filterLibrary } from "../components/archive/archive-index";
import { toArchiveBlock, type ArchiveBlock } from "../lib/archive-data";

const full: SmartNote = {
  purpose: "Weekly review of reading",
  read_instruction: "Summarise the open threads.",
  write_instruction: "Append, never rewrite.",
  sources: { tags: ["książki", "projekty/rybiapaka"], period_days: 14 },
  update: { mode: "scheduled", frequency: "daily" },
  context: "always",
};

describe("parseSmart", () => {
  it("is null for an ordinary note", () => {
    for (const v of [null, undefined, "x", 3, true, [], ["a"]]) expect(parseSmart(v)).toBeNull();
  });

  it("keeps a valid value as it is", () => {
    expect(parseSmart(full)).toEqual(full);
  });

  it("fills defaults for an empty object", () => {
    expect(parseSmart({})).toEqual({
      purpose: "",
      read_instruction: "",
      write_instruction: "",
      sources: { tags: [] },
      update: { mode: "manual" },
      context: "related",
    });
  });

  it("drops unknown keys, at every level", () => {
    const out = parseSmart({ ...full, evil: 1, sources: { ...full.sources, x: 2 }, update: { ...full.update, y: 3 } }) as unknown as Record<string, unknown>;
    expect(Object.keys(out).sort()).toEqual(["context", "purpose", "read_instruction", "sources", "update", "write_instruction"]);
    expect(Object.keys(out.sources as object).sort()).toEqual(["period_days", "tags"]);
    expect(Object.keys(out.update as object).sort()).toEqual(["frequency", "mode"]);
  });

  it("trims and clamps the texts", () => {
    const out = parseSmart({
      purpose: `  ${"p".repeat(SMART_PURPOSE_MAX + 50)}`,
      read_instruction: "r".repeat(SMART_INSTRUCTION_MAX + 1),
      write_instruction: 42,
    })!;
    expect(out.purpose).toHaveLength(SMART_PURPOSE_MAX);
    expect(out.read_instruction).toHaveLength(SMART_INSTRUCTION_MAX);
    expect(out.write_instruction).toBe("");
  });

  it("normalises source tags like archive tags, each once", () => {
    const out = parseSmart({ sources: { tags: ["#Książki", "książki", "Big Ideas", "#2", 7, "C++"] } })!;
    expect(out.sources.tags).toEqual(["książki", "big-ideas", "cpp"]);
  });

  it("caps the number of source tags", () => {
    const tags = Array.from({ length: SMART_TAGS_MAX + 10 }, (_, i) => `tag${i}a`);
    expect(parseSmart({ sources: { tags } })!.sources.tags).toHaveLength(SMART_TAGS_MAX);
  });

  it("reads period_days as whole positive days, else leaves it out", () => {
    expect(parseSmart({ sources: { period_days: 6.6 } })!.sources.period_days).toBe(7);
    expect(parseSmart({ sources: { period_days: "30" } })!.sources.period_days).toBe(30);
    expect(parseSmart({ sources: { period_days: 999999 } })!.sources.period_days).toBe(3650);
    for (const v of [0, -3, "", "abc", null, NaN]) expect("period_days" in parseSmart({ sources: { period_days: v } })!.sources).toBe(false);
  });

  it("falls back on unknown choices, and keeps a frequency only for a scheduled update", () => {
    const bad = parseSmart({ update: { mode: "hourly", frequency: "daily" }, context: "sometimes" })!;
    expect(bad.update).toEqual({ mode: "manual" });
    expect(bad.context).toBe("related");
    expect(parseSmart({ update: { mode: "scheduled" } })!.update).toEqual({ mode: "scheduled", frequency: "weekly" });
    expect(parseSmart({ update: { mode: "on-change", frequency: "daily" } })!.update).toEqual({ mode: "on-change" });
  });
});

describe("serializeSmart and sameSmart", () => {
  it("serializes null as null and a value in its validated shape", () => {
    expect(serializeSmart(null)).toBeNull();
    expect(serializeSmart(undefined)).toBeNull();
    expect(serializeSmart({ ...full, purpose: "  x  " })!.purpose).toBe("x");
  });

  it("compares by validated content, not key order", () => {
    const reordered = { context: full.context, update: full.update, sources: full.sources, write_instruction: full.write_instruction, read_instruction: full.read_instruction, purpose: full.purpose };
    expect(sameSmart(full, reordered)).toBe(true);
    expect(sameSmart(null, undefined)).toBe(true);
    expect(sameSmart(full, null)).toBe(false);
    expect(sameSmart(full, { ...full, context: "never" })).toBe(false);
  });
});

describe("the edit dialog's draft", () => {
  it("round-trips a smart note", () => {
    expect(smartFromDraft(draftFromSmart(full))).toEqual(full);
  });

  it("is off for an ordinary note, and an off draft saves null", () => {
    const d = draftFromSmart(null);
    expect(d.on).toBe(false);
    expect(smartFromDraft(d)).toBeNull();
    expect(smartFromDraft({ ...draftFromSmart(full), on: false })).toBeNull();
  });

  it("reads typed tags and days", () => {
    const d = { ...draftFromSmart(null), on: true, tags: "Książki, , #Nauka/AI", period_days: "" };
    const s = smartFromDraft(d)!;
    expect(s.sources).toEqual({ tags: ["książki", "nauka/ai"] });
    expect(smartTagsFromInput("a1, A1, b")).toEqual(["a1", "b"]);
  });
});

describe("smart notes in the Library", () => {
  let n = 0;
  const block = (over: Partial<ArchiveBlock> = {}): ArchiveBlock => {
    n++;
    return {
      id: `s${n}`, user_id: "u", title: `Note ${n}`, content: "", pillars: [], directions: [], tags: [],
      source_url: null, is_pinned: false, created_at: new Date(2026, 0, n).toISOString(), updated_at: new Date(2026, 0, n).toISOString(),
      ...over,
    };
  };

  it("isSmartNote is true only for an object", () => {
    expect(isSmartNote(block({ smart: full }))).toBe(true);
    expect(isSmartNote(block({ smart: null }))).toBe(false);
    expect(isSmartNote(block())).toBe(false);
  });

  it("the Smart filter keeps only smart notes", () => {
    const plain = block();
    const smart = block({ smart: full });
    const list = filterLibrary([plain, smart], { search: "", includeTags: false, pillar: null, hideLinks: false, sort: "newest", smartOnly: true });
    expect(list.map((b) => b.id)).toEqual([smart.id]);
    expect(filterLibrary([plain, smart], { search: "", includeTags: false, pillar: null, hideLinks: false, sort: "newest" })).toHaveLength(2);
  });

  it("toArchiveBlock validates a loaded smart value and leaves other rows alone", () => {
    const plain = block();
    expect(toArchiveBlock(plain)).toBe(plain);
    const loaded = toArchiveBlock(block({ smart: { purpose: " p ", junk: 1 } as unknown as SmartNote }));
    expect(loaded.smart).toEqual(parseSmart({ purpose: "p" }));
    expect(toArchiveBlock(block({ smart: "nope" as unknown as SmartNote })).smart).toBeNull();
  });

  it("badge text is the purpose, cut short", () => {
    expect(smartBadgeText({ purpose: "" })).toBe("Smart note");
    expect(smartBadgeText({ purpose: "a  b" })).toBe("a b");
    expect(smartBadgeText({ purpose: "x".repeat(50) }, 10)).toBe(`${"x".repeat(9)}…`);
  });
});
