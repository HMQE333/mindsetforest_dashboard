/**
 * Free size for every Workspace card: a width in grid columns (1–12, on screens md and up)
 * and a height in pixels. h is absent until the owner drags the height, so the content decides
 * (same as before free size). A null geometry falls back to the card's old preset width.
 */
export type Geometry = { cols: number; h?: number };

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
export function clampGeometry(g: Partial<Geometry> | null | undefined, fallback: Required<Geometry>): Required<Geometry> {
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
export function presetGeometry(size: Preset, defaultH = 260): Required<Geometry> {
  return { cols: PRESET_COLS[size], h: defaultH };
}

/** A width and height as the resize handles edit them. h null means the content decides (reports only). */
export type Dim = { cols: number; h: number | null };

/** Two dimensions are the same (a null b is never the same). */
export function sameDim(a: Dim, b: Dim | null | undefined): boolean {
  return !!b && a.cols === b.cols && a.h === b.h;
}

/** Pixel pitch of one column: the column plus its gap, so a card spanning n columns is n * pitch - gap wide. */
export function columnPitch(gridWidthPx: number, gapPx: number): number {
  if (!(gridWidthPx > 0)) return 0;
  return (gridWidthPx + Math.max(0, gapPx)) / MAX_COLS;
}

/** Columns for a card dragged from startWidthPx by dxPx. */
export function colsForDrag(startWidthPx: number, dxPx: number, pitchPx: number): number {
  return colsFromWidth(startWidthPx + dxPx, pitchPx);
}

/** Height in px for a card dragged from startH by dyPx, inside the allowed range. */
export function heightForDrag(startH: number, dyPx: number): number {
  return clampGeometry({ h: startH + dyPx }, { cols: MIN_COLS, h: startH }).h;
}

/** A widget's effective geometry: its saved one, or its old preset when nothing was saved. */
export function widgetGeometry(stored: Partial<Geometry> | null | undefined, size: Preset): Required<Geometry> {
  return clampGeometry(stored, presetGeometry(size));
}

/**
 * A widget's width and height as the resize handles edit them. The width falls back to the old
 * preset; the height stays null (content decides) until the owner drags it.
 */
export function widgetDim(stored: Partial<Geometry> | null | undefined, size: Preset): Dim {
  const cols = clampInt(stored?.cols, MIN_COLS, MAX_COLS, PRESET_COLS[size]);
  const h = typeof stored?.h === "number" ? clampGeometry({ h: stored.h }, { cols, h: MIN_H }).h : null;
  return { cols, h };
}

/**
 * A report's effective geometry. Width defaults to defaultCols (12 alone, 6 among several);
 * height stays null (auto) until the owner drags the bottom edge.
 */
export function reportGeometry(stored: Partial<Geometry> | null | undefined, defaultCols: number): Dim {
  const cols = clampInt(stored?.cols, MIN_COLS, MAX_COLS, defaultCols);
  const h = typeof stored?.h === "number" ? clampGeometry({ h: stored.h }, { cols, h: MIN_H }).h : null;
  return { cols, h };
}
