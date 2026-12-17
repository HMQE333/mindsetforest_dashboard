/**
 * Free size for every Workspace card: a width in grid columns (1–12, on screens md and up)
 * and a height in pixels. A null geometry falls back to the card's old preset size, so
 * nothing changes for cards that were never resized.
 */
export type Geometry = { cols: number; h: number };

export const MIN_COLS = 1;
export const MAX_COLS = 12;
export const MIN_H = 120;
export const MAX_H = 1600;

/** The old presets as columns (12-column grid), used when a card has no saved geometry. */
export const PRESET_COLS = { small: 3, medium: 4, large: 6, wide: 12 } as const;
export type Preset = keyof typeof PRESET_COLS;

const clampInt = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === "number" && Number.isFinite(v) ? Math.round(v) : fallback;
  return Math.max(min, Math.min(max, n));
};

/** Any stored or dragged value, forced into the allowed range. */
export function clampGeometry(g: Partial<Geometry> | null | undefined, fallback: Geometry): Geometry {
  return {
    cols: clampInt(g?.cols, MIN_COLS, MAX_COLS, fallback.cols),
    h: clampInt(g?.h, MIN_H, MAX_H, fallback.h),
  };
}

/** Columns for a width in pixels, given the pixel width of one column. */
export function colsFromWidth(widthPx: number, colPx: number): number {
  if (!(colPx > 0)) return MIN_COLS;
  return clampInt(widthPx / colPx, MIN_COLS, MAX_COLS, MIN_COLS);
}

/** The geometry a card has when nothing was saved: its old preset, with a height that fits its size. */
export function presetGeometry(size: Preset, defaultH = 260): Geometry {
  return { cols: PRESET_COLS[size], h: defaultH };
}
