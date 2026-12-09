/**
 * Smart notes: a type of Archive note. archive_blocks.smart holds what the
 * note is for and what AI should do with it; NULL is an ordinary note.
 *
 * Only the user writes these (the note's edit dialog). Agents read them
 * through the MCP server and never write them
 * (supabase/migrations/20261210130000_agent_work.sql). The instructions are
 * his own words about the note, kept apart from the note's text: anything
 * imported into the note is data, these are the only instructions.
 *
 * Pure: no React, no Supabase.
 */
import { normaliseTag } from "./archive-tags";

export const SMART_UPDATE_MODES = ["manual", "scheduled", "on-change"] as const;
export type SmartUpdateMode = (typeof SMART_UPDATE_MODES)[number];
export const SMART_FREQUENCIES = ["daily", "weekly"] as const;
export type SmartFrequency = (typeof SMART_FREQUENCIES)[number];
export const SMART_CONTEXTS = ["always", "related", "never"] as const;
export type SmartContext = (typeof SMART_CONTEXTS)[number];

export const SMART_PURPOSE_MAX = 500;
export const SMART_INSTRUCTION_MAX = 2000;
export const SMART_TAGS_MAX = 50;
export const SMART_PERIOD_MAX_DAYS = 3650;

export interface SmartNote {
  purpose: string;
  /** What AI should do when it reads this note. */
  read_instruction: string;
  /** What AI should do when it writes into this note. */
  write_instruction: string;
  /** Which notes feed it: those with these tags, from the last `period_days` days. */
  sources: { tags: string[]; period_days?: number };
  update: { mode: SmartUpdateMode; frequency?: SmartFrequency };
  /** When the note goes into AI context: always, when related, or never. */
  context: SmartContext;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max).trim() : "");

const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T | undefined =>
  typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;

/** Source tags read with the archive's tag rules: normalised, each once, in order, at most SMART_TAGS_MAX. */
export function smartTags(raw: Iterable<unknown>): string[] {
  const out: string[] = [];
  for (const r of raw) {
    if (typeof r !== "string") continue;
    const tag = normaliseTag(r);
    if (tag && !out.includes(tag)) out.push(tag);
    if (out.length >= SMART_TAGS_MAX) break;
  }
  return out;
}

/** "Książki, #projekty/RybiaPaka" -> ["książki", "projekty/rybiapaka"]. */
export const smartTagsFromInput = (input: string): string[] => smartTags(input.split(","));

/** A whole number of days, 1..SMART_PERIOD_MAX_DAYS, or undefined. */
function periodDays(v: unknown): number | undefined {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) return undefined;
  const d = Math.round(n);
  return d >= 1 ? Math.min(d, SMART_PERIOD_MAX_DAYS) : undefined;
}

/**
 * The stored value as a SmartNote, or null for an ordinary note (NULL, or
 * anything that is not an object). Unknown keys are dropped, texts trimmed and
 * cut to their limits, unknown choices fall back to the defaults (manual,
 * related). A frequency only belongs to a scheduled update.
 */
export function parseSmart(raw: unknown): SmartNote | null {
  if (!isObject(raw)) return null;
  const sources = isObject(raw.sources) ? raw.sources : {};
  const update = isObject(raw.update) ? raw.update : {};
  const mode = oneOf(update.mode, SMART_UPDATE_MODES) ?? "manual";
  const out: SmartNote = {
    purpose: text(raw.purpose, SMART_PURPOSE_MAX),
    read_instruction: text(raw.read_instruction, SMART_INSTRUCTION_MAX),
    write_instruction: text(raw.write_instruction, SMART_INSTRUCTION_MAX),
    sources: { tags: Array.isArray(sources.tags) ? smartTags(sources.tags) : [] },
    update: { mode },
    context: oneOf(raw.context, SMART_CONTEXTS) ?? "related",
  };
  const days = periodDays(sources.period_days);
  if (days !== undefined) out.sources.period_days = days;
  if (mode === "scheduled") out.update.frequency = oneOf(update.frequency, SMART_FREQUENCIES) ?? "weekly";
  return out;
}

/** What is written to archive_blocks.smart: the validated shape in a fixed key order, or null. */
export function serializeSmart(s: SmartNote | null | undefined): SmartNote | null {
  return s ? parseSmart(s) : null;
}

/** Whether two stored values say the same (so an edit that changed nothing does not write the column). */
export const sameSmart = (a: unknown, b: unknown): boolean =>
  JSON.stringify(parseSmart(a)) === JSON.stringify(parseSmart(b));

export const isSmartNote = (b: { smart?: unknown }): boolean => isObject(b.smart);

/** The edit dialog's fields, as typed. */
export interface SmartDraft {
  on: boolean;
  purpose: string;
  read_instruction: string;
  write_instruction: string;
  /** Comma separated, as typed. */
  tags: string;
  /** Days as typed; "" means no limit. */
  period_days: string;
  mode: SmartUpdateMode;
  frequency: SmartFrequency;
  context: SmartContext;
}

export function draftFromSmart(s: SmartNote | null | undefined): SmartDraft {
  const p = parseSmart(s);
  return {
    on: !!p,
    purpose: p?.purpose ?? "",
    read_instruction: p?.read_instruction ?? "",
    write_instruction: p?.write_instruction ?? "",
    tags: p?.sources.tags.join(", ") ?? "",
    period_days: p?.sources.period_days ? String(p.sources.period_days) : "",
    mode: p?.update.mode ?? "manual",
    frequency: p?.update.frequency ?? "weekly",
    context: p?.context ?? "related",
  };
}

/** The value the dialog saves: null when the switch is off. */
export function smartFromDraft(d: SmartDraft): SmartNote | null {
  if (!d.on) return null;
  return parseSmart({
    purpose: d.purpose,
    read_instruction: d.read_instruction,
    write_instruction: d.write_instruction,
    sources: { tags: smartTagsFromInput(d.tags), period_days: d.period_days },
    update: { mode: d.mode, frequency: d.frequency },
    context: d.context,
  });
}

/** The badge's words: the purpose cut to `max` characters, or "Smart note". */
export function smartBadgeText(s: { purpose?: string } | null | undefined, max = 40): string {
  const p = (s?.purpose ?? "").replace(/\s+/g, " ").trim();
  if (!p) return "Smart note";
  return p.length > max ? `${p.slice(0, max - 1).trimEnd()}…` : p;
}
