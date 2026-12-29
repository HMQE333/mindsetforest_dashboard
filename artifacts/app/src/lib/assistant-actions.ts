import { validateWidgetSpec, type WidgetSpec } from "./workspace-widget-spec";
import { parseStats, amount, type Point } from "./stats-notes";
import type { RepeatRule } from "@/lib/reminders";
import { describeRepeat } from "@/lib/reminders";
import { CATEGORIES } from "@/lib/dashboard-data";
import type { ScopeId } from "@/lib/assistant-context";
import { parseLine } from "@/lib/planning-model";
import { replaceDashesDeep } from "@/lib/text-style";

/** Sections of the app the assistant can open with `navigate`. */
export const APP_MODULES = [
  "dashboard", "tracker", "paths", "oracle", "archive", "library", "cooking",
  "finance", "breathing", "calendar", "planning", "health", "settings",
] as const;
export type AppModule = (typeof APP_MODULES)[number];
export const MODULE_LABELS: Record<AppModule, string> = {
  dashboard: "Home", tracker: "Stats", paths: "Paths", oracle: "Oracle", archive: "Archive",
  library: "Library", cooking: "Cooking", finance: "Finance", breathing: "Breathing",
  calendar: "Calendar", planning: "Planning", health: "Health", settings: "Settings",
};
const VALID_MODULES = new Set<string>(APP_MODULES);

export const SETTINGS_TABS = [
  "profile", "context", "modules", "theme", "keybinds", "categories", "projects", "metrics", "stats-xp", "rewards",
] as const;
export type SettingsTabId = (typeof SETTINGS_TABS)[number];
const SETTINGS_TAB_LABELS: Record<SettingsTabId, string> = {
  profile: "Profile", context: "AI Context", modules: "Modules", theme: "Theme", keybinds: "Keybinds",
  categories: "Pillars", projects: "Projects", metrics: "Metrics", "stats-xp": "Stats XP", rewards: "Rewards",
};
const VALID_TABS = new Set<string>(SETTINGS_TABS);
const THEMES = ["dark", "light", "oled", "midnight", "forest", "crimson", "cyber", "sandstone", "frost", "timber"];
const ACCENTS = ["purple", "blue", "green", "orange", "pink", "red", "cyan", "gold"];
/** Modules that can be switched on/off (Home is always on). */
const TOGGLEABLE_MODULES = [
  "tracker", "paths", "oracle", "archive", "projects", "library", "cooking", "finance", "breathing",
  "calendar", "planning", "health", "monthly-focus",
];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Structured write actions the assistant can propose. These are never applied
 * automatically. The panel shows a confirm step first, and every action is
 * gated by the scope the user granted for the question (same permission model
 * as the read-only context).
 */
export type AssistantAction =
  | {
      /** One planning node: a step, or a question when its title ends in '?' (see draftLine). */
      type: "add_task";
      title: string;
      ask: boolean;
      notes?: string;
    }
  | {
      type: "add_mission";
      categoryId: string;
      title: string;
      description?: string;
      duration?: string;
      xp?: number;
    }
  | {
      /**
       * Load one of the user's saved mission presets onto Home. Replaces every
       * mission list, so it is confirmed like the others and never invented:
       * the name must match a preset listed in the dashboard context.
       */
      type: "apply_preset";
      presetName: string;
    }
  | {
      /**
       * Reset today on Home: unticks today's missions, clears today's counters
       * and drops missions added only for today (persistent ones stay; XP is
       * kept). Destructive, so it is always confirmed and only on request.
       */
      type: "reset_day";
    }
  | {
      /**
       * A reminder for the 🔔 inbox at any moment, hours or years ahead
       * ("a message from the past"). `at` is local time, "YYYY-MM-DDTHH:mm".
       */
      type: "add_reminder";
      message: string;
      /** First (or only) time; for a repeating one it may be empty. */
      at: string;
      /** Repeats: every day, chosen weekdays (0 = Sunday) or a day of the month, at a time. */
      repeat?: RepeatRule;
    }
  | {
      /**
       * Add a Workspace widget made from a declarative spec: a type, a source
       * and plain fields (lib/workspace-widget-spec.ts). Never markup or code.
       */
      type: "create_workspace_widget";
      widget: WidgetSpec;
    }
  | {
      /** Open a section of the app. Harmless and instant, so it needs no confirm step. */
      type: "navigate";
      module: AppModule;
    }
  | { /** Open the settings on a tab. Instant, no confirm. */ type: "open_settings"; tab: SettingsTabId }
  | { /** Switch the colour theme and/or accent. Instant and reversible, no confirm. */ type: "set_theme"; theme?: string; accent?: string }
  | { type: "toggle_module"; module: string; enabled: boolean }
  | { type: "uncomplete_mission"; title: string; categoryId?: string }
  | {
      type: "edit_mission";
      title: string;
      categoryId?: string;
      newTitle?: string;
      description?: string;
      duration?: string;
      xp?: number;
    }
  | { type: "remove_mission"; title: string; categoryId?: string }
  | { type: "save_preset"; name: string; emoji?: string }
  | {
      /** A NEW set of missions saved as a preset, optionally loaded onto Home right away. */
      type: "create_preset";
      name: string;
      emoji?: string;
      description?: string;
      missions: Record<string, { title: string; description?: string; duration?: string; xp: number }[]>;
      apply: boolean;
    }
  | { type: "log_stats_note"; day:string; points:Point[]; body:string }
  | { type: "log_metric"; metric: string; value: number }
  | { type: "log_path_step"; pathName: string }
  | {
      type: "create_path";
      name: string;
      diagnosis?: string;
      steps: { title: string; stage?: string | null; days?: number; xp?: number }[];
    }
  | {
      /**
       * Close an open planning node. A step is ticked; a question is settled
       * with `outcome`, the answer in the user's words, and is refused without
       * one. Verdicts are never set here: grading a guess is the user's.
       */
      type: "complete_task";
      title: string;
      outcome?: string;
      /**
       * Filled in once the reply is read (resolvePlanningCompletion): the node
       * it matched, so the confirm card names it exactly and the write hits
       * that node rather than a fresh title match.
       */
      nodeId?: string;
      ask?: boolean;
      /** The matched node's parent, so the card tells two same-titled nodes apart. */
      parentTitle?: string | null;
      /** Open options the answer drops as "chosen over" (it names one of them). */
      drops?: number;
    }
  | { type: "add_event"; title: string; date: string; time?: string; notes?: string; tag?: string }
  | { type: "add_recipe"; title: string; ingredients: string; instructions: string; servings: number; cookTime: string }
  | { type: "add_book"; books: BookDraft[] }
  | {
      /** Pages read in a book on the shelf: a reading-log entry, and the bookmark moves to `toPage` (never back). */
      type: "log_reading";
      bookTitle: string;
      toPage: number;
      fromPage?: number;
      /** The day it was read, YYYY-MM-DD; today when missing. */
      date?: string;
    }
  | { type: "add_transaction"; kind: "expense" | "income"; amount: number; title: string; category?: string; date?: string }
  | {
      /** Tick one of today's missions on Home. Matched by title against the list in the context. */
      type: "complete_mission";
      title: string;
      categoryId?: string;
    }
  | {
      type: "add_note";
      title: string;
      content: string;
      pillars?: string[];
      tags?: string[];
    }
  | {
      type: "add_mindmap_nodes";
      nodes: PlanDraft[];
    }
  | {
      /**
       * Rewrite a path's plan. The one action here that EDITS rather than
       * appends - which is the difference between an assistant that talks
       * about your plan and one that changes it while you argue.
       */
      type: "revise_path";
      pathName: string;
      /** Why it changed. Shown in the history and kept as the reason forever. */
      reason: string;
      steps: { title: string; stage?: string | null; days?: number; xp?: number }[];
      /** Optionally rewrite the binding constraint in the same move. */
      diagnosis?: string;
    }
  | {
      type: "extend_mindmap";
      attachTo: string;
      nodes: PlanDraft[];
      /**
       * Filled in once the reply is read (resolveAttachTarget): the node the
       * nodes go under, named on the card, or null when nothing matches and
       * they become new roots. Absent: not resolved (matched by title on apply).
       */
      target?: { id: string; title: string } | null;
    };

/**
 * One planning node the assistant proposes: a Step, or a Question (`ask`) when
 * its title ends in '?'. There are no levels any more; a node's role (target,
 * option, test) is its place in the tree. parentIndex points at an EARLIER
 * node of the same array.
 */
export interface PlanDraft {
  title: string;
  ask: boolean;
  parentIndex?: number;
}

/** A book the assistant puts on the Library shelf. */
export interface BookDraft {
  title: string;
  author?: string;
  status?: "to-read" | "reading" | "finished";
  totalPages?: number;
  tags?: string[];
  notes?: string;
}

export type ActionType = AssistantAction["type"];

/** Which granted scope an action needs; null means always allowed (navigation). */
export const ACTION_SCOPE: Record<ActionType, ScopeId | null> = {
  navigate: null,
  open_settings: null,
  set_theme: null,
  toggle_module: null,
  uncomplete_mission: "dashboard",
  edit_mission: "dashboard",
  remove_mission: "dashboard",
  save_preset: "dashboard",
  create_preset: "dashboard",
  // Stats is reachable from any section: "I read 30 pages" works on Home too.
  log_stats_note: null,
  log_metric: null,
  log_path_step: "paths",
  create_path: "paths",
  complete_task: "planning",
  add_event: "calendar",
  add_transaction: "finance",
  // Adding a book needs no Library context: duplicates are skipped when it runs.
  add_recipe: null,
  add_book: null,
  log_reading: "library",
  // Reminders are not tied to a section: always offered.
  add_reminder: null,
  // A Workspace widget is not tied to a section either.
  create_workspace_widget: null,
  complete_mission: "dashboard",
  add_task: "planning",
  add_mission: "dashboard",
  apply_preset: "dashboard",
  reset_day: "dashboard",
  add_note: "archive",
  add_mindmap_nodes: "planning",
  extend_mindmap: "planning",
  revise_path: "paths",
};

const WORKSPACE_WIDGET_INSTRUCTIONS =
  "- create_workspace_widget: add a widget to the user's Workspace tab. Fields: widget = {title (max 60 characters), " +
  'type, source, size (optional: "small" | "medium" | "large" | "wide", default "medium")}. ' +
  "Types: list (rows with optional thumbnail and link), checklist (rows with a done box), table (label and detail columns), " +
  "counter (one number), progress (a bar toward goal, metric source only), text (one body of text), " +
  "and the native feed, next_actions, tasks, sessions, reminders, smart_notes (each only with the source of the same name). " +
  "Sources (kind is required): " +
  '{"kind":"static","items":[{"label","detail?","done?","link?","thumb?"}],"layout?":"rows"|"cards"} ' +
  "(max 30 items; type list, checklist, table or text; layout cards draws a grid of cards with the thumbnail on top, for type list only, " +
  "good for courses or videos), " +
  '{"kind":"notes","tags":[...],"limit"} (Archive notes with those tags; list or table), ' +
  '{"kind":"smart_notes","limit"} (list or table), ' +
  '{"kind":"tasks","status?","assignee?","limit"} (list, table or counter), ' +
  '{"kind":"sessions","limit"} (list), {"kind":"reminders","limit"} (list or table), ' +
  '{"kind":"feed","status?":"new"|"saved"|"dismissed","limit"} (list), ' +
  '{"kind":"next_actions","project?","limit"} (list or table), ' +
  '{"kind":"metric","metric_id":"<uuid from the Stats list>","goal?"} (counter or progress, today\'s total). ' +
  "limit is a whole number from 1 to 50 and is always required for dynamic sources. " +
  "Links are https URLs only, max 2000 characters, no credentials. Thumbnails are https images from only these hosts: " +
  "hmqe.org, www.hmqe.org, ozmephoezqjlblamwrnk.supabase.co, i.ytimg.com, img.youtube.com, img-c.udemycdn.com; any other thumb host is refused. " +
  "Never make up a thumb: leave it out, and a card in layout cards gets the real picture of the page its link opens (link the exact course or video, not a search page; Udemy pages give none). " +
  "Text fields cannot contain < or >. " +
  "Never send HTML, CSS or code. Use it when the user asks for a list, counter, checklist, table or view of their data " +
  '("show my open tasks", "make a counter for push-ups", "list my notes tagged #learn", "a list of places with photos and links"). ' +
  "Describe the new widget in one line in your reply.";

export const ACTIONS_SENTINEL = "[[ACTIONS_ENABLED]]";

const VALID_CATEGORY_IDS = new Set(CATEGORIES.map((c) => c.id));

const PILLAR_NAMES: Record<string, string> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c.name]),
);
PILLAR_NAMES["uncategorized"] = "Uncategorized";
const VALID_PILLAR_IDS = new Set(Object.keys(PILLAR_NAMES));

/** The List's markers: an open step and an open question. */
const STEP_MARK = "\u25CB"; // ○
const QUESTION_MARK = "?";

/**
 * A planning title the assistant wrote, read with the List's own grammar
 * (parseLine) and stripped of anything that would speak for the user. The user
 * writes his own priors and answers, so "Q? ~ g" and "Q? = a" keep only the
 * bare question "Q?"; "= text" (a decision with no question) becomes a plain
 * step, as does a note-shaped line ("> x", a bare link). Markers count only
 * after the LAST '?', so "Czy X ~ N(0,1)?" stays a question. Null when nothing
 * is left.
 */
export function draftLine(raw: string): { title: string; ask: boolean } | null {
  // The List reads markers after the LAST '?', so a hedged guess or an answer
  // that itself has a '?' ("Which channel? ~ creators?") would stay in the
  // title. From the model, the first '?' followed by '~' or '=' ends the
  // question; "Czy X ~ N(0,1)?" has no '?' before its '~' and is unaffected.
  const cut = /\?\s*[~=]/.exec(raw);
  if (cut) {
    const title = raw.slice(0, cut.index + 1).trim();
    if (title.length > 1) return { title, ask: true };
  }
  const p = parseLine(raw);
  const title = p.title.trim();
  if (!title) return null;
  if (p.kind === "question") return { title, ask: true };
  // "Q? = a" settles a question: keep the question, drop the answer.
  if (p.kind === "settled") return { title, ask: title.endsWith("?") };
  return { title, ask: false };
}

/** Parse flat nodes array (with parentIndex) into a formatted tree string. */
function nodesToTreePreview(nodes: { title: string; ask?: boolean; parentIndex?: number }[]): string {
  const lines: string[] = [];
  // Each node has one parent, so walking down from the roots visits it at most
  // once; nodes caught in a parent loop (only possible in replies restored from
  // before parents had to come first) are simply not reached.
  function walk(parentIdx: number | null, depth: number) {
    nodes.forEach((n, i) => {
      if ((n.parentIndex ?? null) !== parentIdx) return;
      lines.push("  ".repeat(depth) + (n.ask ? QUESTION_MARK : STEP_MARK) + " " + n.title);
      walk(i, depth + 1);
    });
  }
  walk(null, 0);
  return lines.join("\n");
}

/** "3 steps, 1 question". */
function kindBreakdown(nodes: { ask?: boolean }[]): string {
  const questions = nodes.filter((n) => n.ask).length;
  const steps = nodes.length - questions;
  return [
    steps > 0 && `${steps} step${steps === 1 ? "" : "s"}`,
    questions > 0 && `${questions} question${questions === 1 ? "" : "s"}`,
  ].filter(Boolean).join(", ");
}

export function buildActionInstructions(scopes: ScopeId[]): string {
  const specs: string[] = [];

  specs.push(
    "- navigate: open a section of the app for the user. Field: module (one of " +
      APP_MODULES.map((m) => `"${m}" (${MODULE_LABELS[m]})`).join(", ") +
      '). Use it whenever the user asks to open / go to / show a section ("pokaż statystyki", "open finance"). ' +
      "It runs immediately without confirmation, so pair it with a one-line reply.",
  );
  specs.push(
    "- open_settings: open the settings window on a tab. Field: tab (one of " +
      SETTINGS_TABS.map((t) => `"${t}" (${SETTINGS_TAB_LABELS[t]})`).join(", ") +
      "). Runs immediately.",
  );
  specs.push(
    `- set_theme: change the look. Fields: theme (optional, one of ${THEMES.map((t) => `"${t}"`).join(", ")}), ` +
      `accent (optional, one of ${ACCENTS.map((a) => `"${a}"`).join(", ")}). Runs immediately; use when the user asks for a darker/lighter look or a colour.`,
  );
  specs.push(
    "- add_reminder: schedule a reminder the user will find in the bell inbox at a given moment, any distance ahead " +
      '(in an hour, next Monday, in 5 years). Use it when they ask to be reminded or to leave a message for their future self ' +
      '("przypomnij mi jutro o 9", "message to me in 5 years"). Fields: message (string - their words, addressed to their future self), ' +
      'at (local date-time "YYYY-MM-DDTHH:mm", worked out from Now in the context; 09:00 when they name a day but no time). ' +
      'For something that comes back ("co piątek o 18 zakupy w Auchan", "every morning", "1st of each month") add repeat: ' +
      '{"freq": "daily"|"weekly"|"monthly", "days": [0-6, 0 = Sunday] (weekly), "monthDay": 1-31 (monthly), "time": "HH:mm"}; then at may be "".',
  );
  specs.push(WORKSPACE_WIDGET_INSTRUCTIONS);
  if (scopes.includes("library")) {
    specs.push(
      '- log_reading: record pages read in a book already on the shelf ("read pages 77 to 100 of Influence"). ' +
        "Fields: bookTitle (copy the title from the Books list in the context), toPage (number, the last page read), fromPage (optional, the first page read), " +
        'date (optional "YYYY-MM-DD" when it was not today, e.g. yesterday). It is kept in the book\'s reading log, so the user can see later where each sitting began and ended. ' +
        "Use it instead of saying the book is missing when its title is anywhere in the Books or Other books lists. " +
        "If a Pages Read stat exists, also emit log_metric with the page count (toPage - fromPage + 1).",
    );
  }
  specs.push(
    '- add_recipe: only when asked to save a recipe in Cooking. Include title, ingredients (one string with quantities separated by newlines), instructions (one string with ordered steps), servings (integer), cookTime (string). Ask for missing ingredients or instructions instead of inventing them.',
    '- add_book: put one or more books on the Library shelf. Field: books (array, max 20) of { title (required, the real title), ' +
      'author (the actual author; fill it in when you know it), status (optional "to-read" | "reading" | "finished", default "to-read"), ' +
      "totalPages (optional, only if the user gave it), tags (optional, short lowercase), notes (optional, e.g. why the user wants it) }. " +
      "Books already on the shelf are skipped automatically.",
  );
  specs.push(
    `- toggle_module: show or hide a module in the navigation. Fields: module (one of ${TOGGLEABLE_MODULES.map((m) => `"${m}"`).join(", ")}), enabled (boolean).`,
  );

  if (scopes.includes("planning")) {
    specs.push(
      "- add_task: add ONE node to the user's plan in Planning (it lands on the board they have open there). " +
        'Fields: title (string, required: a step, or a question when it ends with "?"), notes (string, optional).',
    );
    specs.push(
      "- add_mindmap_nodes: create a BRAND NEW tree in Planning, for a topic that is not in the plan yet. " +
        'Field: nodes (array, max 15). Each node: title (a step, or a question when it ends with "?"), ' +
        "optional parentIndex (0-based index of an EARLIER node in this same array; roots have none). " +
        "A root is the aim; under a question put its options or the ways to find out; under a step, the steps it breaks into. " +
        'Example: "nodes":[{"title":"Reach 1,000 users"},{"title":"Which channel do we push next?","parentIndex":0},' +
        '{"title":"Creator partnerships","parentIndex":1},{"title":"Referral system","parentIndex":1}].',
    );
    specs.push(
      "- extend_mindmap: ADD nodes under an EXISTING node of the plan shown in the Planning data. " +
        'Use when the user says "add to my X plan" or names a node that is already there. ' +
        "Fields: attachTo (string: the title of the existing node to attach under; partial, case-insensitive; the board open in Planning is searched first; " +
        "with no match the nodes become new roots), nodes (array, max 15, same format as add_mindmap_nodes). " +
        'Example: {"attachTo":"Creator partnerships","nodes":[{"title":"Will creators accept CPA?"},{"title":"Contact 10 creators","parentIndex":0}]}.',
    );
    specs.push(
      "- Planning titles never carry a guess or an answer: the user writes his own priors and answers. " +
        'Do not put "~ ..." or "= ..." after a question mark (it is saved as the bare question), never answer an open [?] question for him, ' +
        "never add a node that reopens a settled [=] decision, and never re-propose an option shown as dropped [-].",
    );
  }

  if (scopes.includes("paths")) {
    specs.push(
      "- revise_path: write or rewrite the steps of an existing path. Use it when the user asks you to draft, plan, rework or fix a path's steps, " +
        '(also for an empty path) and whenever they push back on a plan ("too aggressive", "wrong order", "I can\'t do daily"). ' +
        "Do NOT reply with a plan in prose - emit this action; your prose is one or two lines on the idea behind the plan. " +
        "Fields: pathName (string, must match one of the active paths listed in the context), " +
        "reason (string, required - one short line saying what the user objected to, in their words where possible), " +
        "steps (array, max 20, IN ORDER - the complete new list, not a diff. Each: title (short handle, not an instruction), " +
        "optional stage, optional days (number of separate days to repeat it; 1 for a one-off; omit it to keep an existing step's " +
        "setting, a new step without it is a one-off), optional xp (omit it to keep an existing step's)), " +
        "diagnosis (string, optional - the one binding constraint, in one line; include it when the path has none yet, " +
        "or when the conversation established that the named obstacle was the wrong one). " +
        "Steps the user has already worked on are preserved automatically, and the whole revision is one click to undo, " +
        "so prefer proposing the honest plan over a timid edit.",
    );
  }

  if (scopes.includes("dashboard")) {
    const cats = CATEGORIES.map((c) => `"${c.id}" (${c.name})`).join(", ");
    specs.push(
      "- add_mission: add a custom mission to a dashboard category. Fields: " +
        `categoryId (one of ${cats}), title (string, required), ` +
        'description (string, optional), duration (e.g. "20 min", optional), ' +
        "xp (number, default 20).",
    );
    specs.push(
      "- apply_preset: load one of the user's SAVED mission presets onto Home (replaces every mission list there). " +
        'Use when the user asks to switch to / turn on / load a preset by name ("włącz monk mode", "load lock in"). ' +
        "Field: presetName (string - must be one of the names under \"Saved mission presets\" in the context; " +
        "never invent a preset and never use this to add single missions - that is add_mission).",
    );
    specs.push(
      "- reset_day: reset today on Home (unticks today's missions, clears today's counters, drops missions added only for today; XP is kept). " +
        'No fields. Only when the user explicitly asks to reset or restart the day ("zresetuj dzień", "reset day"); never on your own.',
    );
    specs.push(
      "- complete_mission: tick one of today's missions on Home as done (awards its XP). Fields: " +
        "title (string - copy the exact title from the \"Today's missions\" list in the context), " +
        "categoryId (optional - the id in parentheses after the pillar name). " +
        'Use when the user says they did / finished / completed a mission ("zrobiłem pompki", "I read my 20 pages"). ' +
        "Never tick a mission that is already [x]; say it is done instead. " +
        "A reported amount below what the mission's title asks is NOT the mission done: \"pracowałem 30 min\" does not finish \"2 h Deep Work\", " +
        "\"5 pompek\" does not finish \"50 pompek\". Then only log the amount (log_metric) and say how much is left; tick it only if the user says it is done.",
    );
    specs.push(
      "- uncomplete_mission: untick a mission marked [x] today (takes its XP back). Fields: title (exact title from the list), categoryId (optional).",
    );
    specs.push(
      "- edit_mission: change an existing mission. Fields: title (current exact title), categoryId (optional), " +
        "newTitle, description, duration, xp (all optional; only what changes).",
    );
    specs.push(
      "- remove_mission: delete a mission from its list. Fields: title (exact title), categoryId (optional).",
    );
    specs.push(
      "- save_preset: save the CURRENT Home missions, unchanged, as a named preset (overwrites a preset with the same name). Fields: name, emoji (optional).",
    );
    specs.push(
      "- create_preset: build a NEW set of missions (\"a balanced day\", \"monk mode\", \"przygotuj zestaw\") and save it as a preset in ONE action. " +
        `Fields: name, emoji (optional), description (optional, one line), missions (object: category id -> array of {title, xp, duration (optional), description (optional)}; ids: ${CATEGORIES.map((c) => `"${c.id}"`).join(", ")}; 1-3 missions per category), ` +
        "apply (boolean: true to also load it onto Home now, replacing the current missions; use true only when the user asked to switch/use it now). " +
        "To rebuild or replace missions NEVER emit a series of remove_mission/add_mission; use create_preset.",
    );
  }

  {
    specs.push(
      '- log_stats_note: Default for reporting completed measurements, in any language or section. Propose ONE action for ONE day. Example "Wczoraj 45 min biologii i 20 stron" => {"type":"log_stats_note","day":"yesterday","points":[{"label":"Biologia","unit":"min","value":45,"mode":"sum"},{"label":"Pages Read","unit":"pages","value":20,"mode":"sum"}]}. ' +
        "Use today, yesterday or YYYY-MM-DD. Up to 24 different points. Reuse existing labels and compatible units, invent a concise label when needed. Preserve specific subjects. Durations in min. Use sum for quantities, average for ratings (/10), last for weight, max for personal bests, count with value 1 for an occurrence. Ask for clarification if ambiguous or multiple dates. Never infer numbers, log plans, questions, negations or duplicate measurements. Confirmation saves the original message. " +
        "- log_metric: For explicit classic XP tracking or linked book/mission flows only, use log_metric instead, fields metric (exact id or label), value (positive number converted to classic unit). Never mix both types in one reply.",
    );
  }

  if (scopes.includes("paths")) {
    specs.push(
      "- log_path_step: log today's day/rep of the ACTIVE step (marked >) of a path, like the button on Home (awards its XP). Field: pathName (exact name).",
    );
    specs.push(
      "- create_path: create a new path. Fields: name, diagnosis (optional: the one binding constraint), steps (array, max 20, in order: " +
        "title, optional stage, optional days = separate days to repeat, optional xp). Prefer 4-10 concrete steps.",
    );
  }

  if (scopes.includes("planning")) {
    specs.push(
      "- complete_task: close an open node of the plan. Fields: title (exact or unambiguous part of an open [ ] or [?] title from the Planning data; " +
        'when two open nodes share that title, write "Parent > Title" with the title of the node above it), ' +
        "outcome (string: REQUIRED for an open question [?], and it is the answer in the user's own words from this conversation; " +
        "never invent, infer or guess an answer: if the user has not said it, ask them and emit nothing; leave it out for a step). " +
        "A step is ticked; a question is settled with that answer. Whether the user's guess held is theirs to grade, never yours.",
    );
  }

  if (scopes.includes("calendar")) {
    specs.push(
      '- add_event: add a calendar event. Fields: title, date ("YYYY-MM-DD"; resolve "jutro"/"tomorrow" from today\'s date in the data), time (optional "HH:MM"), notes (optional), ' +
        "tag (optional: one of the user's existing calendar tags shown in the data, [in brackets], when one fits; never invent one). " +
        "One action per event; several events -> several actions.",
    );
  }

  if (scopes.includes("finance")) {
    specs.push(
      '- add_transaction: record money in or out. Fields: kind ("expense" or "income"), amount (positive number), title, ' +
        'category (optional, prefer one of the user\'s categories listed in the data), date (optional "YYYY-MM-DD", default today).',
    );
  }

  if (scopes.includes("archive")) {
    const pillars = CATEGORIES.map((c) => `"${c.id}" (${c.name})`).join(", ") + ', "uncategorized"';
    specs.push(
      "- add_note: save a quick note to the user's archive. Fields: " +
        "title (string, required. A short descriptive title), " +
        "content (string, required. The note body; preserve the user's wording), " +
        `pillars (array of category ids; choose from ${pillars}; default ["uncategorized"]), ` +
        'tags (array of lowercase hashtag-style keywords WITHOUT the "#" prefix, e.g. ["idea","trading"]). ' +
        'The note is automatically tagged "ainote". Do NOT add that tag yourself. ' +
        "Use this whenever the user asks you to save/note/jot down/remember something.",
    );
  }

  if (specs.length === 0) return "";

  return [
    ACTIONS_SENTINEL,
    "",
    "=== ACTIONS YOU CAN PROPOSE ===",
    "You can also take actions on the user's behalf, but ONLY when the user clearly asks you to create or add something. Nothing is saved automatically. The user must confirm every action first.",
    "",
    "When (and only when) the user asks you to create/add something you support, first give a short normal reply, then append a single fenced block exactly like this:",
    "```action",
    '[{"type":"add_task","title":"Draft the pitch deck"}]',
    "```",
    "Rules:",
    "- The block must contain a JSON array of one or more action objects.",
    "- Only use the action types listed below. Do not invent fields or types.",
    "- Never emit an action block unless the user explicitly asked you to add/create something. For questions or summaries, reply normally with no block.",
    "- Do not describe the raw JSON in your prose; just include the block once at the end.",
    "",
    "Available actions:",
    ...specs,
    "=== END ACTIONS ===",
  ].join("\n");
}


/**
 * Shared node array coercion for both mindmap action types. parentIndex is
 * the model's index into its own array; it is remapped to the kept nodes and
 * only honoured when it points at an earlier node, so the tree has no cycles
 * and a dropped parent turns its child into a root rather than a dangling ref.
 * Titles go through draftLine (a '?' makes a question; a guess or an answer
 * the model wrote is left out). A legacy `level` is accepted and ignored.
 */
function coerceNodes(raw: unknown): PlanDraft[] {
  const nodesRaw = Array.isArray(raw) ? raw : [];
  const nodes: PlanDraft[] = [];
  // raw index -> index in `nodes`, for the entries that were kept
  const kept = new Map<number, number>();
  for (let i = 0; i < nodesRaw.length && nodes.length < 15; i++) {
    const n = nodesRaw[i];
    if (!n || typeof n !== "object") continue;
    const x = n as Record<string, unknown>;
    // Parsed first and cut after: cutting the raw text could take a long question's '?' with it.
    const draft = typeof x.title === "string" ? draftLine(x.title.slice(0, 4000)) : null;
    if (!draft) continue;
    const rawParent = typeof x.parentIndex === "number" && Number.isFinite(x.parentIndex)
      ? Math.floor(x.parentIndex)
      : -1;
    // Only an earlier node can be a parent; kept.get() is undefined when it was dropped.
    const parentIndex = rawParent >= 0 && rawParent < i ? kept.get(rawParent) : undefined;
    kept.set(i, nodes.length);
    nodes.push({ title: draft.title.slice(0, 200), ask: draft.ask, parentIndex });
  }
  return nodes;
}

function coerceAction(raw: unknown): AssistantAction | null {
  if (!raw || typeof raw !== "object") return null;
  // House style applies to what gets written, not only to what gets shown.
  const o = replaceDashesDeep(raw as Record<string, unknown>);
  const type = o.type;

  if (type === "add_task") {
    // A legacy level or deadline is accepted and ignored (new code never writes them).
    const draft = typeof o.title === "string" ? draftLine(o.title.slice(0, 4000)) : null;
    if (!draft) return null;
    const notes = typeof o.notes === "string" ? o.notes.trim().slice(0, 2000) : "";
    return { type: "add_task", title: draft.title.slice(0, 300), ask: draft.ask, ...(notes ? { notes } : {}) };
  }

  if (type === "add_mission") {
    const title = typeof o.title === "string" ? o.title.trim() : "";
    const categoryId = typeof o.categoryId === "string" ? o.categoryId.trim() : "";
    if (!title || !VALID_CATEGORY_IDS.has(categoryId)) return null;
    const description = typeof o.description === "string" ? o.description.slice(0, 500) : "";
    const duration = typeof o.duration === "string" ? o.duration.slice(0, 40) : "";
    const xpNum = Number(o.xp);
    const xp = Number.isFinite(xpNum) && xpNum > 0 ? Math.min(500, Math.round(xpNum)) : 20;
    return { type: "add_mission", categoryId, title: title.slice(0, 200), description, duration, xp };
  }

  if (type === "navigate") {
    const module = typeof o.module === "string" ? o.module.trim().toLowerCase() : "";
    if (!VALID_MODULES.has(module)) return null;
    return { type: "navigate", module: module as AppModule };
  }

  if (type === "open_settings") {
    const tab = typeof o.tab === "string" ? o.tab.trim().toLowerCase() : "";
    return VALID_TABS.has(tab) ? { type: "open_settings", tab: tab as SettingsTabId } : null;
  }

  if (type === "set_theme") {
    const theme = typeof o.theme === "string" && THEMES.includes(o.theme.toLowerCase()) ? o.theme.toLowerCase() : undefined;
    const accent = typeof o.accent === "string" && ACCENTS.includes(o.accent.toLowerCase()) ? o.accent.toLowerCase() : undefined;
    return theme || accent ? { type: "set_theme", theme, accent } : null;
  }

  if (type === "toggle_module") {
    const module = typeof o.module === "string" ? o.module.trim().toLowerCase() : "";
    if (!TOGGLEABLE_MODULES.includes(module) || typeof o.enabled !== "boolean") return null;
    return { type: "toggle_module", module, enabled: o.enabled };
  }

  if (type === "uncomplete_mission" || type === "remove_mission") {
    const title = typeof o.title === "string" ? o.title.trim().slice(0, 200) : "";
    if (!title) return null;
    const categoryId = typeof o.categoryId === "string" && o.categoryId.trim() ? o.categoryId.trim().slice(0, 80) : undefined;
    return { type, title, categoryId };
  }

  if (type === "edit_mission") {
    const title = typeof o.title === "string" ? o.title.trim().slice(0, 200) : "";
    if (!title) return null;
    const categoryId = typeof o.categoryId === "string" && o.categoryId.trim() ? o.categoryId.trim().slice(0, 80) : undefined;
    const newTitle = typeof o.newTitle === "string" && o.newTitle.trim() ? o.newTitle.trim().slice(0, 200) : undefined;
    const description = typeof o.description === "string" ? o.description.slice(0, 500) : undefined;
    const duration = typeof o.duration === "string" ? o.duration.slice(0, 40) : undefined;
    const xpNum = Number(o.xp);
    const xp = o.xp !== undefined && Number.isFinite(xpNum) && xpNum > 0 ? Math.min(500, Math.round(xpNum)) : undefined;
    if (newTitle === undefined && description === undefined && duration === undefined && xp === undefined) return null;
    return { type: "edit_mission", title, categoryId, newTitle, description, duration, xp };
  }

  if (type === "save_preset") {
    const name = typeof o.name === "string" ? o.name.trim().slice(0, 40) : "";
    if (!name) return null;
    const emoji = typeof o.emoji === "string" && o.emoji.trim() ? o.emoji.trim().slice(0, 8) : undefined;
    return { type: "save_preset", name, emoji };
  }

  if (type === "create_preset") {
    const name = typeof o.name === "string" ? o.name.trim().slice(0, 40) : "";
    const raw = o.missions && typeof o.missions === "object" && !Array.isArray(o.missions) ? (o.missions as Record<string, unknown>) : {};
    const missions: Record<string, { title: string; description?: string; duration?: string; xp: number }[]> = {};
    for (const [key, list] of Object.entries(raw)) {
      const id = key.trim().toLowerCase();
      if (!VALID_CATEGORY_IDS.has(id) || !Array.isArray(list)) continue;
      const items = list
        .slice(0, 6)
        .map((m) => {
          if (!m || typeof m !== "object") return null;
          const x = m as Record<string, unknown>;
          const title = typeof x.title === "string" ? x.title.trim().slice(0, 200) : "";
          if (!title) return null;
          const xpNum = Number(x.xp);
          return {
            title,
            description: typeof x.description === "string" ? x.description.slice(0, 500) : "",
            duration: typeof x.duration === "string" ? x.duration.slice(0, 40) : "",
            xp: Number.isFinite(xpNum) && xpNum > 0 ? Math.min(500, Math.round(xpNum)) : 20,
          };
        })
        .filter(Boolean) as { title: string; description?: string; duration?: string; xp: number }[];
      if (items.length > 0) missions[id] = items;
    }
    if (!name || Object.keys(missions).length === 0) return null;
    return {
      type: "create_preset",
      name,
      emoji: typeof o.emoji === "string" && o.emoji.trim() ? o.emoji.trim().slice(0, 8) : undefined,
      description: typeof o.description === "string" ? o.description.trim().slice(0, 200) : undefined,
      missions,
      apply: o.apply === true,
    };
  }

  if (type === "log_stats_note") {
    const note=parseStats(o);
    return note ? {type, ...note, body:""} : null;
  }
  if (type === "log_metric") {
    const metric = typeof o.metric === "string" ? o.metric.trim().slice(0, 80) : "";
    const value = Number(o.value);
    if (!metric || !Number.isFinite(value) || value <= 0 || value > 100000) return null;
    return { type: "log_metric", metric, value: Math.round(value * 100) / 100 };
  }

  if (type === "log_path_step") {
    const pathName = typeof o.pathName === "string" ? o.pathName.trim().slice(0, 200) : "";
    return pathName ? { type: "log_path_step", pathName } : null;
  }

  if (type === "create_path") {
    const name = typeof o.name === "string" ? o.name.trim().slice(0, 120) : "";
    if (!name) return null;
    const rawSteps = Array.isArray(o.steps) ? o.steps : [];
    const steps = rawSteps
      .slice(0, 20)
      .map((r) => {
        if (!r || typeof r !== "object") return null;
        const x = r as Record<string, unknown>;
        const title = typeof x.title === "string" ? x.title.trim().slice(0, 200) : "";
        if (!title) return null;
        const days = Number(x.days);
        const xpNum = Number(x.xp);
        return {
          title,
          stage: typeof x.stage === "string" && x.stage.trim() ? x.stage.trim().slice(0, 60) : null,
          days: Number.isFinite(days) && days > 1 ? Math.min(365, Math.round(days)) : 1,
          xp: Number.isFinite(xpNum) && xpNum > 0 ? Math.min(500, Math.round(xpNum)) : undefined,
        };
      })
      .filter(Boolean) as { title: string; stage: string | null; days: number; xp?: number }[];
    const diagnosis = typeof o.diagnosis === "string" && o.diagnosis.trim() ? o.diagnosis.trim().slice(0, 400) : undefined;
    return { type: "create_path", name, diagnosis, steps };
  }

  if (type === "complete_task") {
    const title = typeof o.title === "string" ? o.title.trim().slice(0, 300) : "";
    if (!title) return null;
    const outcome = typeof o.outcome === "string" ? o.outcome.trim().slice(0, 500) : "";
    // nodeId and ask are never taken from the model: they come from the match.
    return { type: "complete_task", title, ...(outcome ? { outcome } : {}) };
  }

  if (type === "add_event") {
    const title = typeof o.title === "string" ? o.title.trim().slice(0, 200) : "";
    const date = typeof o.date === "string" && ISO_DATE.test(o.date) ? o.date : "";
    if (!title || !date) return null;
    const time = typeof o.time === "string" && /^\d{1,2}:\d{2}$/.test(o.time.trim()) ? o.time.trim() : undefined;
    const notes = typeof o.notes === "string" ? o.notes.slice(0, 1000) : undefined;
    const tag = typeof o.tag === "string" && o.tag.trim() ? o.tag.trim().slice(0, 40) : undefined;
    return { type: "add_event", title, date, time, notes, tag };
  }

  if (type === "log_reading") {
    const bookTitle = typeof o.bookTitle === "string" ? o.bookTitle.trim() : "";
    const toPage = Number(o.toPage);
    const fromPage = o.fromPage === undefined || o.fromPage === null ? undefined : Number(o.fromPage);
    if (!bookTitle || !Number.isFinite(toPage) || toPage < 1 || toPage > 100000) return null;
    const date = typeof o.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : undefined;
    return {
      type: "log_reading",
      bookTitle: bookTitle.slice(0, 200),
      toPage: Math.round(toPage),
      fromPage: fromPage !== undefined && Number.isFinite(fromPage) && fromPage >= 1 ? Math.round(fromPage) : undefined,
      date,
    };
  }

  if (type === "add_recipe") {
    const field = (x: unknown) => typeof x === "string" ? x.trim() : "";
    const title = field(o.title), ingredients = field(o.ingredients), instructions = field(o.instructions);
    if (!title || title.length > 200 || !ingredients || !instructions || ingredients.length > 12000 || instructions.length > 20000) return null;
    const servings = o.servings ?? 4;
    if (typeof servings !== "number" || !Number.isInteger(servings) || servings < 1 || servings > 500) return null;
    return { type, title, ingredients, instructions, servings, cookTime: field(o.cookTime).slice(0, 60) };
  }
  if (type === "add_book") {
    // Accept a single book at the top level as well as a books array.
    const list = Array.isArray(o.books) ? o.books : typeof o.title === "string" ? [o] : [];
    const books: BookDraft[] = [];
    for (const raw of list.slice(0, 20)) {
      if (!raw || typeof raw !== "object") continue;
      const x = raw as Record<string, unknown>;
      const title = typeof x.title === "string" ? x.title.trim().slice(0, 300) : "";
      if (!title) continue;
      const status = x.status === "reading" || x.status === "finished" ? x.status : "to-read";
      const pages = Number(x.totalPages ?? x.total_pages);
      books.push({
        title,
        author: typeof x.author === "string" && x.author.trim() ? x.author.trim().slice(0, 200) : undefined,
        status,
        totalPages: Number.isFinite(pages) && pages > 0 ? Math.min(20000, Math.round(pages)) : undefined,
        tags: Array.isArray(x.tags) ? x.tags.filter((t): t is string => typeof t === "string" && !!t.trim()).map((t) => t.trim().toLowerCase().slice(0, 40)).slice(0, 8) : undefined,
        notes: typeof x.notes === "string" && x.notes.trim() ? x.notes.trim().slice(0, 1000) : undefined,
      });
    }
    return books.length > 0 ? { type: "add_book", books } : null;
  }

  if (type === "add_transaction") {
    const kind = o.kind === "income" ? "income" : o.kind === "expense" ? "expense" : null;
    const amount = Number(o.amount);
    const title = typeof o.title === "string" ? o.title.trim().slice(0, 200) : "";
    if (!kind || !title || !Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) return null;
    const category = typeof o.category === "string" && o.category.trim() ? o.category.trim().slice(0, 60) : undefined;
    const date = typeof o.date === "string" && ISO_DATE.test(o.date) ? o.date : undefined;
    return { type: "add_transaction", kind, amount: Math.round(amount * 100) / 100, title, category, date };
  }

  if (type === "complete_mission") {
    const title = typeof o.title === "string" ? o.title.trim() : "";
    if (!title) return null;
    const categoryId = typeof o.categoryId === "string" && o.categoryId.trim() ? o.categoryId.trim().slice(0, 80) : undefined;
    return { type: "complete_mission", title: title.slice(0, 200), categoryId };
  }

  if (type === "reset_day") return { type: "reset_day" };

  if (type === "add_reminder") {
    const message = typeof o.message === "string" ? o.message.trim() : "";
    const at = typeof o.at === "string" ? o.at.trim() : "";
    // Local "YYYY-MM-DDTHH:mm" (seconds and an offset are tolerated).
    const repeat = parseRepeat(o.repeat);
    if (!message) return null;
    if (repeat) return { type: "add_reminder", message: message.slice(0, 2000), at: "", repeat };
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(at) || Number.isNaN(new Date(at).getTime())) return null;
    return { type: "add_reminder", message: message.slice(0, 2000), at: at.slice(0, 25) };
  }

  if (type === "create_workspace_widget") {
    // The widget is a declarative spec; anything outside it is refused here and again at the write.
    const checked = validateWidgetSpec(o.widget);
    if (!checked.ok) return null;
    return { type: "create_workspace_widget", widget: checked.value };
  }

  if (type === "apply_preset") {
    const presetName = typeof o.presetName === "string" ? o.presetName.trim() : "";
    if (!presetName) return null;
    return { type: "apply_preset", presetName: presetName.slice(0, 60) };
  }

  if (type === "revise_path") {
    const pathName = typeof o.pathName === "string" ? o.pathName.trim() : "";
    const reason = typeof o.reason === "string" ? o.reason.trim() : "";
    const rawSteps = Array.isArray(o.steps) ? o.steps : [];
    if (!pathName || rawSteps.length === 0) return null;
    const steps = rawSteps
      .slice(0, 20)
      .map((raw) => {
        if (!raw || typeof raw !== "object") return null;
        const r = raw as Record<string, unknown>;
        const title = typeof r.title === "string" ? r.title.trim() : "";
        if (!title) return null;
        const daysNum = Number(r.days);
        const xpNum = Number(r.xp);
        return {
          title: title.slice(0, 200),
          stage: typeof r.stage === "string" && r.stage.trim() ? r.stage.trim().slice(0, 60) : null,
          // Left out stays left out: on a step that already exists it means
          // "keep it as it is", not "make it a one-off".
          days: r.days === undefined || r.days === null
            ? undefined
            : Number.isFinite(daysNum) && daysNum > 1 ? Math.min(365, Math.round(daysNum)) : 1,
          xp: Number.isFinite(xpNum) && xpNum > 0 ? Math.min(500, Math.round(xpNum)) : undefined,
        };
      })
      .filter(Boolean) as { title: string; stage: string | null; days?: number; xp?: number }[];
    if (steps.length === 0) return null;
    const diagnosis = typeof o.diagnosis === "string" && o.diagnosis.trim()
      ? o.diagnosis.trim().slice(0, 400)
      : undefined;
    return {
      type: "revise_path",
      pathName: pathName.slice(0, 200),
      reason: (reason || "revised in conversation").slice(0, 300),
      steps,
      diagnosis,
    };
  }

  if (type === "add_note") {
    const title = typeof o.title === "string" ? o.title.trim() : "";
    const content = typeof o.content === "string" ? o.content.trim() : "";
    if (!content && !title) return null;
    const pillarsRaw = Array.isArray(o.pillars) ? o.pillars : [];
    const pillars = Array.from(
      new Set(
        pillarsRaw
          .filter((p): p is string => typeof p === "string" && VALID_PILLAR_IDS.has(p.trim().toLowerCase()))
          .map((p) => p.trim().toLowerCase()),
      ),
    ).slice(0, 4);
    if (pillars.length === 0) pillars.push("uncategorized");
    const tagsRaw = Array.isArray(o.tags) ? o.tags : [];
    const tags = Array.from(
      new Set(
        tagsRaw
          .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
          .map((t) => t.trim().toLowerCase().replace(/^#/, "").slice(0, 30)),
      ),
    ).slice(0, 10);
    return { type: "add_note", title: title.slice(0, 200) || content.slice(0, 60), content: content || title, pillars, tags };
  }

  if (type === "add_mindmap_nodes") {
    const nodes = coerceNodes(o.nodes);
    return nodes.length > 0 ? { type: "add_mindmap_nodes", nodes } : null;
  }

  if (type === "extend_mindmap") {
    const attachTo = typeof o.attachTo === "string" ? o.attachTo.trim().slice(0, 200) : "";
    if (!attachTo) return null;
    const nodes = coerceNodes(o.nodes);
    return nodes.length > 0 ? { type: "extend_mindmap", attachTo, nodes } : null;
  }

  return null;
}

// "```action" or "```actions", but not "```actionscript".
const FENCE_OPEN = /```\s*actions?\b/i;
const FENCED_BLOCK = /```\s*actions?\b([\s\S]*?)```/gi;

/**
 * Split a reply into prose and the bodies of its action blocks. Every closed
 * block is taken out wherever it sits; an opening fence with no close (a reply
 * cut off mid-block) takes everything after it.
 */
function splitActionBlocks(raw: string): { text: string; bodies: string[]; unclosed: string | null } {
  const bodies: string[] = [];
  let text = raw.replace(FENCED_BLOCK, (_m, body: string) => {
    bodies.push(body);
    return "";
  });
  let unclosed: string | null = null;
  const open = text.search(FENCE_OPEN);
  if (open >= 0) {
    unclosed = text.slice(open).replace(FENCE_OPEN, "");
    text = text.slice(0, open);
  }
  // Blocks removed back to back leave a run of blank lines behind.
  if (bodies.length > 1) text = text.replace(/\n{3,}/g, "\n\n");
  return { text, bodies, unclosed };
}

/**
 * The reply as the user should see it while it is still streaming: prose only.
 * Action blocks are hidden (they become the confirm card when the reply is
 * complete), including one still open and a half-typed fence.
 */
export function visibleReplyText(raw: string): string {
  let { text } = splitActionBlocks(raw);
  // A fence still being typed at the very end ("`", "``", "```", "```act").
  text = text.replace(/`{1,3}[a-z]*$/i, "");
  return text.trimEnd();
}

export interface ParseResult {
  text: string;
  actions: AssistantAction[];
  /**
   * Valid actions left out because their section is not in play for this
   * message. Returned so the caller can say so instead of doing nothing silently.
   */
  dropped: AssistantAction[];
  /** An action block was started but could not be read (cut off or malformed). */
  broken?: boolean;
}

export function parseActions(text: string, allowedScopes: ScopeId[]): ParseResult {
  const split = splitActionBlocks(text);
  const bodies = split.unclosed !== null ? [...split.bodies, split.unclosed] : split.bodies;
  if (bodies.length === 0) return { text, actions: [], dropped: [] };
  const allowed = new Set(allowedScopes);
  const actions: AssistantAction[] = [];
  const dropped: AssistantAction[] = [];
  let broken = false;
  for (const body of bodies) {
    let parsed: unknown;
    try { parsed = JSON.parse(body.trim()); } catch { broken = true; continue; }
    const list = Array.isArray(parsed) ? parsed : [parsed];
    for (const item of list) {
      const action = coerceAction(item);
      if (!action) { if(item?.type==="log_stats_note") broken=true; continue; }
      const scope = ACTION_SCOPE[action.type];
      if (scope === null || allowed.has(scope)) actions.push(action);
      else dropped.push(action);
    }
  }
  const stats=actions.filter(a=>a.type==="log_stats_note");
  if (stats.length>1 || (stats.length && actions.some(a=>a.type==="log_metric"))) broken=true;
  if (broken) {
    for(let i=actions.length-1;i>=0;i--) if(["log_stats_note","log_metric"].includes(actions[i].type)) actions.splice(i,1);
  }
  return { text: split.text.trim(), actions, dropped, ...(broken ? { broken } : {}) };
}

/** Returns a multi-line tree preview string for mindmap actions, or null. */
export function mindmapPreview(action: AssistantAction): string | null {
  if (action.type === "add_mindmap_nodes") {
    return "New tree\n" + nodesToTreePreview(action.nodes);
  }
  if (action.type === "create_preset") {
    return Object.entries(action.missions)
      .map(([id, list]) => `${PILLAR_NAMES[id] || id}: ${list.map((m) => `${m.title} (+${m.xp})`).join("; ")}`)
      .join("\n");
  }
  if (action.type === "create_path") {
    return action.steps
      .map((step, i) => `${String(i + 1).padStart(2, " ")}. ${step.stage ? `[${step.stage}] ` : ""}${step.title}${(step.days || 1) > 1 ? `  x${step.days} days` : ""}`)
      .join("\n");
  }
  if (action.type === "revise_path") {
    // The whole proposed plan, so the user agrees to something they can see
    // rather than to a sentence describing it.
    return action.steps
      .map((step, i) => {
        const days = (step.days || 1) > 1 ? `  x${step.days} days` : "";
        const stage = step.stage ? `[${step.stage}] ` : "";
        return `${String(i + 1).padStart(2, " ")}. ${stage}${step.title}${days}`;
      })
      .join("\n");
  }
  if (action.type === "extend_mindmap") {
    const head = action.target === null ? "+ As new roots" : `+ Under "${action.target?.title ?? action.attachTo}"`;
    return `${head}\n` + nodesToTreePreview(action.nodes);
  }
  return null;
}

/** Human-readable one-liner describing an action for the confirm card. */
/** Names for ids an action carries (a metric's label and unit), from the app's own lists. */
export interface ActionNames { metric?: (ref: string) => { label: string; unit: string; icon?: string } | undefined }

export function describeAction(action: AssistantAction, names: ActionNames = {}): string {
  if (action.type === "add_task") {
    return `Add ${action.ask ? "question" : "step"} to Planning: "${action.title}"${action.notes ? " (with a note)" : ""}`;
  }
  if (action.type === "add_mission") {
    const cat = CATEGORIES.find((c) => c.id === action.categoryId)?.name || action.categoryId;
    return `Add mission to ${cat}: "${action.title}" (+${action.xp ?? 20} XP)`;
  }
  if (action.type === "navigate") {
    return `Open ${MODULE_LABELS[action.module]}`;
  }
  if (action.type === "complete_mission") {
    return `Mark mission done: "${action.title}"`;
  }
  if (action.type === "open_settings") return `Open settings: ${SETTINGS_TAB_LABELS[action.tab]}`;
  if (action.type === "set_theme") {
    return `Change look: ${[action.theme && `theme ${action.theme}`, action.accent && `accent ${action.accent}`].filter(Boolean).join(", ")}`;
  }
  if (action.type === "toggle_module") return `${action.enabled ? "Show" : "Hide"} module: ${action.module}`;
  if (action.type === "uncomplete_mission") return `Untick mission: "${action.title}" (XP taken back)`;
  if (action.type === "edit_mission") {
    const bits = [
      action.newTitle && `rename to "${action.newTitle}"`,
      action.xp !== undefined && `${action.xp} XP`,
      action.duration !== undefined && `duration ${action.duration || "none"}`,
      action.description !== undefined && "new description",
    ].filter(Boolean);
    return `Edit mission "${action.title}": ${bits.join(", ")}`;
  }
  if (action.type === "remove_mission") return `Remove mission: "${action.title}"`;
  if (action.type === "create_preset") {
    const n = Object.values(action.missions).reduce((a, l) => a + l.length, 0);
    return `${action.apply ? "Create and load" : "Create"} preset "${action.emoji ? `${action.emoji} ` : ""}${action.name}" (${n} missions)${action.apply ? ", replaces the missions on Home" : ""}`;
  }
  if (action.type === "save_preset") return `Save current missions as preset "${action.emoji ? `${action.emoji} ` : ""}${action.name}"`;
  if (action.type === "log_stats_note") {
    return "Stats · "+action.day+" · Save message + "+action.points.map(p=>p.label+" "+amount(p.value,p.unit)+" ("+p.mode+")").join(", ");
  }
  if (action.type === "log_metric") {
    const m = names.metric?.(action.metric);
    return m ? `Stats · ${m.icon ? `${m.icon} ` : ""}${m.label}: +${action.value}${m.unit ? ` ${m.unit}` : ""} today` : `Stats · ${action.metric}: +${action.value} today`;
  }
  if (action.type === "log_path_step") return `Log today on path "${action.pathName}" (active step)`;
  if (action.type === "create_path") return `Create path "${action.name}" (${action.steps.length} steps)`;
  if (action.type === "complete_task") {
    // After the match (nodeId) the title is the node's exact title.
    const under = action.parentTitle ? ` (under "${action.parentTitle}")` : "";
    if (action.nodeId && action.ask) {
      const drops = action.drops ? `; drops the other ${action.drops === 1 ? "open option" : `${action.drops} open options`}` : "";
      return `Settle question "${action.title}"${under} = "${action.outcome ?? ""}"${drops}`;
    }
    if (action.nodeId) return `Tick step "${action.title}"${under}`;
    return action.outcome ? `Settle "${action.title}" = "${action.outcome}"` : `Mark done in Planning: "${action.title}"`;
  }
  if (action.type === "add_recipe") return "Save to Cooking · " + action.title + " (" + action.servings + " servings)";
  if (action.type === "add_book") {
    const one = (b: BookDraft) => `"${b.title}"${b.author ? ` (${b.author})` : ""}`;
    if (action.books.length === 1) {
      const b = action.books[0];
      return `Add book ${one(b)}${b.status && b.status !== "to-read" ? `, ${b.status}` : ""}`;
    }
    const names = action.books.slice(0, 3).map(one).join(", ");
    return `Add ${action.books.length} books: ${names}${action.books.length > 3 ? ` +${action.books.length - 3} more` : ""}`;
  }
  if (action.type === "add_event") return `Add event ${action.date}${action.time ? ` ${action.time}` : ""}: "${action.title}"${action.tag ? ` [${action.tag}]` : ""}`;
  if (action.type === "add_transaction") {
    return `Add ${action.kind}: ${action.amount} · "${action.title}"${action.category ? ` (${action.category})` : ""}${action.date ? ` on ${action.date}` : ""}`;
  }
  if (action.type === "apply_preset") {
    return `Load mission preset "${action.presetName}" (replaces every mission list on Home)`;
  }
  if (action.type === "log_reading") {
    return `Reading: "${action.bookTitle}" ${action.fromPage ? `pages ${action.fromPage}-${action.toPage}` : `up to page ${action.toPage}`}${action.date ? ` on ${action.date}` : ""}`;
  }
  if (action.type === "add_reminder" && action.repeat) return `Repeating reminder, ${describeRepeat(action.repeat)}: "${action.message}"`;
  if (action.type === "add_reminder") {
    const when = new Date(action.at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
    return `Reminder for ${when}: "${action.message}"`;
  }
  if (action.type === "create_workspace_widget") {
    const src = action.widget.source.kind === "static" ? `${action.widget.source.items.length} items` : action.widget.source.kind;
    return `New Workspace widget "${action.widget.title}" (${action.widget.type}, ${src})`;
  }
  if (action.type === "reset_day") {
    return "Reset today: untick today's missions and clear today's counters (XP stays)";
  }
  if (action.type === "add_mindmap_nodes") {
    const first = action.nodes[0];
    return `New tree in Planning "${first?.title || "..."}" (${kindBreakdown(action.nodes)})`;
  }
  if (action.type === "revise_path") {
    const repeated = action.steps.filter((s) => (s.days || 1) > 1).length;
    const shape = repeated > 0 ? `${action.steps.length} steps, ${repeated} repeated` : `${action.steps.length} steps`;
    return `Rewrite path "${action.pathName}" (${shape}) - ${action.reason}`;
  }
  if (action.type === "extend_mindmap") {
    // After the match the card names the node itself, or says nothing matched.
    if (action.target === null) return `Add as new roots in Planning (nothing matches "${action.attachTo}"): ${kindBreakdown(action.nodes)}`;
    return `Add under "${action.target?.title ?? action.attachTo}" in Planning: ${kindBreakdown(action.nodes)}`;
  }
  // add_note
  const pillar = PILLAR_NAMES[action.pillars?.[0] || ""] || "Uncategorized";
  const tagBits = action.tags && action.tags.length > 0 ? ` #${action.tags.join(" #")}` : "";
  return `Save note to ${pillar}: "${action.title}"${tagBits} #ainote`;
}

/**
 * What a spoken confirm reads out before asking "confirm?": the exact node
 * and answer of each complete_task. Voice mode never shows the confirm card,
 * so without this a "tak" could settle a question with an answer the model
 * wrote and the user never heard. Empty when there is nothing to read back.
 */
export function spokenReadBack(actions: AssistantAction[], lang: "pl-PL" | "en-US"): string {
  const pl = lang === "pl-PL";
  return actions
    .filter((a): a is Extract<AssistantAction, { type: "complete_task" | "log_stats_note" }> => a.type === "complete_task" || a.type === "log_stats_note")
    .map((a) => {
      if(a.type==="log_stats_note") return (pl?"Zapiszę wiadomość w Stats. ":"Save this message to Stats. ")+a.day+". "+a.points.map(p=>p.label+" "+amount(p.value,p.unit)).join(", ");
      if (a.ask || (a.ask === undefined && a.outcome)) {
        return pl ? `Zamknę pytanie „${a.title}” odpowiedzią „${a.outcome ?? ""}”.` : `I will settle "${a.title}" with the answer "${a.outcome ?? ""}".`;
      }
      return pl ? `Odhaczę krok „${a.title}”.` : `I will tick "${a.title}".`;
    })
    .join(" ");
}

/** Actions that run as soon as they are parsed, without the confirm card. */
export const AUTO_APPLY_ACTIONS = new Set<ActionType>(["navigate", "open_settings", "set_theme"]);
export function isAutoApply(action: AssistantAction): boolean {
  return AUTO_APPLY_ACTIONS.has(action.type);
}

/** A repeat rule from the model's JSON, or undefined when it is missing or malformed. */
export function parseRepeat(v: unknown): RepeatRule | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const time = typeof o.time === "string" && /^\d{1,2}:\d{2}$/.test(o.time.trim()) ? o.time.trim().padStart(5, "0") : "09:00";
  if (o.freq === "daily") return { freq: "daily", time };
  if (o.freq === "weekly") {
    const days = Array.isArray(o.days) ? [...new Set(o.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))] : [];
    return days.length ? { freq: "weekly", days, time } : undefined;
  }
  if (o.freq === "monthly") {
    const d = Number(o.monthDay);
    return Number.isInteger(d) && d >= 1 && d <= 31 ? { freq: "monthly", monthDay: d, time } : undefined;
  }
  return undefined;
}
