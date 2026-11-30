/**
 * The shape (width / height) of each picture, remembered on this device. A mosaic tile reserves
 * that shape before the picture loads, so the columns do not reflow when it arrives. A picture
 * never seen before gets a neutral shape and is remembered the moment it loads.
 */
const KEY = "mf.imageRatios";
const DEFAULT = 4 / 3;
const MIN = 0.5;
const MAX = 2.2;

let cache: Record<string, number> | null = null;
function load(): Record<string, number> {
  if (cache) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, number>;
  } catch {
    cache = {};
  }
  return cache;
}

const clamp = (r: number) => Math.min(MAX, Math.max(MIN, r));

/** The shape to reserve for this picture: the remembered one, else a neutral default. */
export function ratioFor(url: string): number {
  return load()[url] ?? DEFAULT;
}

/** Remember a loaded picture's shape (once per URL; a broken or zero size is ignored). */
export function rememberRatio(url: string, width: number, height: number): void {
  if (!(width > 0) || !(height > 0)) return;
  const r = clamp(width / height);
  const all = load();
  if (all[url] !== undefined && Math.abs(all[url] - r) < 0.01) return;
  all[url] = Math.round(r * 1000) / 1000;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* full or private: the shape is kept for this visit only */
  }
}
