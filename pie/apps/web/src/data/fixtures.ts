import type { AppState, Note, Widget } from "@/core/types";

/** Demonstration data. Everything here is labelled as sample content in the UI. */
const day = 86_400_000;
const iso = (offsetDays = 0, h = 9, m = 0) => {
  const d = new Date(Date.now() + offsetDays * day);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};

const note = (p: Partial<Note> & Pick<Note, "id" | "title">): Note => ({
  body: "", tags: [], links: [], related: [], meta: {}, origin: "demo", history: [],
  createdAt: iso(-3), updatedAt: iso(-1), ...p,
});

export const defaultWidgets = (): Widget[] => [
  { id: "w-learn", title: "Learn", type: "learn", source: { type: "builtin" }, size: "medium", appearance: { accent: "violet", showTitle: true }, pinned: true, hidden: false, createdBy: "user" },
  { id: "w-projects", title: "Projects", type: "projects", source: { type: "builtin" }, size: "medium", appearance: { accent: "mint", showTitle: true }, pinned: true, hidden: false, createdBy: "user" },
  { id: "w-remember", title: "Remember", type: "remember", source: { type: "builtin" }, size: "medium", appearance: { accent: "amber", showTitle: true }, pinned: true, hidden: false, createdBy: "user" },
  { id: "w-feed", title: "My Feed", type: "feed", source: { type: "builtin" }, size: "wide", appearance: { accent: "magenta", showTitle: true }, pinned: true, hidden: false, createdBy: "user" },
  { id: "w-today", title: "Today", type: "today", source: { type: "builtin" }, size: "large", appearance: { accent: "cyan", showTitle: true }, pinned: true, hidden: false, createdBy: "user" },
  { id: "w-agents", title: "AI Agents", type: "agents", source: { type: "builtin" }, size: "large", appearance: { accent: "indigo", showTitle: true }, pinned: true, hidden: false, createdBy: "user" },
  { id: "w-pushups", title: "Push-ups", type: "counter", source: { type: "metric", metric: "push-ups" }, size: "small", appearance: { accent: "coral", showTitle: true }, pinned: true, hidden: false, createdBy: "user" },
  { id: "w-reading", title: "Pages read", type: "progress", source: { type: "metric", metric: "pages" }, size: "small", appearance: { accent: "cyan", showTitle: true }, pinned: true, hidden: false, createdBy: "user" },
  { id: "w-observations", title: "Observations", type: "list", source: { type: "tag_query", tags: ["observation"], limit: 4 }, size: "medium", appearance: { accent: "violet", showTitle: true }, pinned: true, hidden: false, createdBy: "user" },
  { id: "w-quick", title: "Quick actions", type: "quick-actions", source: { type: "builtin" }, size: "small", appearance: { accent: "neutral", showTitle: true }, pinned: true, hidden: false, createdBy: "user" },
];

export const fixtures = (): AppState => ({
  version: 1,
  notes: [
    note({ id: "n-auth", title: "Authenticity when AI writes everything", body: "If anyone can produce polished text, the signal moves to what you actually did and noticed. Proof of work becomes proof of life.", tags: ["observation", "philosophy"], createdAt: iso(-1, 22) }),
    note({ id: "n-attn", title: "Attention is the real budget", body: "I notice I plan in hours but spend in attention. A good day had three moments of full attention, not eight hours.", tags: ["observation", "philosophy"], createdAt: iso(-2, 8) }),
    note({ id: "n-curious", title: "Curiosity beats discipline for learning", body: "Every course I finished, I finished because one question kept pulling me. Design the system around questions.", tags: ["observation", "learn"], createdAt: iso(-4, 19) }),
    note({ id: "n-wing", title: "Sil Lim Tao: elbow position", body: "Fook sau: elbow one fist from the body, centreline. Slow is the training.", tags: ["learn", "wing-chun"], createdAt: iso(-5, 7) }),
    note({
      id: "n-yt-ideas", title: "YouTube Ideas", body: "Ideas drafted from recent philosophical observations.",
      tags: ["youtube-ideas", "content-seed"], origin: "user",
      intelligence: {
        purpose: "Discover potential video ideas from my recent thoughts.",
        aiReadInstruction: "Analyze recent philosophical observations and generate original video ideas consistent with MindsetForest.",
        contextRelevance: "when-related",
        sources: { tags: ["philosophy", "observation"], periodDays: 14 },
        updatePolicy: { mode: "scheduled", frequency: "daily", preserveAcceptedItems: true },
      },
    }),
    note({ id: "n-rule", title: "Rule: one project gets the morning", body: "The first 90 minutes go to the project with the nearest real deadline.", tags: ["personal-rule", "identity"], origin: "user" }),
  ],
  tags: [
    { name: "identity", meaning: "Who I am and want to become", accent: "violet", defaultView: "list", inContext: true, contextPriority: 1 },
    { name: "current-context", meaning: "What is true right now", accent: "cyan", defaultView: "compact", inContext: true, contextPriority: 0.9, contextTtlDays: 7 },
    { name: "remember", meaning: "Commitments with a date", accent: "amber", defaultView: "list", inContext: true, contextPriority: 0.8 },
    { name: "project", meaning: "Active project", accent: "mint", defaultView: "board", inContext: true, contextPriority: 0.7 },
    { name: "learn", meaning: "Learning material and notes", accent: "indigo", defaultView: "list", inContext: false, contextPriority: 0.5 },
    { name: "youtube-ideas", meaning: "Video ideas", accent: "magenta", defaultView: "board", inContext: false, contextPriority: 0.4 },
    { name: "observation", meaning: "Something I noticed", accent: "violet", defaultView: "list", inContext: true, contextPriority: 0.5, contextTtlDays: 30 },
    { name: "philosophy", meaning: "Ideas about life and thinking", accent: "indigo", defaultView: "list", inContext: false, contextPriority: 0.4 },
    { name: "decision", meaning: "A choice and why", accent: "mint", defaultView: "list", inContext: true, contextPriority: 0.6 },
    { name: "hypothesis", meaning: "Unverified belief to test", accent: "coral", defaultView: "list", inContext: true, contextPriority: 0.4 },
    { name: "agent-result", meaning: "Output delivered by an agent", accent: "indigo", defaultView: "list", inContext: false, contextPriority: 0.3 },
  ],
  widgets: defaultWidgets(),
  courses: [
    { id: "c-wing", title: "Wing Chun: Sil Lim Tao", provider: "Udemy", thumb: "coral", glyph: "🥋", lesson: "Section 3 · Fook Sau and the centreline", lessonMinutes: 14, progress: 42, nextLessons: ["Tan Sau timing", "Bong Sau angle", "Full form at slow tempo"], concepts: ["Centreline", "Economy of motion", "Elbow position"], harness: "synced" },
    { id: "c-car", title: "Car Flipping: The Art of Car Business", provider: "Udemy", thumb: "amber", glyph: "🚗", lesson: "Pricing a used car in 10 minutes", lessonMinutes: 22, progress: 67, nextLessons: ["Negotiation scripts", "Paperwork and registration"], concepts: ["Margin of safety", "Market comps"], harness: "pending" },
    { id: "c-genai", title: "Generative AI for Digital Marketing", provider: "Coursera", thumb: "violet", glyph: "✦", lesson: "Prompting for brand voice", lessonMinutes: 18, progress: 23, nextLessons: ["Image generation workflows", "Measuring content lift"], concepts: ["Brand voice", "Prompt templates"], harness: "not-exported" },
    { id: "c-cpp", title: "C++ Programming", provider: "Udemy", thumb: "cyan", glyph: "{ }", lesson: "Move semantics", lessonMinutes: 31, progress: 58, nextLessons: ["Smart pointers", "RAII in practice"], concepts: ["Ownership", "rvalue references"], harness: "synced" },
    { id: "c-mech", title: "Mechanical Engineering Basics", provider: "edX", thumb: "mint", glyph: "⚙︎", lesson: "Stress and strain", lessonMinutes: 26, progress: 11, nextLessons: ["Hooke's law", "Beam bending"], concepts: ["Young's modulus"], harness: "not-exported" },
  ],
  projects: [
    { id: "p-rybia", name: "RybiaPaka", icon: "🐟", accent: "cyan", progress: 72, description: "Fishing gear shop and community.", focus: "Product pages for winter stock", nextAction: "Write copy for the three best sellers", state: "Store live, 40 products listed. Winter stock arriving.", decisions: ["Ship only within PL until March"], questions: ["Is a loyalty program worth it at this size?"], agentTasks: ["Research competitor pricing"], activity: ["Updated 12 product photos", "Answered 3 customer emails"] },
    { id: "p-mf", name: "MindsetForest", icon: "🌲", accent: "violet", progress: 56, description: "Personal operating environment.", focus: "Next-generation Home prototype", nextAction: "Review widget edit mode on mobile", state: "Production app stable; prototype of the new environment in progress.", decisions: ["Keep Supabase as the backend", "Note-first architecture"], questions: ["Which agents get write access first?"], agentTasks: ["Draft MCP tool list"], activity: ["Fixed session expiry", "Shipped mosaic layout"] },
    { id: "p-lh", name: "LearningHarness", icon: "🧠", accent: "indigo", progress: 40, description: "Turning courses into durable knowledge.", focus: "Export format for transcripts", nextAction: "Decide on concept-card schema", state: "Import works for two providers.", decisions: [], questions: ["Flashcards or concept maps first?"], agentTasks: [], activity: ["Imported Wing Chun transcript"] },
    { id: "p-yt", name: "YouTube", icon: "▶︎", accent: "coral", progress: 28, description: "Channel about thinking and self-direction.", focus: "First three scripts", nextAction: "Outline the authenticity video", state: "Two ideas outlined, none recorded.", decisions: ["Long-form first"], questions: ["Face cam or voice-over?"], agentTasks: ["Find 5 reference channels"], activity: ["Saved idea: authenticity and AI"] },
    { id: "p-biz", name: "Business Experiments", icon: "⚗︎", accent: "amber", progress: 15, description: "Small bets with a clear stop rule.", focus: "Car flip #1", nextAction: "Shortlist three listings under budget", state: "Budget set, no purchase yet.", decisions: ["Max 2 weeks per experiment"], questions: [], agentTasks: [], activity: [] },
  ],
  reminders: [
    { id: "r-uni", title: "Submit university assignment", due: iso(3, 23, 59), priority: "high", status: "open", source: "demo" },
    { id: "r-dentist", title: "Dentist appointment", due: iso(5, 10, 30), priority: "normal", status: "open", source: "demo" },
    { id: "r-call", title: "Call Marek about the van", due: iso(1, 18), priority: "normal", status: "open", source: "demo" },
    { id: "r-buy", title: "Buy chalk and resistance bands", priority: "low", status: "open", source: "demo" },
    { id: "r-revisit", title: "Revisit: curiosity beats discipline", priority: "low", status: "open", source: "demo" },
  ],
  feed: [
    { id: "f1", title: "How memory actually consolidates during sleep", kind: "video", source: "YouTube · sample", minutes: 18, category: "Learning", reason: "You logged short sleep twice this week and are studying daily.", url: "https://www.youtube.com/", accent: "indigo", sample: true },
    { id: "f2", title: "The case for slow productivity", kind: "podcast", source: "Podcast · sample", minutes: 52, category: "Work", reason: "Matches your note “Attention is the real budget”.", url: "https://example.com/", accent: "violet", sample: true },
    { id: "f3", title: "Sil Lim Tao in slow motion, annotated", kind: "video", source: "YouTube · sample", minutes: 9, category: "Wing Chun", reason: "Next lesson in your course covers Tan Sau.", url: "https://www.youtube.com/", accent: "coral", sample: true },
    { id: "f4", title: "Reading used-car history reports", kind: "article", source: "Article · sample", minutes: 7, category: "Business", reason: "Car flip experiment is your current focus.", url: "https://example.com/", accent: "amber", sample: true },
    { id: "f5", title: "From a year ago: “Write the question first”", kind: "rediscover", source: "Your Archive", category: "Rediscover", reason: "Related to three notes you wrote this week.", url: "https://example.com/", accent: "mint", sample: true },
  ],
  context: [
    { id: "x1", kind: "identity", text: "Builder who learns by making things; prefers depth over breadth.", certainty: "declared", origin: "user", enabled: true, updatedAt: iso(-30), tags: ["identity"] },
    { id: "x2", kind: "aspiration", text: "Run a YouTube channel about thinking and self-direction.", certainty: "declared", origin: "user", enabled: true, updatedAt: iso(-20), tags: ["identity"] },
    { id: "x3", kind: "goal", text: "Finish Sil Lim Tao form by March.", certainty: "plan", origin: "user", enabled: true, updatedAt: iso(-10), tags: ["learn"] },
    { id: "x4", kind: "project", text: "MindsetForest next-generation prototype is the main focus this month.", certainty: "declared", origin: "user", enabled: true, updatedAt: iso(-2), tags: ["project"] },
    { id: "x5", kind: "interest", text: "Philosophy of attention, authenticity, AI agents.", certainty: "observed", origin: "ai", enabled: true, updatedAt: iso(-3), tags: ["philosophy"] },
    { id: "x6", kind: "temporary", text: "Exam session at university until the end of the month.", certainty: "declared", origin: "user", enabled: true, expiresAt: iso(20), updatedAt: iso(-1), tags: ["current-context"] },
    { id: "x7", kind: "learning", text: "Five active courses; C++ and Wing Chun have the most momentum.", certainty: "verified", origin: "user", enabled: true, updatedAt: iso(0), tags: ["learn"] },
    { id: "x8", kind: "question", text: "Which agents should get write access first?", certainty: "declared", origin: "user", enabled: true, updatedAt: iso(-2), tags: ["decision"] },
    { id: "x9", kind: "commitment", text: "University assignment due Friday.", certainty: "verified", origin: "user", enabled: true, updatedAt: iso(0), tags: ["remember"] },
    { id: "x10", kind: "observation", text: "Most productive mornings start without the phone.", certainty: "observed", origin: "user", enabled: true, updatedAt: iso(-6), tags: ["observation"] },
    { id: "x11", kind: "hypothesis", text: "Evening learning sticks better than morning learning for you.", certainty: "hypothesis", origin: "ai", enabled: true, updatedAt: iso(-4), tags: ["hypothesis"] },
  ],
  activity: [
    { id: "a1", category: "work", label: "MindsetForest", start: iso(0, 8), minutes: 95, measure: "measured", source: "Computer tracker" },
    { id: "a2", category: "learning", label: "C++ · Move semantics", start: iso(0, 10), minutes: 40, measure: "measured", source: "Computer tracker" },
    { id: "a3", category: "exercise", label: "Wing Chun practice", start: iso(0, 12), minutes: 30, measure: "manual", source: "Chat" },
    { id: "a4", category: "creation", label: "Script outline", start: iso(0, 13), minutes: 35, measure: "measured", source: "Computer tracker" },
    { id: "a5", category: "delegating", label: "Agent research brief", start: iso(0, 14), minutes: 15, measure: "estimate", source: "AI estimate" },
    { id: "a6", category: "entertainment", label: "YouTube", start: iso(0, 15), minutes: 25, measure: "measured", source: "Phone tracker" },
  ],
  metrics: [
    { id: "m1", metric: "push-ups", value: 30, unit: "reps", at: iso(0, 7), origin: "demo" },
    { id: "m2", metric: "pages", value: 12, unit: "pages", at: iso(0, 7, 30), origin: "demo" },
  ],
  agents: [
    { id: "g1", agent: "Grokbot", title: "Morning feed research", status: "done", updatedAt: iso(0, 6), result: "5 sample items added to My Feed" },
    { id: "g2", agent: "Claude", title: "Draft MCP tool list for MindsetForest", status: "running", updatedAt: iso(0, 9) },
    { id: "g3", agent: "Grokbot", title: "Competitor pricing for RybiaPaka", status: "queued", updatedAt: iso(0, 9) },
  ],
  chat: [],
  audit: [],
});
