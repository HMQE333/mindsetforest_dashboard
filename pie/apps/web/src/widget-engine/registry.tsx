import type { ComponentType } from "react";
import type { Widget, WidgetSize, WidgetType } from "@/core/types";
import {
  AgentsWidget, CounterWidget, FeedWidget, InsightsWidget, LearnWidget, ListWidget, NextActionsWidget, NoteWidget,
  ProgressWidget, ProjectsWidget, QuickActionsWidget, RememberWidget, TodayWidget,
} from "@/widgets/builtin";

/**
 * The only components a widget can render. A configuration (from the user, the
 * chat or an MCP agent) picks one of these by name and fills declared fields;
 * it can never ship its own markup, styles or code.
 */
export interface WidgetDef {
  label: string;
  description: string;
  sizes: WidgetSize[];
  component: ComponentType<{ widget: Widget; compact: boolean }>;
  source: "builtin" | "tag_query" | "metric" | "note";
  sheet?: "feed" | "today" | "remember" | "notes";
}

export const REGISTRY: Partial<Record<WidgetType, WidgetDef>> = {
  learn: { label: "Learn", description: "Continue your courses", sizes: ["medium", "large"], component: LearnWidget, source: "builtin" },
  projects: { label: "Projects", description: "Progress you set yourself", sizes: ["medium", "large"], component: ProjectsWidget, source: "builtin" },
  remember: { label: "Remember", description: "Commitments and dates", sizes: ["small", "medium", "large"], component: RememberWidget, source: "builtin", sheet: "remember" },
  feed: { label: "My Feed", description: "Curated discoveries", sizes: ["large", "wide"], component: FeedWidget, source: "builtin", sheet: "feed" },
  today: { label: "Today", description: "Where your time went", sizes: ["medium", "large", "wide"], component: TodayWidget, source: "builtin", sheet: "today" },
  "next-actions": { label: "Next actions", description: "Suggested from repos, AI conversations and notes", sizes: ["medium", "large", "wide"], component: NextActionsWidget, source: "builtin" },
  agents: { label: "AI Agents", description: "What your agents are doing", sizes: ["medium", "large"], component: AgentsWidget, source: "builtin" },
  list: { label: "List", description: "Notes matching tags", sizes: ["small", "medium", "large"], component: ListWidget, source: "tag_query", sheet: "notes" },
  checklist: { label: "Checklist", description: "Notes as a checklist", sizes: ["small", "medium"], component: ListWidget, source: "tag_query" },
  counter: { label: "Counter", description: "Tap to count a metric", sizes: ["small"], component: CounterWidget, source: "metric" },
  progress: { label: "Progress", description: "A metric against a goal", sizes: ["small", "medium"], component: ProgressWidget, source: "metric" },
  note: { label: "Note", description: "One note on Home", sizes: ["small", "medium", "large"], component: NoteWidget, source: "note" },
  "quick-actions": { label: "Quick actions", description: "Shortcuts", sizes: ["small"], component: QuickActionsWidget, source: "builtin" },
  insights: { label: "Insights", description: "Observations and open hypotheses", sizes: ["medium", "large"], component: InsightsWidget, source: "builtin" },
};

/** Grid spans: 12 columns on desktop, 6 on tablet, 2 on phones. */
export const SPAN: Record<WidgetSize, string> = {
  small: "col-span-1 md:col-span-2 xl:col-span-3",
  medium: "col-span-2 md:col-span-3 xl:col-span-4",
  large: "col-span-2 md:col-span-6 xl:col-span-6",
  wide: "col-span-2 md:col-span-6 xl:col-span-12",
};
