import { z } from "zod";

/**
 * The note is the universal object. Its parts are kept apart on purpose:
 *   content      - what was written or imported (data)
 *   tags/meta    - what it means
 *   intelligence - instructions for AI, written by the user only
 *   view         - how it is shown
 *   policy       - who may change it and how
 * Imported and AI text is marked by `origin` and never becomes an instruction.
 */
export const Origin = z.enum(["user", "ai", "agent", "import", "demo"]);
export type Origin = z.infer<typeof Origin>;

export const Accent = z.enum(["violet", "magenta", "cyan", "mint", "amber", "coral", "indigo", "neutral"]);
export type Accent = z.infer<typeof Accent>;

export const NoteIntelligence = z.object({
  purpose: z.string().max(500).optional(),
  aiReadInstruction: z.string().max(2000).optional(),
  aiWriteInstruction: z.string().max(2000).optional(),
  contextRelevance: z.enum(["always", "when-related", "never"]).default("when-related"),
  sources: z.object({ tags: z.array(z.string()).default([]), periodDays: z.number().int().positive().optional() }).optional(),
  updatePolicy: z.object({
    mode: z.enum(["manual", "scheduled", "on-change"]),
    frequency: z.enum(["hourly", "daily", "weekly"]).optional(),
    preserveAcceptedItems: z.boolean().default(true),
  }).optional(),
});
export type NoteIntelligence = z.infer<typeof NoteIntelligence>;

export const NoteVersion = z.object({ at: z.string(), title: z.string(), body: z.string(), by: Origin });
export type NoteVersion = z.infer<typeof NoteVersion>;

export const Note = z.object({
  id: z.string(),
  title: z.string().max(200),
  body: z.string().max(100_000).default(""),
  tags: z.array(z.string()).default([]),
  links: z.array(z.string().url()).default([]),
  related: z.array(z.string()).default([]),
  meta: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
  origin: Origin,
  source: z.string().optional(),
  validUntil: z.string().optional(),
  intelligence: NoteIntelligence.optional(),
  pinnedWidgetId: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  history: z.array(NoteVersion).default([]),
});
export type Note = z.infer<typeof Note>;

/** A tag can carry meaning and behaviour, never permissions. */
export const Tag = z.object({
  name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  meaning: z.string().max(300).default(""),
  classifyInstruction: z.string().max(1000).optional(),
  accent: Accent.default("neutral"),
  defaultView: z.enum(["list", "board", "gallery", "compact"]).default("list"),
  inContext: z.boolean().default(false),
  contextPriority: z.number().min(0).max(1).default(0.5),
  contextTtlDays: z.number().int().positive().optional(),
});
export type Tag = z.infer<typeof Tag>;

// ---- Widgets: declarative only. No HTML, CSS or code from agents. ----
export const WidgetType = z.enum([
  "learn", "projects", "remember", "feed", "today", "agents",
  "list", "checklist", "next-actions", "progress", "counter", "note", "insights", "quick-actions", "gallery", "timeline",
]);
export type WidgetType = z.infer<typeof WidgetType>;

export const WidgetSource = z.discriminatedUnion("type", [
  z.object({ type: z.literal("builtin") }),
  z.object({ type: z.literal("note"), noteId: z.string() }),
  z.object({ type: z.literal("tag_query"), tags: z.array(z.string()).min(1), limit: z.number().int().min(1).max(50).default(5) }),
  z.object({ type: z.literal("metric"), metric: z.string() }),
]);
export type WidgetSource = z.infer<typeof WidgetSource>;

export const WidgetSize = z.enum(["small", "medium", "large", "wide"]);
export type WidgetSize = z.infer<typeof WidgetSize>;

export const Widget = z.object({
  id: z.string(),
  title: z.string().max(60),
  type: WidgetType,
  source: WidgetSource,
  size: WidgetSize,
  appearance: z.object({ accent: Accent.default("violet"), showTitle: z.boolean().default(true) }).default({ accent: "violet", showTitle: true }),
  pinned: z.boolean().default(true),
  hidden: z.boolean().default(false),
  createdBy: Origin.default("user"),
});
export type Widget = z.infer<typeof Widget>;

// ---- Structured records ----
export interface Course {
  id: string; title: string; provider: string; thumb: Accent; glyph: string;
  lesson: string; lessonMinutes: number; progress: number;
  nextLessons: string[]; concepts: string[]; harness: "synced" | "pending" | "not-exported";
}

/** Where a suggested next action came from. Shown on every suggestion. */
export type SuggestionSource = "github" | "conversation" | "notes";

export interface NextActionSuggestion {
  id: string; text: string; why: string; source: SuggestionSource; ref: string;
  status: "open" | "accepted" | "dismissed";
}

export interface ProjectSources {
  repo?: { name: string; branch: string; commits: { sha: string; msg: string; at: string }[]; open: string[] };
  /** Conversations with other AI tools that are working on this project right now. */
  sessions: { id: string; agent: string; title: string; summary: string; at: string; status: "active" | "idle" | "done"; pending: string[] }[];
}

export interface Project {
  id: string; name: string; icon: string; accent: Accent; progress: number; // set by the user, never guessed
  description: string; focus: string; nextAction: string;
  state: string; decisions: string[]; questions: string[]; agentTasks: string[]; activity: string[];
  sources?: ProjectSources;
  suggestions?: NextActionSuggestion[];
}

export interface Reminder {
  id: string; title: string; due?: string; priority: "low" | "normal" | "high";
  status: "open" | "done" | "archived"; source: Origin; note?: string;
}

export interface FeedItem {
  id: string; title: string; kind: "video" | "podcast" | "article" | "course" | "concept" | "rediscover";
  source: string; minutes?: number; category: string; reason: string; url: string;
  accent: Accent; sample: true | false; feedback?: "more" | "less"; dismissed?: boolean; saved?: boolean;
}

export const ContextKind = z.enum([
  "identity", "aspiration", "goal", "project", "interest", "temporary", "learning", "question", "commitment", "observation", "hypothesis",
]);
export type ContextKind = z.infer<typeof ContextKind>;
export const Certainty = z.enum(["verified", "declared", "observed", "plan", "interpretation", "hypothesis"]);
export type Certainty = z.infer<typeof Certainty>;

export interface ContextEntry {
  id: string; kind: ContextKind; text: string; certainty: Certainty; origin: Origin;
  enabled: boolean; expiresAt?: string; updatedAt: string; tags: string[];
}

export type ActivityCategory = "work" | "learning" | "creation" | "exercise" | "entertainment" | "delegating";
export interface Activity {
  id: string; category: ActivityCategory; label: string; start: string; minutes: number;
  measure: "measured" | "manual" | "estimate"; source: string;
}

export interface MetricEntry { id: string; metric: string; value: number; unit: string; at: string; origin: Origin }

export interface AgentTask {
  id: string; agent: string; title: string; status: "queued" | "running" | "done" | "failed"; updatedAt: string; result?: string;
}

export interface ChatMessage {
  id: string; role: "user" | "system"; text: string; at: string;
  ops?: { label: string; detail: string; icon: string }[]; undoId?: string; undone?: boolean; suggestions?: string[];
}

export interface AppState {
  version: 1;
  notes: Note[]; tags: Tag[]; widgets: Widget[];
  courses: Course[]; projects: Project[]; reminders: Reminder[]; feed: FeedItem[];
  context: ContextEntry[]; activity: Activity[]; metrics: MetricEntry[]; agents: AgentTask[];
  chat: ChatMessage[];
  audit: { at: string; actor: string; action: string; target: string }[];
}
