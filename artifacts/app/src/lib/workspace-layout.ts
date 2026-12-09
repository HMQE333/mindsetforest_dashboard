/**
 * Workspace layout: which widgets show, in what order, at what size. Stored
 * in user_onboarding.preferences.workspace (read-merge-write, like every
 * preference). Everything here is pure so the edit mode can be tested.
 */

export type WidgetId = "waiting" | "agents" | "next" | "feed" | "remember" | "smart";
export type WidgetSize = "medium" | "large" | "wide";

export interface WidgetSlot { id: WidgetId; size: WidgetSize; hidden: boolean }
export interface WorkspaceLayout { v: 1; widgets: WidgetSlot[] }

export interface WidgetMeta { title: string; description: string; sizes: WidgetSize[] }

export const WIDGETS: Record<WidgetId, WidgetMeta> = {
  waiting: { title: "Waiting on you", description: "Questions and approvals from your agents", sizes: ["medium", "large", "wide"] },
  agents: { title: "Agents", description: "Tasks and AI conversations at work", sizes: ["medium", "large", "wide"] },
  next: { title: "Next actions", description: "Suggested next steps per project", sizes: ["medium", "large", "wide"] },
  feed: { title: "My Feed", description: "Discoveries your agents picked for you", sizes: ["large", "wide"] },
  remember: { title: "Remember", description: "Upcoming reminders", sizes: ["medium", "large"] },
  smart: { title: "Smart notes", description: "Archive notes with a purpose", sizes: ["medium", "large", "wide"] },
};

export const DEFAULT_LAYOUT: WorkspaceLayout = {
  v: 1,
  widgets: [
    { id: "waiting", size: "large", hidden: false },
    { id: "agents", size: "large", hidden: false },
    { id: "feed", size: "wide", hidden: false },
    { id: "next", size: "large", hidden: false },
    { id: "remember", size: "medium", hidden: false },
    { id: "smart", size: "medium", hidden: false },
  ],
};

const IDS = Object.keys(WIDGETS) as WidgetId[];
const isId = (v: unknown): v is WidgetId => typeof v === "string" && (IDS as string[]).includes(v);

/** Whatever was stored (or nothing) as a valid layout: unknown widgets dropped, missing ones appended, sizes checked. */
export function normalizeLayout(raw: unknown): WorkspaceLayout {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { widgets?: unknown }).widgets)
    ? ((raw as { widgets: unknown[] }).widgets)
    : null;
  if (!list) return cloneDefault();
  const out: WidgetSlot[] = [];
  for (const w of list) {
    if (!w || typeof w !== "object") continue;
    const { id, size, hidden } = w as Record<string, unknown>;
    if (!isId(id) || out.some((x) => x.id === id)) continue;
    const sizes = WIDGETS[id].sizes;
    out.push({
      id,
      size: sizes.includes(size as WidgetSize) ? (size as WidgetSize) : defaultSlot(id).size,
      hidden: hidden === true,
    });
  }
  for (const d of DEFAULT_LAYOUT.widgets) if (!out.some((x) => x.id === d.id)) out.push({ ...d });
  return { v: 1, widgets: out };
}

export type LayoutAction =
  | { type: "move"; from: WidgetId; to: WidgetId }
  | { type: "shift"; id: WidgetId; by: -1 | 1 }
  | { type: "resize"; id: WidgetId }
  | { type: "hide"; id: WidgetId }
  | { type: "show"; id: WidgetId }
  | { type: "reset" };

export function layoutReducer(state: WorkspaceLayout, action: LayoutAction): WorkspaceLayout {
  const list = state.widgets;
  switch (action.type) {
    case "move": {
      const a = list.findIndex((w) => w.id === action.from);
      const b = list.findIndex((w) => w.id === action.to);
      if (a < 0 || b < 0 || a === b) return state;
      const next = [...list];
      const [w] = next.splice(a, 1);
      next.splice(b, 0, w);
      return { ...state, widgets: next };
    }
    case "shift": {
      // Among the widgets on screen: hidden ones are skipped over, not swapped with.
      const shown = list.filter((w) => !w.hidden);
      const i = shown.findIndex((w) => w.id === action.id);
      const j = i + action.by;
      if (i < 0 || j < 0 || j >= shown.length) return state;
      return layoutReducer(state, { type: "move", from: action.id, to: shown[j].id });
    }
    case "resize":
      return patch(state, action.id, (w) => {
        const sizes = WIDGETS[w.id].sizes;
        return { ...w, size: sizes[(sizes.indexOf(w.size) + 1) % sizes.length] };
      });
    case "hide":
      return patch(state, action.id, (w) => ({ ...w, hidden: true }));
    case "show":
      return patch(state, action.id, (w) => ({ ...w, hidden: false }));
    case "reset":
      return cloneDefault();
  }
}

export const visibleWidgets = (layout: WorkspaceLayout) => layout.widgets.filter((w) => !w.hidden);
export const hiddenWidgets = (layout: WorkspaceLayout) => layout.widgets.filter((w) => w.hidden);
export const sameLayout = (a: WorkspaceLayout, b: WorkspaceLayout) => JSON.stringify(a) === JSON.stringify(b);

/** Grid spans on a 12-column desktop grid, 6 on tablets, 1 on phones. */
export const SIZE_SPAN: Record<WidgetSize, string> = {
  medium: "col-span-1 md:col-span-3 xl:col-span-4",
  large: "col-span-1 md:col-span-6 xl:col-span-6",
  wide: "col-span-1 md:col-span-6 xl:col-span-12",
};
export const SIZE_LABEL: Record<WidgetSize, string> = { medium: "Medium", large: "Large", wide: "Wide" };

function patch(state: WorkspaceLayout, id: WidgetId, fn: (w: WidgetSlot) => WidgetSlot): WorkspaceLayout {
  if (!state.widgets.some((w) => w.id === id)) return state;
  return { ...state, widgets: state.widgets.map((w) => (w.id === id ? fn(w) : w)) };
}
const defaultSlot = (id: WidgetId) => DEFAULT_LAYOUT.widgets.find((w) => w.id === id)!;
const cloneDefault = (): WorkspaceLayout => ({ v: 1, widgets: DEFAULT_LAYOUT.widgets.map((w) => ({ ...w })) });
