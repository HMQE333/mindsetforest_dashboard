import { describe, expect, it } from "vitest";
import {
  BACKLOG_CYCLE,
  agoLabel,
  backlogToday,
  backlogTurn,
  dayIndex,
  echoQuiet,
  hashString,
  onThisDay,
  parseEchoCount,
  pickResurface,
  yearsWord,
  type ResurfaceBlock,
  type ResurfaceReview,
} from "@/lib/resurface";
import { RATING_DISMISS } from "@/lib/resurface";

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h);
const iso = (d: Date) => d.toISOString();
const NOW = at(2026, 12, 19, 10);

function note(id: string, created: Date, extra: Partial<ResurfaceBlock> = {}): ResurfaceBlock {
  return { id, title: `Notatka ${id}`, content: "tekst", created_at: iso(created), ...extra };
}

const noReviews = new Map<string, ResurfaceReview[]>();

/** A pile of old notes, none on this day, so the "zapomniane" rule picks. */
const pile = Array.from({ length: 40 }, (_, i) => note(`n${i}`, at(2026, 3, 2 + (i % 25), 9)));

describe("hashString", () => {
  it("is stable and spreads", () => {
    expect(hashString("abc")).toBe(hashString("abc"));
    expect(hashString("2026-12-19a")).not.toBe(hashString("2026-12-20a"));
    expect(hashString("")).toBeGreaterThanOrEqual(0);
  });
});

describe("labels", () => {
  it("counts years in Polish", () => {
    expect(yearsWord(1)).toBe("rok");
    expect(yearsWord(2)).toBe("lata");
    expect(yearsWord(5)).toBe("lat");
    expect(yearsWord(12)).toBe("lat");
    expect(yearsWord(22)).toBe("lata");
  });

  it("says roughly how long ago", () => {
    expect(agoLabel(at(2026, 11, 20), NOW)).toBe("4 tyg. temu");
    expect(agoLabel(at(2026, 9, 1), NOW)).toBe("3 mies. temu");
    expect(agoLabel(at(2025, 12, 1), NOW)).toBe("rok temu");
    expect(agoLabel(at(2023, 1, 1), NOW)).toBe("3 lata temu");
  });

  it("knows on this day", () => {
    expect(onThisDay(at(2025, 12, 19, 22), NOW)).toBe("rok temu");
    expect(onThisDay(at(2021, 12, 19), NOW)).toBe("5 lat temu");
    expect(onThisDay(at(2026, 11, 19), NOW)).toBe("miesiąc temu");
    expect(onThisDay(at(2026, 9, 19), NOW)).toBe("3 mies. temu");
    expect(onThisDay(at(2026, 6, 19), NOW)).toBe("pół roku temu");
    expect(onThisDay(at(2026, 8, 19), NOW)).toBeNull();
    expect(onThisDay(at(2026, 12, 18), NOW)).toBeNull();
    // 31 March has no "a month ago".
    expect(onThisDay(at(2026, 2, 28), at(2026, 3, 31))).toBeNull();
  });
});

describe("parseEchoCount", () => {
  it("reads 0, 1 and 3 and falls back to 1", () => {
    expect(parseEchoCount("0")).toBe(0);
    expect(parseEchoCount("3")).toBe(3);
    expect(parseEchoCount("1")).toBe(1);
    expect(parseEchoCount(null)).toBe(1);
    expect(parseEchoCount("")).toBe(1);
    expect(parseEchoCount("7")).toBe(1);
  });
});

describe("pickResurface", () => {
  it("is the same all day and differs the next day", () => {
    const morning = pickResurface(pile, noReviews, at(2026, 12, 19, 7), 3).map((e) => e.block.id);
    const evening = pickResurface(pile, noReviews, at(2026, 12, 19, 23), 3).map((e) => e.block.id);
    expect(morning).toHaveLength(3);
    expect(evening).toEqual(morning);
    const days = Array.from({ length: 5 }, (_, i) => pickResurface(pile, noReviews, at(2026, 12, 20 + i), 1)[0].block.id);
    expect(new Set([morning[0], ...days]).size).toBeGreaterThan(1);
  });

  it("does not depend on the order the notes come in", () => {
    const a = pickResurface(pile, noReviews, NOW, 3).map((e) => e.block.id);
    const b = pickResurface([...pile].reverse(), noReviews, NOW, 3).map((e) => e.block.id);
    expect(b).toEqual(a);
  });

  it("puts on-this-day first, then starred forgotten notes", () => {
    const blocks = [...pile, note("star", at(2026, 2, 3), { is_starred: true }), note("year", at(2024, 12, 19))];
    const picks = pickResurface(blocks, noReviews, NOW, 2);
    expect(picks.map((e) => e.block.id)).toEqual(["year", "star"]);
    expect(picks.every((e) => !e.done)).toBe(true);
    expect(picks[0]).toMatchObject({ kind: "day", reason: "2 lata temu" });
    expect(picks[1]).toMatchObject({ kind: "forgotten", reason: "zapisane 10 mies. temu" });
  });

  it("puts years back before months back", () => {
    const blocks = [note("m1", at(2026, 11, 19)), note("m6", at(2026, 6, 19)), note("y1", at(2025, 12, 19))];
    expect(pickResurface(blocks, noReviews, NOW, 3)[0].block.id).toBe("y1");
  });

  it("includes link-only and image-only notes, skips recent and empty ones", () => {
    const blocks = [
      note("link", at(2026, 1, 5), { title: "", content: "https://example.com/a" }),
      note("img", at(2026, 1, 6), { title: "Obraz · 6 sty 10:00", content: "[image] https://x.test/a.png" }),
      note("fresh", at(2026, 12, 10)),
      note("empty", at(2026, 1, 7), { title: "", content: "  " }),
    ];
    const ids = pickResurface(blocks, noReviews, NOW, 10).map((e) => e.block.id).sort();
    expect(ids).toEqual(["img", "link"]);
  });

  it("returns nothing for 0 and when nothing qualifies", () => {
    expect(pickResurface(pile, noReviews, NOW, 0)).toEqual([]);
    expect(pickResurface([note("x", at(2026, 12, 1))], noReviews, NOW, 1)).toEqual([]);
  });

  it("Później hides a note until tomorrow, without a replacement today", () => {
    const first = pickResurface(pile, noReviews, NOW, 1)[0].block.id;
    const later = new Map([[first, [{ rating: 2, reviewed_at: iso(at(2026, 12, 19, 9)) }]]]);
    const after = pickResurface(pile, later, NOW, 3);
    // The same slots as before the answer; the answered one is only marked.
    expect(after.map((e) => e.block.id)).toEqual(pickResurface(pile, noReviews, NOW, 3).map((e) => e.block.id));
    expect(after.map((e) => e.done)).toEqual([true, false, false]);
    // Tomorrow it may come back: an older "later" does not keep it out.
    expect(echoQuiet(later.get(first), at(2026, 12, 20, 9))).toBe(false);
  });

  it("Nie wracaj keeps a note out for 60 days and more", () => {
    const only = [note("a", at(2025, 1, 5))];
    const done = new Map([["a", [{ rating: 3, reviewed_at: iso(at(2026, 12, 19, 9)) }]]]);
    expect(pickResurface(only, done, NOW, 1).map((e) => e.done)).toEqual([true]);
    expect(pickResurface(only, done, at(2027, 1, 20), 1)).toEqual([]);
    expect(pickResurface(only, done, at(2027, 2, 16), 1)).toEqual([]);
    expect(pickResurface(only, done, at(2027, 2, 20), 1).map((e) => e.block.id)).toEqual(["a"]);
  });
});

describe("Digest backlog", () => {
  it("takes only notes past three months, in turns", () => {
    const old = at(2026, 1, 1);
    expect(backlogTurn("x", at(2026, 10, 1), NOW)).toBe(false);
    const turns = Array.from({ length: BACKLOG_CYCLE }, (_, i) => backlogTurn("abc", old, at(2026, 12, 1 + i)));
    expect(turns.filter(Boolean)).toHaveLength(1);
  });

  it("caps the day at three and keeps the same ones all day", () => {
    const many = Array.from({ length: 400 }, (_, i) => ({ id: `b${i}`, created_at: iso(at(2025, 1, 1)) }));
    const morning = backlogToday(many, at(2026, 12, 19, 7)).map((b) => b.id);
    expect(morning).toHaveLength(3);
    expect(backlogToday(many, at(2026, 12, 19, 22)).map((b) => b.id)).toEqual(morning);
    expect(dayIndex(at(2026, 12, 20, 1)) - dayIndex(at(2026, 12, 19, 23))).toBe(1);
  });
});

describe("Nie wracaj", () => {
  it("keeps a dismissed note out for half a year, a plain 3 for 60 days", () => {
    const now = new Date(2026, 11, 19, 12);
    const ago = (d: number) => new Date(now.getTime() - d * 86400000).toISOString();
    expect(echoQuiet([{ rating: RATING_DISMISS, reviewed_at: ago(120) }], now)).toBe(true);
    expect(echoQuiet([{ rating: RATING_DISMISS, reviewed_at: ago(200) }], now)).toBe(false);
    expect(echoQuiet([{ rating: 3, reviewed_at: ago(120) }], now)).toBe(false);
  });
});
