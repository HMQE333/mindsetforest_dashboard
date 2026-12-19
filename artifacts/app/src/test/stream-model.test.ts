import { describe, expect, it } from "vitest";
import {
  BURST_MS,
  dayLabel,
  enterAction,
  groupBursts,
  groupByDay,
  growAnchor,
  imageTitle,
  isImageOnly,
  isLongDraft,
  isNearBottom,
  messageParts,
  monthLabel,
  splitSource,
  streamRows,
  streamTitle,
  toAscending,
  windowStart,
} from "../components/archive/stream-model";
import { readAllPages } from "../lib/archive-data";

/** A local time (the stream groups by the user's own days). */
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min);
const note = (id: string, when: Date) => ({ id, created_at: when.toISOString() });
const NOW = at(2026, 12, 19, 15, 0);

describe("day labels", () => {
  it("says Dziś and Wczoraj, then the weekday and date in Polish", () => {
    expect(dayLabel(at(2026, 12, 19, 0, 5), NOW)).toBe("Dziś");
    expect(dayLabel(at(2026, 12, 18, 23, 59), NOW)).toBe("Wczoraj");
    expect(dayLabel(at(2026, 12, 14), NOW)).toBe("pon, 14 grudnia");
    expect(dayLabel(at(2026, 3, 1), NOW)).toBe("niedz, 1 marca");
  });
  it("adds the year when it is not this one", () => {
    expect(dayLabel(at(2024, 5, 3), NOW)).toBe("pt, 3 maja 2024");
  });
  it("crosses a year boundary for Wczoraj", () => {
    expect(dayLabel(at(2025, 12, 31), at(2026, 1, 1, 9))).toBe("Wczoraj");
  });
  it("names the month for the landmark", () => {
    expect(monthLabel(at(2026, 11, 2))).toBe("listopad 2026");
  });
});

describe("image titles", () => {
  it("titles a picture-only note by its time", () => {
    expect(imageTitle(at(2026, 12, 14, 21, 3))).toBe("Obraz · 14 gru 21:03");
    expect(isImageOnly("[image] https://x.test/a.png")).toBe(true);
    expect(isImageOnly("[image] https://x.test/a.png\n[image] https://x.test/b.png\n")).toBe(true);
    expect(isImageOnly("look\n[image] https://x.test/a.png")).toBe(false);
    expect(isImageOnly("")).toBe(false);
    expect(streamTitle("[image] https://x.test/a.png", at(2026, 12, 14, 21, 3))).toBe("Obraz · 14 gru 21:03");
    expect(streamTitle("hello\nworld")).toBe("hello world");
  });
});

describe("order and grouping", () => {
  it("puts the cache (newest first) oldest first, keeping one insert's notes in the order written", () => {
    const t = at(2026, 12, 19, 10);
    // A "---" split saved as two notes: one statement, one created_at, put at the cache's front in order.
    const list = [note("c", at(2026, 12, 19, 11)), note("part1", t), note("part2", t), note("a", at(2026, 12, 18))];
    expect(toAscending(list).map((n) => n.id)).toEqual(["a", "part1", "part2", "c"]);
  });

  it("groups by local day with a month landmark where the month changes", () => {
    const items = [note("a", at(2026, 11, 30, 9)), note("b", at(2026, 12, 18, 9)), note("c", at(2026, 12, 19, 9)), note("d", at(2026, 12, 19, 10))];
    const days = groupByDay(items, NOW);
    expect(days.map((d) => [d.label, d.month, d.items.map((i) => i.id).join("")])).toEqual([
      ["pon, 30 listopada", "listopad 2026", "a"],
      ["Wczoraj", "grudzień 2026", "b"],
      ["Dziś", null, "cd"],
    ]);
  });

  it("gives this month's first day no landmark at the very top", () => {
    expect(groupByDay([note("a", at(2026, 12, 19, 9))], NOW)[0].month).toBeNull();
  });

  it("splits a day into bursts of messages a few minutes apart", () => {
    const items = [note("a", at(2026, 12, 19, 9, 0)), note("b", at(2026, 12, 19, 9, 4)), note("c", at(2026, 12, 19, 9, 8)), note("d", at(2026, 12, 19, 9, 20))];
    expect(groupBursts(items, BURST_MS).map((b) => b.map((i) => i.id).join(""))).toEqual(["abc", "d"]);
  });

  it("builds rows: a separator per day, the time on each burst's first message", () => {
    const items = [note("a", at(2026, 12, 18, 23, 58)), note("b", at(2026, 12, 19, 0, 1)), note("c", at(2026, 12, 19, 0, 3))];
    const rows = streamRows(items, NOW);
    expect(rows.map((r) => (r.kind === "day" ? `#${r.label}` : `${r.key}:${r.head ? r.time : "-"}`))).toEqual([
      "#Wczoraj", "a:23:58", "#Dziś", "b:00:01", "c:-",
    ]);
  });
});

describe("the mounted window", () => {
  const items = Array.from({ length: 150 }, (_, i) => note(`n${i}`, new Date(Date.UTC(2026, 0, 1) + i * 60_000)));

  it("starts with the newest 60, then at the anchor's time", () => {
    expect(windowStart(items, null)).toBe(90);
    expect(windowStart(items, items[30].created_at)).toBe(30);
    expect(windowStart([], null)).toBe(0);
  });

  it("does not move when a newer note arrives or an older one is deleted", () => {
    const anchor = items[90].created_at;
    const more = [...items, note("new", new Date(Date.UTC(2026, 0, 2)))];
    expect(more[windowStart(more, anchor)].id).toBe("n90");
    const fewer = items.filter((n) => n.id !== "n10");
    expect(fewer[windowStart(fewer, anchor)].id).toBe("n90");
  });

  it("grows by 60 older notes, down to the first", () => {
    expect(growAnchor(items, 90)).toBe(items[30].created_at);
    expect(growAnchor(items, 30)).toBe(items[0].created_at);
    expect(growAnchor(items, 0)).toBeNull();
  });

  it("is pinned within 80 px of the bottom", () => {
    expect(isNearBottom({ scrollTop: 920, scrollHeight: 1500, clientHeight: 500 })).toBe(true);
    expect(isNearBottom({ scrollTop: 900, scrollHeight: 1500, clientHeight: 500 })).toBe(false);
  });
});

describe("Enter in the composer", () => {
  const enter = { key: "Enter" };
  it("sends a short draft and makes Shift+Enter a new line", () => {
    expect(enterAction(enter, "hi", false)).toBe("send");
    expect(enterAction({ ...enter, shiftKey: true }, "hi", false)).toBe("newline");
    expect(enterAction({ key: "a" }, "hi", false)).toBeNull();
    expect(enterAction({ ...enter, isComposing: true }, "hi", false)).toBeNull();
  });
  it("makes Enter a new line in a long draft or one with a blank line; Ctrl+Enter still sends", () => {
    const long = "x".repeat(501);
    expect(isLongDraft(long)).toBe(true);
    expect(isLongDraft("one\n\ntwo")).toBe(true);
    expect(isLongDraft("one\ntwo")).toBe(false);
    expect(enterAction(enter, long, false)).toBe("newline");
    expect(enterAction(enter, "a\n  \nb", false)).toBe("newline");
    expect(enterAction({ ...enter, ctrlKey: true }, long, false)).toBe("send");
    expect(enterAction({ ...enter, metaKey: true }, "a", false)).toBe("send");
  });
  it("is a new line on a touch screen (the send button sends)", () => {
    expect(enterAction(enter, "hi", true)).toBe("newline");
  });
});

describe("a message's parts", () => {
  it("takes the tracker's Source line off the end", () => {
    expect(splitSource("Hello\n\nSource: Deep work")).toEqual({ body: "Hello", source: "Deep work" });
    expect(splitSource("Hello\nSource: inline")).toEqual({ body: "Hello\nSource: inline", source: null });
  });

  it("cuts text, pictures, private screenshots and files apart", () => {
    const content = [
      "Look at this",
      "[image] https://cdn.test/a.png",
      "and a file:",
      "📎 report.pdf",
      "https://cdn.test/report.pdf",
      "[private-screenshot] shot-1734600000000-abcdef12.png",
    ].join("\n");
    expect(messageParts(content)).toEqual([
      { t: "text", text: "Look at this" },
      { t: "image", url: "https://cdn.test/a.png" },
      { t: "text", text: "and a file:" },
      { t: "file", name: "report.pdf", url: "https://cdn.test/report.pdf" },
      { t: "shot", name: "shot-1734600000000-abcdef12.png" },
    ]);
  });

  it("keeps a 📎 line without a link after it as text", () => {
    expect(messageParts("📎 just a clip emoji")).toEqual([{ t: "text", text: "📎 just a clip emoji" }]);
  });
});

describe("reading the whole list a page at a time", () => {
  it("reads until a short page, so a row cap cannot cut off old history", async () => {
    const all = Array.from({ length: 2500 }, (_, i) => i);
    const calls: [number, number][] = [];
    const { data, error } = await readAllPages(async (from, to) => {
      calls.push([from, to]);
      return { data: all.slice(from, to + 1), error: null };
    });
    expect(error).toBeNull();
    expect(data).toHaveLength(2500);
    expect(calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it("asks once more after an exactly full last page", async () => {
    let n = 0;
    const { data } = await readAllPages(async (from) => { n++; return { data: from === 0 ? [1, 2] : [], error: null }; }, 2);
    expect(data).toEqual([1, 2]);
    expect(n).toBe(2);
  });

  it("drops a row read twice (a note saved between two pages shifts the next page by one)", async () => {
    const pages = [[{ id: "a" }, { id: "b" }], [{ id: "b" }, { id: "c" }], [{ id: "d" }]];
    const { data } = await readAllPages(async (from) => ({ data: pages[from / 2], error: null }), 2, (r) => r.id);
    expect(data.map((r) => r.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("stops at an error and hands it back", async () => {
    const { error } = await readAllPages(async () => ({ data: null, error: { message: "boom" } }));
    expect(error).toEqual({ message: "boom" });
  });
});
