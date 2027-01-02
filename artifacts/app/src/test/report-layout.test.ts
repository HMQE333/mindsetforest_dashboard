import { describe, expect, it } from "vitest";
import {
  applyReportOrder, nextReportPosition, orderReports, reorderReportChanges, shiftReportChanges,
  type ReportLayoutRow,
} from "../lib/report-layout";

const card = (id: string, position: number | null, created_at = "2026-12-01"): ReportLayoutRow => ({ id, position, created_at });
const ids = (rows: ReportLayoutRow[]) => orderReports(rows).map((r) => r.id);

describe("report card order", () => {
  const rows = [card("coursera", 0), card("udemy", 1), card("events", 2), card("homework", 3)];

  it("orders by position, then the older card, and ignores updated time", () => {
    expect(ids([card("late", 2, "2026-12-03"), card("early", 0, "2026-12-02"), card("mid", 1)])).toEqual(["early", "mid", "late"]);
    expect(ids([card("b", 1, "2026-12-02"), card("a", 1, "2026-12-01")])).toEqual(["a", "b"]);
  });

  it("puts a card with no position after the ones that have one", () => {
    expect(ids([card("new", null, "2026-12-04"), card("kept", 0)])).toEqual(["kept", "new"]);
  });

  it("drag puts the card in the other's place and renumbers", () => {
    const next = applyReportOrder(rows, reorderReportChanges(rows, "homework", "coursera"));
    expect(ids(next)).toEqual(["homework", "coursera", "udemy", "events"]);
    expect(reorderReportChanges(rows, "udemy", "udemy")).toEqual([]);
  });

  it("arrows swap with the neighbour and stop at the ends", () => {
    const next = applyReportOrder(rows, shiftReportChanges(rows, "udemy", 1));
    expect(ids(next)).toEqual(["coursera", "events", "udemy", "homework"]);
    expect(shiftReportChanges(rows, "coursera", -1)).toEqual([]);
    expect(shiftReportChanges(rows, "homework", 1)).toEqual([]);
  });

  it("adds a new card at the end", () => {
    expect(nextReportPosition([])).toBe(0);
    expect(nextReportPosition(rows)).toBe(4);
    expect(nextReportPosition([card("a", null)])).toBe(0);
  });
});
