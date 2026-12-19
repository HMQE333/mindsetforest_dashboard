import { describe, expect, it } from "vitest";
import type { ArchiveBlock } from "../lib/archive-data";
import { anchorToShow, dayStartIndex, findHits, hitLabel, noteDays, noteParam, normalizeQuery, splitMarks, stepHit } from "../components/archive/stream-find";
import { dayKey, windowStart } from "../components/archive/stream-model";

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min);
const block = (id: string, when: Date, content = "", extra: Partial<ArchiveBlock> = {}) =>
  ({ id, title: "", content, tags: [], created_at: when.toISOString(), ...extra }) as unknown as ArchiveBlock;

const notes = [
  block("a", at(2024, 12, 19, 9), "Spacer nad morzem"),
  block("b", at(2024, 12, 19, 18), "lista zakupów"),
  block("c", at(2025, 6, 1), "Morze znowu", { title: "Wakacje" }),
  block("d", at(2026, 12, 18), "nic", { tags: ["morze"] }),
  block("e", at(2026, 12, 19, 8), "kawa"),
];

describe("finding in the stream", () => {
  it("marks title, text and tag matches, case blind, oldest first", () => {
    expect(findHits(notes, "  MORZ ")).toEqual([0, 2, 3]);
    expect(findHits(notes, "wakacje")).toEqual([2]);
  });
  it("finds nothing for an empty query", () => {
    expect(findHits(notes, "   ")).toEqual([]);
    expect(normalizeQuery(" Ab ")).toBe("ab");
  });
  it("starts at the newest hit and wraps both ways", () => {
    expect(stepHit(3, -1, -1)).toBe(2);
    expect(stepHit(3, -1, 1)).toBe(2);
    expect(stepHit(3, 2, -1)).toBe(1);
    expect(stepHit(3, 0, -1)).toBe(2);
    expect(stepHit(3, 2, 1)).toBe(0);
    expect(stepHit(0, -1, 1)).toBe(-1);
  });
  it("labels the position", () => {
    expect(hitLabel(0, -1)).toBe("brak");
    expect(hitLabel(12, 2)).toBe("3 z 12");
    expect(hitLabel(12, -1)).toBe("– z 12");
  });
});

describe("growing the window to a note", () => {
  it("anchors a few notes above the note, only when it is above the window", () => {
    expect(anchorToShow(notes, 1, 3, 0)).toBe(notes[1].created_at);
    expect(anchorToShow(notes, 2, 3, 1)).toBe(notes[1].created_at);
    expect(anchorToShow(notes, 1, 3)).toBe(notes[0].created_at);
    expect(anchorToShow(notes, 3, 3)).toBeNull();
    expect(anchorToShow(notes, 4, 0)).toBeNull();
    expect(anchorToShow(notes, -1, 3)).toBeNull();
  });
  it("mounts the note once the anchor is set", () => {
    const anchor = anchorToShow(notes, 1, 4)!;
    expect(windowStart(notes, anchor)).toBeLessThanOrEqual(1);
  });
  it("mounts the first of notes saved in one insert (same time)", () => {
    const t = at(2026, 1, 1);
    const tied = [block("x", at(2025, 1, 1)), block("p1", t), block("p2", t), block("y", at(2026, 2, 2))];
    expect(windowStart(tied, anchorToShow(tied, 2, 3, 0))).toBe(1);
  });
});

describe("jumping to a day", () => {
  it("goes to the first note of the day", () => {
    expect(dayStartIndex(notes, "2024-12-19")).toBe(0);
    expect(dayStartIndex(notes, "2026-12-19")).toBe(4);
  });
  it("goes to the next day with notes when the day has none", () => {
    expect(dayStartIndex(notes, "2025-01-01")).toBe(2);
    expect(dayStartIndex(notes, "2020-01-01")).toBe(0);
  });
  it("has nowhere to go after the newest note", () => {
    expect(dayStartIndex(notes, "2027-01-01")).toBe(-1);
  });
  it("lists each day with notes once, as local midnights", () => {
    const days = noteDays(notes);
    expect(days.map(dayKey)).toEqual(["2024-12-19", "2025-06-01", "2026-12-18", "2026-12-19"]);
    expect(days[0].getHours()).toBe(0);
  });
});

describe("?note=", () => {
  it("reads the id from the address", () => {
    expect(noteParam("?tab=archive&note=abc")).toBe("abc");
    expect(noteParam("?note=")).toBeNull();
    expect(noteParam("")).toBeNull();
  });
});

describe("marking the match in the text", () => {
  it("cuts the text around every match, keeping its case", () => {
    expect(splitMarks("Morze i morze", "MORZE")).toEqual([
      { text: "Morze", hit: true },
      { text: " i ", hit: false },
      { text: "morze", hit: true },
    ]);
  });
  it("leaves text without a match (or without a query) whole", () => {
    expect(splitMarks("kawa", "herbata")).toEqual([{ text: "kawa", hit: false }]);
    expect(splitMarks("kawa", "")).toEqual([{ text: "kawa", hit: false }]);
    expect(splitMarks("", "x")).toEqual([]);
  });
});
