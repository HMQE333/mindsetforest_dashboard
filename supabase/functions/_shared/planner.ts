/**
 * Shared planner plumbing for the AI functions that suggest work
 * (`ai-mission-suggest`, `ai-path-suggest`, `ai-review`).
 *
 * Before this existed, each function wrote its own prompt from whatever the
 * client happened to pass in - a category name and a list of titles. It did not
 * know what the user had done, what they keep skipping, how much time they have
 * today, or who they are. That is the whole reason its suggestions felt generic.
 */

import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { planGuessLines, planningLines } from "./planning-lines.ts";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

/** Resolves the caller. Returns null (and the caller should 401) if unauthenticated. */
export async function getUserClient(req: Request): Promise<{ client: SupabaseClient; userId: string } | null> {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;

  const client = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } },
  );
  const token = authHeader.replace("Bearer ", "");
  const { data, error } = await client.auth.getClaims(token);
  if (error || !data?.claims?.sub) return null;
  return { client, userId: data.claims.sub as string };
}

/** What the client tells us about *now* - the server has no idea of local time. */
export interface LocalMoment {
  /** Local calendar date, YYYY-MM-DD. */
  date?: string;
  /** Local hour, 0-23. */
  hour?: number;
  /** Minutes east of UTC, so the local day can be rebuilt here when `date` is missing. */
  tzOffsetMinutes?: number;
  /** Minutes the user believes they have left today, if the client knows. */
  freeMinutes?: number;
}

const DAY_MS = 86400000;

/** The owner's day ends at 04:00 local - the same rule as the client's `todayKey()`. */
const DAY_START_HOUR = 4;

/** The user's day key: what the client sent, else rebuilt from its tz offset, else UTC. */
function localToday(moment: LocalMoment): string {
  if (moment.date) return moment.date;
  if (moment.tzOffsetMinutes === undefined) return new Date().toISOString().split("T")[0];
  const shifted = new Date(Date.now() + moment.tzOffsetMinutes * 60000 - DAY_START_HOUR * 3600000);
  return shifted.toISOString().split("T")[0];
}

function daysAgo(days: number): string {
  const d = new Date(Date.now() - days * DAY_MS);
  return d.toISOString().split("T")[0];
}

function partOfDay(hour: number | undefined): string {
  if (hour === undefined) return "unknown";
  if (hour < 5) return "late night";
  if (hour < 11) return "morning";
  if (hour < 15) return "midday";
  if (hour < 19) return "afternoon";
  return "evening";
}

async function safe<T>(p: PromiseLike<{ data: T | null }>): Promise<T | null> {
  try {
    const { data } = await p;
    return data ?? null;
  } catch {
    return null;
  }
}

/**
 * Builds the situational block that goes into every planning prompt.
 * Every section degrades to nothing if its table is empty or missing, so a
 * half-set-up account still gets a working (if thinner) prompt.
 */
export async function buildPlannerContext(
  client: SupabaseClient,
  userId: string,
  moment: LocalMoment = {},
): Promise<{ profile: string; situation: string }> {
  const today = localToday(moment);

  const [ctx, dash, history, paths, steps, planning, events, watch, suggestions, scored, reviews] = await Promise.all([
    safe(client.from("user_context").select("notes,lenses,season").eq("user_id", userId).maybeSingle()),
    safe(client.from("dashboard_state")
      .select("current_xp,current_level,streak_days,missions_completed,categories_engaged,custom_missions,last_completion_date,day_key")
      .eq("user_id", userId).maybeSingle()),
    safe(client.from("daily_completions")
      .select("date,missions_completed,xp_earned,categories_engaged,completed_mission_titles")
      .eq("user_id", userId).gte("date", daysAgo(14)).order("date", { ascending: false })),
    safe(client.from("paths").select("id,name,category_id,archived,diagnosis,diagnosis_verdict,diagnosis_actual").eq("user_id", userId)),
    safe(client.from("path_steps").select("path_id,title,mode,reps_target,reps_done,done,sort_order").eq("user_id", userId)),
    // The plan's open loops (planning-lines.ts): open questions with the
    // user's guesses, settled ones with what they were chosen over, and the
    // graded guesses. Before the open-loops migration this names columns the
    // table has not got, and safe() turns the error into no lines at all.
    safe(client.from("planning_tasks")
      .select("id,parent_id,board_id,title,ask,done,dropped,guess,outcome,verdict,closed_at,sort_order,created_at")
      .eq("user_id", userId).order("created_at", { ascending: false }).limit(1000)),
    safe(client.from("calendar_events").select("title,date").eq("user_id", userId).eq("date", today)),
    safe(client.from("watch_entries").select("entry_date,body_battery,sleep_score,resting_hr,stress_level,recovery_time_hrs")
      .eq("user_id", userId).order("entry_date", { ascending: false }).limit(3)),
    safe(client.from("ai_suggestion_log").select("title,status,scope")
      .eq("user_id", userId).neq("status", "offered").order("created_at", { ascending: false }).limit(40)),
    // The reference class: priors this user wrote, and how they turned out.
    safe(client.from("paths").select("name,diagnosis,diagnosis_verdict,diagnosis_actual")
      .eq("user_id", userId).not("diagnosis_verdict", "is", null)
      .order("scored_at", { ascending: false }).limit(20)),
    // What the user said in their morning / monthly reviews: their own account
    // of where time went and what matters today. Missing table = nothing.
    safe(client.from("reviews").select("kind,period,qa")
      .eq("user_id", userId).eq("status", "done")
      .order("created_at", { ascending: false }).limit(4)),
  ]);

  // ---- profile (stable; belongs in the system prompt) ----
  //
  // Three shelves, ordered by how fast they change. Keeping them apart is what
  // lets the prompt carry a conflict rule instead of averaging a hard month
  // together with a permanent trait.
  const shelves = (ctx as { notes?: string; lenses?: string; season?: string } | null) || {};
  const constants = (shelves.notes || "").trim();
  const lenses = (shelves.lenses || "").trim();
  const season = (shelves.season || "").trim();

  const profileParts: string[] = [];
  if (constants) profileParts.push(`WHO YOU ARE PLANNING FOR (changes over years):\n${constants}`);
  if (lenses) profileParts.push(`HOW THIS PERSON WORKS (changes slowly):\n${lenses}`);
  if (season) profileParts.push(`WHAT IS TRUE RIGHT NOW (changes monthly):\n${season}`);
  if (profileParts.length > 1) {
    profileParts.push(
      "CONFLICT RULE: where 'what is true right now' contradicts the slower sections, the fast " +
      "section wins for this suggestion and the slow one still describes the person. Adapt the " +
      "task to the season; do not conclude the season is who they are.",
    );
  }
  const profile = profileParts.length > 0
    ? profileParts.join("\n\n")
    : "The user has not written a personal context yet. Keep suggestions general and low-risk, and prefer short tasks.";

  // ---- situation (volatile; belongs in the user message) ----
  const lines: string[] = [];
  lines.push(`Local date: ${today} (${partOfDay(moment.hour)}${moment.hour !== undefined ? `, ${moment.hour}:00` : ""}).`);
  if (moment.freeMinutes !== undefined) {
    lines.push(`Time the user expects to have left today: about ${moment.freeMinutes} minutes.`);
  }

  const d = dash as Record<string, unknown> | null;
  // The client resets the daily counters on its first write of the day, so
  // until then the row still carries yesterday's. Only a row keyed to today
  // describes today.
  if (d && d.day_key === today) {
    lines.push(
      `Today so far: ${d.missions_completed ?? 0} task(s) done, level ${d.current_level ?? 1}, ${d.current_xp ?? 0} XP, ${d.streak_days ?? 0}-day streak.`,
    );
    const engaged = (d.categories_engaged as string[] | null) || [];
    if (engaged.length > 0) lines.push(`Categories already touched today: ${engaged.join(", ")}.`);
  }

  const days = (history as Record<string, unknown>[] | null) || [];
  if (days.length > 0) {
    const activeDays = days.filter((x) => Number(x.missions_completed || 0) > 0).length;
    const avgXp = Math.round(days.reduce((s, x) => s + Number(x.xp_earned || 0), 0) / Math.max(1, days.length));
    lines.push(`Last 14 days: active on ${activeDays} of ${days.length} recorded days, ~${avgXp} XP per day.`);

    const doneTitles = new Set<string>();
    for (const day of days) {
      for (const t of ((day.completed_mission_titles as string[] | null) || [])) doneTitles.add(t);
    }

    // The most useful signal in here: tasks the user keeps on the board but
    // never actually does. Suggesting more of those is how a planner loses trust.
    const custom = (d?.custom_missions as Record<string, { title?: string }[]> | null) || {};
    const neverDone: string[] = [];
    for (const missions of Object.values(custom)) {
      for (const m of missions || []) {
        if (m?.title && !doneTitles.has(m.title)) neverDone.push(m.title);
      }
    }
    if (neverDone.length > 0) {
      lines.push(`Tasks on the board but NOT completed once in 14 days (do not suggest more of these): ${neverDone.slice(0, 12).join("; ")}.`);
    }

    const recent = [...doneTitles].slice(0, 12);
    if (recent.length > 0) lines.push(`Recently completed: ${recent.join("; ")}.`);
  }

  const livePaths = ((paths as Record<string, unknown>[] | null) || []).filter((p) => !p.archived);
  if (livePaths.length > 0) {
    const allSteps = (steps as Record<string, unknown>[] | null) || [];
    const pathLines = livePaths.map((p) => {
      const mine = allSteps
        .filter((s) => s.path_id === p.id)
        .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0));
      const active = mine.find((s) => !s.done);
      const done = mine.filter((s) => s.done).length;
      const activeLabel = active
        ? `${active.title}${active.mode === "reps" ? ` (${active.reps_done}/${active.reps_target} days)` : ""}`
        : "finished";
      const prior = p.diagnosis ? ` | they say the real obstacle is: "${p.diagnosis}"` : "";
      return `  - ${p.name}: ${done}/${mine.length} steps, current step "${activeLabel}"${prior}`;
    });
    lines.push(`Active paths:\n${pathLines.join("\n")}`);
  }

  // What the user's plan leaves open and what it has decided. No "next steps"
  // line: the rules forbid re-skinning a task the user already has.
  const planRows = (planning as unknown[] | null) || [];
  lines.push(...planningLines(planRows));

  const todayEvents = (events as Record<string, unknown>[] | null) || [];
  if (todayEvents.length > 0) {
    lines.push(`Calendar today: ${todayEvents.map((e) => e.title).join("; ")}. Assume less free time than usual.`);
  }

  const watchRows = (watch as Record<string, unknown>[] | null) || [];
  if (watchRows.length > 0) {
    const w = watchRows[0];
    const bits: string[] = [];
    if (w.sleep_score) bits.push(`sleep score ${w.sleep_score}`);
    if (w.body_battery) bits.push(`body battery ${w.body_battery}`);
    if (w.stress_level) bits.push(`stress ${w.stress_level}`);
    if (w.recovery_time_hrs) bits.push(`${w.recovery_time_hrs}h recovery time left`);
    if (w.resting_hr) bits.push(`resting HR ${w.resting_hr}`);
    if (bits.length > 0) lines.push(`Latest watch data (${w.entry_date}): ${bits.join(", ")}.`);
  }

  const decided = (suggestions as Record<string, unknown>[] | null) || [];
  if (decided.length > 0) {
    const accepted = decided.filter((s) => s.status === "accepted").map((s) => s.title).slice(0, 8);
    const rejected = decided.filter((s) => s.status === "rejected").map((s) => s.title).slice(0, 8);
    if (accepted.length > 0) lines.push(`Past suggestions the user accepted: ${accepted.join("; ")}.`);
    if (rejected.length > 0) lines.push(`Past suggestions the user REJECTED (avoid this shape): ${rejected.join("; ")}.`);
  }

  // Priors this person has written and then graded. This is the only signal here
  // that is about their judgement rather than their activity, so it is worth more
  // than the completion counts above.
  const graded = (scored as Record<string, unknown>[] | null) || [];
  if (graded.length > 0) {
    const right = graded.filter((g) => g.diagnosis_verdict === "right").length;
    const wrong = graded.filter((g) => g.diagnosis_verdict === "wrong");
    lines.push(`Past diagnoses: ${right} of ${graded.length} scored right by the user.`);
    if (wrong.length > 0) {
      const misses = wrong.slice(0, 5).map((g) =>
        `thought "${g.diagnosis}"${g.diagnosis_actual ? `, was actually "${g.diagnosis_actual}"` : ""}`);
      lines.push(`Where they misread the obstacle before: ${misses.join("; ")}. Watch for the same mistake.`);
    }
  }
  // The same habit at node size: guesses written on plan questions, graded when
  // they settled. A separate count, never pooled with the diagnoses above.
  lines.push(...planGuessLines(planRows));

  // ---- their own account, from the morning / monthly reviews ----
  const reviewRows = (reviews || []) as { kind: string; period: string; qa: { question: string; answer: string }[] }[];
  if (reviewRows.length > 0) {
    const said = reviewRows
      .map((r) => `${r.kind} ${r.period}: ` + (r.qa || []).map((x) => `"${x.question}" -> "${x.answer}"`).join(" | "))
      .join("\n");
    lines.push(`What the user said in recent reviews (their words; weigh these above the raw numbers):\n${said}`);
  }

  return { profile, situation: lines.join("\n") };
}

/** House rules shared by every planning prompt. */
export const PLANNER_RULES = [
  "Suggest work that fits the situation you are given. If energy is low or the day is nearly over, suggest smaller things; do not propose a two-hour deep work block at 22:00.",
  "Never repeat, reword, or re-skin a task the user already has, and never revive one they keep skipping.",
  "XP scales with effort: 10-15 for 5-10 minutes, 15-25 for 15-30 minutes, 25-40 for an hour or more. Above 60 only for genuinely demanding multi-hour work.",
  "Every suggestion must be doable without buying anything or waiting on another person, unless the user's context says otherwise.",
  "Write plain text. No markdown symbols, no bold, no headings.",
  "Never use em dashes (—) or en dashes as punctuation. Use a comma, a full stop, or an arrow (→) instead.",
  "Give each suggestion a one-line reason tied to something concrete in the situation you were given.",
  "Where the user has named the obstacle blocking a path, aim at that obstacle. If the plan you are writing does not attack it, say so plainly rather than quietly planning around it.",
].join("\n");

interface ChatOptions {
  systemPrompt: string;
  userPrompt: string;
  toolName: string;
  toolDescription: string;
  parameters: Record<string, unknown>;
}

/** One OpenRouter call with a forced tool call. Returns the parsed arguments. */
export async function callPlanner({ systemPrompt, userPrompt, toolName, toolDescription, parameters }: ChatOptions): Promise<Record<string, unknown>> {
  const key = Deno.env.get("OPENROUTER_API_KEY");
  if (!key) throw new Error("OPENROUTER_API_KEY not configured");
  const model = Deno.env.get("OPENROUTER_MODEL") || "google/gemini-3.5-flash-lite";

  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "HTTP-Referer": "https://mindsetforest.app",
      "X-Title": "MindsetForest",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      tools: [{ type: "function", function: { name: toolName, description: toolDescription, parameters } }],
      tool_choice: { type: "function", function: { name: toolName } },
    }),
  });

  if (!response.ok) {
    if (response.status === 429) throw new Error("Rate limit exceeded, please try again later.");
    if (response.status === 402) throw new Error("Payment required. Please add AI credits.");
    console.error("AI gateway error:", response.status, await response.text());
    throw new Error("AI gateway error");
  }

  const data = await response.json();
  const args = data.choices?.[0]?.message?.tool_calls?.[0]?.function?.arguments;
  if (!args) return {};
  try {
    return replaceDashesDeep(JSON.parse(args)) as Record<string, unknown>;
  } catch {
    console.error("Failed to parse tool call arguments");
    return {};
  }
}

/**
 * House style: no em dashes in anything the AI writes. The rules above forbid
 * them; this catches whatever slips through, turning "a — b" into "a → b"
 * while leaving ranges like "20–30 min" alone.
 */
export function replaceDashes(text: string): string {
  return text
    .replace(/\s*[\u2014\u2015]+\s*/g, " → ")
    .replace(/\s+\u2013\s+/g, " → ")
    .replace(/ {2,}/g, " ")
    .replace(/^ → /, "→ ")
    .replace(/ → $/, " →");
}

export function replaceDashesDeep(value: unknown): unknown {
  if (typeof value === "string") return replaceDashes(value);
  if (Array.isArray(value)) return value.map(replaceDashesDeep);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = replaceDashesDeep(v);
    return out;
  }
  return value;
}
