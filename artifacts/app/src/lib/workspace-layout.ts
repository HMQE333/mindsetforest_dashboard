/**
 * Workspace layout over the workspace_widgets rows: which widgets show, in
 * what order, at what size. There is no predefined widget list and no default
 * layout: a row is the whole truth (position, size, hidden). Everything here is
 * pure so the edit mode can be tested.
 */
import { SIZE_LABEL_OF, WIDGET_SIZES, type WidgetSize } from "./workspace-widget-spec";

export interface LayoutRow {
  id: string;
  position: number;
  size: WidgetSize;
  hidden: boolean;
  created_at?: string;
}

/** One row's change, written as-is to workspace_widgets. */
export type LayoutChange = { id: string; position?: number; size?: WidgetSize; hidden?: boolean };

/** Grid spans on a 12-column desktop grid, 6 on tablets, 1 on phones. */
export const SIZE_SPAN: Record<WidgetSize, string> = {
  small: "col-span-1 md:col-span-3 xl:col-span-3",
  medium: "col-span-1 md:col-span-3 xl:col-span-4",
  large: "col-span-1 md:col-span-6 xl:col-span-6",
  wide: "col-span-1 md:col-span-6 xl:col-span-12",
};
export const SIZE_LABEL = SIZE_LABEL_OF;

/** The order on screen: position, then the older widget first. */
export function orderWidgets<T extends LayoutRow>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => a.position - b.position || (a.created_at ?? "").localeCompare(b.created_at ?? "") || a.id.localeCompare(b.id));
}

export const visibleWidgets = <T extends LayoutRow>(rows: readonly T[]) => orderWidgets(rows).filter((w) => !w.hidden);
export const hiddenWidgets = <T extends LayoutRow>(rows: readonly T[]) => orderWidgets(rows).filter((w) => w.hidden);

/** Position changes that put the rows in the given order as 0..n-1; only rows whose position moves are returned. */
function renumber<T extends LayoutRow>(ordered: readonly T[]): LayoutChange[] {
  const out: LayoutChange[] = [];
  ordered.forEach((w, i) => { if (w.position !== i) out.push({ id: w.id, position: i }); });
  return out;
}

/** Drag: the widget `from` takes the place of `to` (the others move along). Empty when nothing moves. */
export function reorderChanges<T extends LayoutRow>(rows: readonly T[], from: string, to: string): LayoutChange[] {
  const list = orderWidgets(rows);
  const a = list.findIndex((w) => w.id === from);
  const b = list.findIndex((w) => w.id === to);
  if (a < 0 || b < 0 || a === b) return [];
  const next = [...list];
  const [w] = next.splice(a, 1);
  next.splice(b, 0, w);
  return renumber(next);
}

/** Arrows: swap with the neighbour among the widgets on screen; hidden ones are skipped over. Empty at the ends. */
export function shiftChanges<T extends LayoutRow>(rows: readonly T[], id: string, by: -1 | 1): LayoutChange[] {
  const shown = visibleWidgets(rows);
  const i = shown.findIndex((w) => w.id === id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= shown.length) return [];
  return reorderChanges(rows, id, shown[j].id);
}

/** The size after this one, in cycle order. */
export function nextSize(size: WidgetSize): WidgetSize {
  return WIDGET_SIZES[(WIDGET_SIZES.indexOf(size) + 1) % WIDGET_SIZES.length];
}

export const resizeChange = (w: LayoutRow): LayoutChange => ({ id: w.id, size: nextSize(w.size) });

/** Desktop column counts of the presets (12-column grid): the drag handle snaps to the nearest one. */
export const SIZE_COLUMNS: Record<WidgetSize, number> = { small: 3, medium: 4, large: 6, wide: 12 };

/** The preset whose column count is nearest to a dragged width (in grid columns, may be fractional). */
export function snapSize(columns: number): WidgetSize {
  let best: WidgetSize = "small";
  for (const size of WIDGET_SIZES) {
    if (Math.abs(SIZE_COLUMNS[size] - columns) < Math.abs(SIZE_COLUMNS[best] - columns)) best = size;
  }
  return best;
}

/** A change that sets a size directly (the drag handle), or no change when it is already that size. */
export const sizeChange = (w: LayoutRow, size: WidgetSize): LayoutChange[] =>
  size === w.size ? [] : [{ id: w.id, size }];
export const hideChange = (id: string): LayoutChange => ({ id, hidden: true });
export const showChange = (id: string): LayoutChange => ({ id, hidden: false });

/** Apply changes to rows (for an optimistic update). Rows are not mutated. */
export function applyChanges<T extends LayoutRow>(rows: readonly T[], changes: readonly LayoutChange[]): T[] {
  return rows.map((w) => {
    const c = changes.filter((x) => x.id === w.id);
    if (!c.length) return w;
    const next = { ...w };
    for (const x of c) {
      if (x.position !== undefined) next.position = x.position;
      if (x.size !== undefined) next.size = x.size;
      if (x.hidden !== undefined) next.hidden = x.hidden;
    }
    return next;
  });
}

/** Position for a widget added at the end of the list. */
export function nextPosition(rows: readonly LayoutRow[]): number {
  return rows.reduce((m, w) => Math.max(m, w.position + 1), 0);
}
