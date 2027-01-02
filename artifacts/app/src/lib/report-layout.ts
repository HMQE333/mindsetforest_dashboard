/**
 * Order of Workspace report cards (publish_widget rows). The row's position is
 * the owner's layout; created_at then id break ties. Pure, so Edit mode can be
 * tested without the database.
 */
import { applyChanges, orderWidgets, reorderChanges, shiftChanges, type LayoutChange, type LayoutRow } from "./workspace-layout";

export interface ReportLayoutRow {
  id: string;
  position: number | null;
  created_at?: string;
}

const asLayout = (row: ReportLayoutRow): LayoutRow => ({
  id: row.id,
  position: row.position ?? Number.MAX_SAFE_INTEGER,
  size: "medium",
  hidden: false,
  created_at: row.created_at,
});

/** Cards in the order Workspace shows them. */
export function orderReports<T extends ReportLayoutRow>(rows: readonly T[]): T[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return orderWidgets(rows.map(asLayout)).map((r) => byId.get(r.id)!);
}

/** Drag: the card `from` takes the place of `to`. Empty when nothing moves. */
export function reorderReportChanges(rows: readonly ReportLayoutRow[], from: string, to: string): LayoutChange[] {
  return reorderChanges(rows.map(asLayout), from, to);
}

/** Arrows: swap with the neighbour. Empty at the ends. */
export function shiftReportChanges(rows: readonly ReportLayoutRow[], id: string, by: -1 | 1): LayoutChange[] {
  return shiftChanges(rows.map(asLayout), id, by);
}

/** Apply position changes for an optimistic update. Other fields stay as they are. */
export function applyReportOrder<T extends ReportLayoutRow>(rows: readonly T[], changes: readonly LayoutChange[]): T[] {
  const next = applyChanges(rows.map(asLayout), changes);
  const pos = new Map(next.map((r) => [r.id, r.position]));
  return rows.map((r) => {
    const position = pos.get(r.id);
    return position === undefined || position === r.position ? r : { ...r, position };
  });
}

/** Position for a card added at the end of the board. */
export function nextReportPosition(rows: readonly ReportLayoutRow[]): number {
  return rows.reduce((m, r) => Math.max(m, (r.position ?? -1) + 1), 0);
}
