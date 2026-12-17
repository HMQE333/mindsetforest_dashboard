import { describe, it, expect } from "vitest";
import {
  clampGeometry, colsFromWidth, colsForDrag, columnPitch, heightForDrag, presetGeometry, reportGeometry,
  sameDim, widgetDim, widgetGeometry, MIN_H, MAX_H, PRESET_COLS,
} from "../lib/card-geometry";

const fallback = { cols: 4, h: 260 };

describe("clampGeometry", () => {
  it("keeps values inside the allowed range", () => {
    expect(clampGeometry({ cols: 99, h: 99999 }, fallback)).toEqual({ cols: 12, h: MAX_H });
    expect(clampGeometry({ cols: 0, h: 10 }, fallback)).toEqual({ cols: 1, h: MIN_H });
  });
  it("rounds fractional and ignores non-numbers, using the fallback", () => {
    expect(clampGeometry({ cols: 5.6, h: 300.4 }, fallback)).toEqual({ cols: 6, h: 300 });
    expect(clampGeometry({ cols: "x" as unknown as number, h: Number.NaN }, fallback)).toEqual(fallback);
  });
  it("falls back entirely when the geometry is null", () => {
    expect(clampGeometry(null, fallback)).toEqual(fallback);
    expect(clampGeometry(undefined, fallback)).toEqual(fallback);
  });
});

describe("colsFromWidth", () => {
  it("counts columns from a width and a column pitch", () => {
    expect(colsFromWidth(600, 100)).toBe(6);
    expect(colsFromWidth(1, 100)).toBe(1);
    expect(colsFromWidth(5000, 100)).toBe(12);
  });
  it("returns the minimum when the pitch is not measured", () => {
    expect(colsFromWidth(600, 0)).toBe(1);
  });
});

describe("presetGeometry", () => {
  it("maps each old preset to its columns", () => {
    expect(presetGeometry("small").cols).toBe(3);
    expect(presetGeometry("medium").cols).toBe(4);
    expect(presetGeometry("large").cols).toBe(6);
    expect(presetGeometry("wide").cols).toBe(12);
    expect(PRESET_COLS.wide).toBe(12);
  });
  it("takes a default height", () => {
    expect(presetGeometry("large")).toEqual({ cols: 6, h: 260 });
    expect(presetGeometry("large", 400).h).toBe(400);
  });
});

describe("widgetGeometry", () => {
  it("uses the preset when the widget has no saved geometry", () => {
    expect(widgetGeometry(null, "medium")).toEqual({ cols: 4, h: 260 });
  });
  it("uses the saved geometry when there is one", () => {
    expect(widgetGeometry({ cols: 9, h: 500 }, "small")).toEqual({ cols: 9, h: 500 });
  });
});

describe("reportGeometry", () => {
  it("defaults the width and leaves the height auto", () => {
    expect(reportGeometry(null, 12)).toEqual({ cols: 12, h: null });
    expect(reportGeometry(undefined, 6)).toEqual({ cols: 6, h: null });
  });
  it("reads a saved width and height", () => {
    expect(reportGeometry({ cols: 8, h: 420 }, 6)).toEqual({ cols: 8, h: 420 });
  });
  it("keeps a height-less saved width", () => {
    expect(reportGeometry({ cols: 4 }, 12)).toEqual({ cols: 4, h: null });
  });
});

describe("drag helpers", () => {
  it("columnPitch adds the gap to the grid width and divides by 12", () => {
    expect(columnPitch(1200, 0)).toBe(100);
    expect(columnPitch(1232, 16)).toBe(104);
    expect(columnPitch(0, 16)).toBe(0);
  });
  it("colsForDrag turns a width change into columns", () => {
    expect(colsForDrag(300, 100, 100)).toBe(4);
    expect(colsForDrag(300, -400, 100)).toBe(1);
  });
  it("heightForDrag clamps to the height range", () => {
    expect(heightForDrag(260, 40)).toBe(300);
    expect(heightForDrag(260, -1000)).toBe(MIN_H);
    expect(heightForDrag(1500, 1000)).toBe(MAX_H);
  });
  it("sameDim compares both values and treats a missing value as different", () => {
    expect(sameDim({ cols: 4, h: 260 }, { cols: 4, h: 260 })).toBe(true);
    expect(sameDim({ cols: 4, h: 260 }, { cols: 4, h: null })).toBe(false);
    expect(sameDim({ cols: 4, h: 260 }, null)).toBe(false);
  });
});

describe("widgetDim", () => {
  it("keeps the height null until the owner drags it", () => {
    expect(widgetDim(null, "large")).toEqual({ cols: 6, h: null });
    expect(widgetDim({ cols: 9 }, "small")).toEqual({ cols: 9, h: null });
  });

  it("reads a saved height and clamps it", () => {
    expect(widgetDim({ cols: 4, h: 500 }, "small")).toEqual({ cols: 4, h: 500 });
    expect(widgetDim({ cols: 4, h: 99999 }, "small")).toEqual({ cols: 4, h: MAX_H });
  });
});
