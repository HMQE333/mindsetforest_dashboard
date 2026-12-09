import type { AppState, ChatMessage } from "@/core/types";
import { store, uid } from "@/data/store";

/**
 * A provider turns a message into proposed operations. The demo provider is a
 * fixed set of rules and says so in the UI; OpenRouter / Claude / ChatGPT /
 * Grokbot providers plug in behind the same interface later and must return
 * operations, never raw writes.
 */
export interface Operation {
  icon: string;
  label: string;
  detail: string;
  apply: (s: AppState) => AppState;
}
export interface ProviderReply { text: string; ops: Operation[]; suggestions?: string[] }
export interface AiProvider { id: string; label: string; isSimulated: boolean; reply(text: string, s: AppState): Promise<ProviderReply> }

const now = () => new Date().toISOString();
const nextWeekday = (name: string) => {
  const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const target = days.indexOf(name.toLowerCase());
  const d = new Date();
  const diff = (target - d.getDay() + 7) % 7 || 7;
  d.setDate(d.getDate() + diff); d.setHours(23, 59, 0, 0);
  return d.toISOString();
};

const METRICS: { re: RegExp; metric: string; unit: string }[] = [
  { re: /(\d+)\s*(push[- ]?ups?|pompek|pompki)/i, metric: "push-ups", unit: "reps" },
  { re: /(\d+)\s*(pages?|stron)/i, metric: "pages", unit: "pages" },
  { re: /(\d+)\s*(minutes?|min)\s*(of\s*)?(meditation|medytacji)/i, metric: "meditation", unit: "min" },
];

export const demoProvider: AiProvider = {
  id: "demo",
  label: "Demo mode",
  isSimulated: true,
  async reply(text) {
    const t = text.trim();
    const ops: Operation[] = [];

    for (const m of METRICS) {
      const hit = t.match(m.re);
      if (hit) {
        const value = Number(hit[1]);
        ops.push({
          icon: "activity", label: `Logged ${value} ${m.unit}`, detail: `Metric · ${m.metric}`,
          apply: (s) => ({ ...s, metrics: [{ id: uid("m"), metric: m.metric, value, unit: m.unit, at: now(), origin: "ai" }, ...s.metrics] }),
        });
      }
    }
    if (ops.length) return { text: "Recorded. Both entries are in Today and in their widgets.", ops };

    const due = t.match(/\b(on\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i);
    if (/\b(need to|have to|must|remind me|don't forget|submit)\b/i.test(t)) {
      const title = t.replace(/^i (need|have) to\s+/i, "").replace(/\s+(on|by)\s+\w+day\.?$/i, "").replace(/\.$/, "");
      const cap = title.charAt(0).toUpperCase() + title.slice(1);
      return {
        text: "Saved as a commitment.",
        ops: [{
          icon: "bell", label: `Reminder: ${cap}`, detail: due ? `Due ${due[2]} · #remember` : "No date · #remember",
          apply: (s) => ({ ...s, reminders: [{ id: uid("r"), title: cap, due: due ? nextWeekday(due[2]) : undefined, priority: "high", status: "open", source: "ai" }, ...s.reminders] }),
        }],
        suggestions: ["Add a reminder the day before", "Block 2 hours on Thursday"],
      };
    }

    if (/\bwidget\b/i.test(t)) {
      const wid = uid("w");
      const nid = uid("n");
      const tagMatch = t.match(/youtube/i) ? "youtube-ideas" : "observation";
      return {
        text: "Created a note that holds the instruction, and a widget that shows it. Ideas fill in when a real model is connected; the demo adds three placeholders.",
        ops: [
          {
            icon: "file", label: "Note: YouTube ideas from recent notes", detail: "Instruction stored on the note · #youtube-ideas",
            apply: (s) => ({
              ...s,
              notes: [
                ...["Proof of life: authenticity after AI", "Attention as a budget, not hours", "Questions over discipline"].map((title, i) => ({
                  id: `${nid}-${i}`, title, body: "Sample idea (demo mode).", tags: ["youtube-ideas"], links: [], related: [], meta: {}, origin: "ai" as const,
                  createdAt: now(), updatedAt: now(), history: [],
                })),
                ...s.notes,
              ],
            }),
          },
          {
            icon: "layout", label: "Widget: YouTube Ideas", detail: "List · tag #youtube-ideas · pinned to Home",
            apply: (s) => ({
              ...s,
              widgets: [...s.widgets, { id: wid, title: "YouTube Ideas", type: "list", source: { type: "tag_query", tags: [tagMatch], limit: 10 }, size: "medium", appearance: { accent: "magenta", showTitle: true }, pinned: true, hidden: false, createdBy: "ai" }],
            }),
          },
        ],
      };
    }

    const out = t.match(/going (outside|out|for a walk|to the gym).*?(\d+)\s*(minutes|min)/i);
    if (out) {
      const minutes = Number(out[2]);
      return {
        text: `Enjoy it. I'll keep things quiet for ${minutes} minutes.`,
        ops: [
          {
            icon: "clock", label: `Away for ~${minutes} min`, detail: "Temporary context · expires on its own",
            apply: (s) => ({ ...s, context: [{ id: uid("x"), kind: "temporary", text: `Outside for about ${minutes} minutes.`, certainty: "declared", origin: "user", enabled: true, expiresAt: new Date(Date.now() + minutes * 60_000).toISOString(), updatedAt: now(), tags: ["current-context"] }, ...s.context] }),
          },
          {
            icon: "activity", label: "Proposed session: Outside", detail: `${minutes} min · manual, confirm later`,
            apply: (s) => ({ ...s, activity: [...s.activity, { id: uid("a"), category: "exercise", label: "Outside", start: now(), minutes, measure: "manual", source: "Chat" }] }),
          },
        ],
      };
    }

    if (/\b(thought|idea|noticed|observation|realised|realized)\b/i.test(t)) {
      const title = t.replace(/^i (have|had) (an? )?(interesting )?(thought|idea) about\s*/i, "").replace(/\.$/, "");
      const cap = title.charAt(0).toUpperCase() + title.slice(1);
      return {
        text: "Saved your words as written. Suggested tags are below; tap to add.",
        ops: [{
          icon: "file", label: `Observation: ${cap}`, detail: "Original text kept · #observation",
          apply: (s) => ({ ...s, notes: [{ id: uid("n"), title: cap, body: t, tags: ["observation"], links: [], related: [], meta: {}, origin: "user", createdAt: now(), updatedAt: now(), history: [] }, ...s.notes] }),
        }],
        suggestions: ["#philosophy", "#youtube-ideas", "#identity"],
      };
    }

    return {
      text: "Saved to your notes. In demo mode I only recognise a few patterns. Try one of the examples below.",
      ops: [{
        icon: "file", label: "Quick capture", detail: "Note · untagged",
        apply: (s) => ({ ...s, notes: [{ id: uid("n"), title: t.slice(0, 60), body: t, tags: [], links: [], related: [], meta: {}, origin: "user", createdAt: now(), updatedAt: now(), history: [] }, ...s.notes] }),
      }],
      suggestions: EXAMPLES,
    };
  },
};

export const EXAMPLES = [
  "I did 15 push-ups and read 20 pages.",
  "I need to submit my university assignment on Friday.",
  "I have an interesting thought about authenticity in the age of AI.",
  "Create a widget with ten potential YouTube ideas based on my recent philosophical notes.",
  "I am going outside for approximately 30 minutes.",
];

/** Send a message: record it, ask the provider, apply its operations as one undo step. */
export async function send(text: string, provider: AiProvider = demoProvider) {
  const userMsg: ChatMessage = { id: uid("c"), role: "user", text, at: now() };
  store.update("user", "chat", "chat", (s) => ({ ...s, chat: [...s.chat, userMsg] }));
  const reply = await provider.reply(text, store.get());
  const undoId = reply.ops.length
    ? store.update(`assistant:${provider.id}`, "apply_operations", reply.ops.map((o) => o.label).join("; "), (s) => reply.ops.reduce((acc, op) => op.apply(acc), s), true)
    : undefined;
  const sys: ChatMessage = {
    id: uid("c"), role: "system", text: reply.text, at: now(), undoId, suggestions: reply.suggestions,
    ops: reply.ops.map((o) => ({ icon: o.icon, label: o.label, detail: o.detail })),
  };
  store.update("assistant", "chat", "chat", (s) => ({ ...s, chat: [...s.chat, sys] }));
}
