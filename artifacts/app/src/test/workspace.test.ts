import { describe, it, expect } from "vitest";
import {
  DEFAULT_LAYOUT, layoutReducer, normalizeLayout, visibleWidgets, hiddenWidgets, sameLayout, WIDGETS,
  type WorkspaceLayout,
} from "../lib/workspace-layout";
import {
  answerFor, answerPatch, canCancel, feedNote, fleetTask, groupNextActions, groupSessions, preview,
  questionOptions, safeHref, sessionPending, smartPurpose, sortTasks,
  type AgentSession, type AgentTask, type NextAction,
} from "../lib/workspace-data";
import { completeModuleOrder, introduceModules, offeredModules } from "../lib/workspace-module";

const ids = (l: WorkspaceLayout) => l.widgets.map((w) => w.id);

describe("normalizeLayout", () => {
  it("gives the default for nothing or garbage", () => {
    expect(normalizeLayout(undefined)).toEqual(DEFAULT_LAYOUT);
    expect(normalizeLayout("x")).toEqual(DEFAULT_LAYOUT);
    expect(normalizeLayout({ widgets: "no" })).toEqual(DEFAULT_LAYOUT);
  });
  it("keeps the stored order, drops unknown and repeated widgets, appends missing ones", () => {
    const l = normalizeLayout({ widgets: [{ id: "smart", size: "wide", hidden: true }, { id: "bogus" }, { id: "smart" }, { id: "feed", size: "large" }] });
    expect(ids(l).slice(0, 2)).toEqual(["smart", "feed"]);
    expect(l.widgets[0]).toEqual({ id: "smart", size: "wide", hidden: true });
    expect(new Set(ids(l))).toEqual(new Set(Object.keys(WIDGETS)));
    expect(l.widgets.length).toBe(Object.keys(WIDGETS).length);
  });
  it("falls back to the default size when the stored one is not allowed", () => {
    const l = normalizeLayout({ widgets: [{ id: "feed", size: "medium" }] });
    expect(l.widgets[0].size).toBe("wide");
  });
});

describe("layoutReducer", () => {
  const base = normalizeLayout(undefined);
  it("moves a widget to another's place", () => {
    const l = layoutReducer(base, { type: "move", from: "smart", to: "waiting" });
    expect(ids(l)[0]).toBe("smart");
    expect(ids(l)[1]).toBe("waiting");
    expect(layoutReducer(base, { type: "move", from: "smart", to: "smart" })).toBe(base);
  });
  it("shifts among visible widgets, skipping hidden ones, and stops at the ends", () => {
    const hidden = layoutReducer(base, { type: "hide", id: "agents" });
    const l = layoutReducer(hidden, { type: "shift", id: "waiting", by: 1 });
    expect(visibleWidgets(l).map((w) => w.id).slice(0, 2)).toEqual(["feed", "waiting"]);
    expect(layoutReducer(base, { type: "shift", id: "waiting", by: -1 })).toBe(base);
    expect(layoutReducer(base, { type: "shift", id: "smart", by: 1 })).toBe(base);
  });
  it("cycles through the widget's own sizes", () => {
    let l = base;
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) { l = layoutReducer(l, { type: "resize", id: "next" }); seen.push(l.widgets.find((w) => w.id === "next")!.size); }
    expect(seen).toEqual(["wide", "medium", "large"]);
    const feed = layoutReducer(base, { type: "resize", id: "feed" });
    expect(feed.widgets.find((w) => w.id === "feed")!.size).toBe("large");
  });
  it("hides, restores and resets", () => {
    const h = layoutReducer(base, { type: "hide", id: "feed" });
    expect(hiddenWidgets(h).map((w) => w.id)).toEqual(["feed"]);
    const s = layoutReducer(h, { type: "show", id: "feed" });
    expect(hiddenWidgets(s)).toEqual([]);
    expect(sameLayout(layoutReducer(h, { type: "reset" }), DEFAULT_LAYOUT)).toBe(true);
  });
  it("never mutates the state it was given", () => {
    const before = JSON.stringify(base);
    layoutReducer(base, { type: "move", from: "feed", to: "waiting" });
    layoutReducer(base, { type: "hide", id: "feed" });
    expect(JSON.stringify(base)).toBe(before);
  });
});

describe("questions", () => {
  it("cleans the options", () => {
    expect(questionOptions(["a", " a ", "", 3, null, "b"])).toEqual(["a", "3", "b"]);
    expect(questionOptions("a")).toEqual([]);
  });
  it("maps each reply to the stored answer", () => {
    expect(answerFor({ kind: "approve", options: [] }, { kind: "approve", approve: true })).toEqual({ ok: true, answer: "yes" });
    expect(answerFor({ kind: "approve", options: [] }, { kind: "approve", approve: false })).toEqual({ ok: true, answer: "no" });
    expect(answerFor({ kind: "choice", options: ["A", "B"] }, { kind: "choice", option: "B" })).toEqual({ ok: true, answer: "B" });
    expect(answerFor({ kind: "choice", options: ["A"] }, { kind: "choice", option: "C" }).ok).toBe(false);
    expect(answerFor({ kind: "text", options: [] }, { kind: "text", text: "  hi  " })).toEqual({ ok: true, answer: "hi" });
    expect(answerFor({ kind: "text", options: [] }, { kind: "text", text: "  " }).ok).toBe(false);
    expect(answerFor({ kind: "text", options: [] }, { kind: "text", text: "x".repeat(5001) }).ok).toBe(false);
    expect(answerFor({ kind: "login", options: [] }, { kind: "login" })).toEqual({ ok: true, answer: "done" });
  });
  it("refuses a reply of another kind", () => {
    expect(answerFor({ kind: "text", options: [] }, { kind: "approve", approve: true }).ok).toBe(false);
  });
  it("settles a question with the answer and the time", () => {
    const now = new Date("2026-12-09T10:00:00Z");
    expect(answerPatch("yes", now)).toEqual({ status: "answered", answer: "yes", answered_at: "2026-12-09T10:00:00.000Z" });
  });
});

describe("tasks", () => {
  it("builds the Fleet task from the text", () => {
    expect(fleetTask("   ")).toBeNull();
    expect(fleetTask("\n  Book a table\nfor two at 8")).toEqual({
      assignee: "fleet", created_by: "user", title: "Book a table", instruction: "Book a table\nfor two at 8",
    });
    const long = fleetTask("y".repeat(300))!;
    expect(long.title.length).toBe(200);
    expect(long.title.endsWith("…")).toBe(true);
  });
  it("cancels only queued or running work", () => {
    expect(canCancel("queued")).toBe(true);
    expect(canCancel("running")).toBe(true);
    expect(canCancel("waiting")).toBe(false);
    expect(canCancel("done")).toBe(false);
  });
  it("puts work in flight first, newest first", () => {
    const t = (id: string, status: AgentTask["status"], updated_at: string) => ({ id, status, updated_at } as AgentTask);
    const out = sortTasks([t("a", "done", "2026-12-09"), t("b", "queued", "2026-12-01"), t("c", "running", "2026-12-02"), t("d", "queued", "2026-12-05")]);
    expect(out.map((x) => x.id)).toEqual(["c", "d", "b", "a"]);
  });
  it("previews a result on one line", () => {
    expect(preview("a\n\n b")).toBe("a b");
    expect(preview("x".repeat(200), 10)).toBe("xxxxxxxxx…");
    expect(preview(null)).toBe("");
  });
});

describe("sessions", () => {
  const s = (id: string, agent_name: string, status: AgentSession["status"], updated_at: string) => ({ id, agent_name, status, updated_at } as AgentSession);
  it("groups by agent, active first", () => {
    const g = groupSessions([s("1", "claude", "done", "2026-12-09"), s("2", "grokbot", "active", "2026-12-01"), s("3", "claude", "idle", "2026-12-02")]);
    expect(g.map((x) => x.agent)).toEqual(["grokbot", "claude"]);
    expect(g[1].sessions.map((x) => x.id)).toEqual(["3", "1"]);
  });
  it("reads the pending list as strings", () => {
    expect(sessionPending(["Review PR", 3, " ", " Merge "])).toEqual(["Review PR", "Merge"]);
    expect(sessionPending({})).toEqual([]);
  });
});

describe("next actions", () => {
  const a = (id: string, project: string, created_at: string, status: NextAction["status"] = "open") => ({ id, project, created_at, status } as NextAction);
  it("groups open actions by project, busiest first", () => {
    const g = groupNextActions([a("1", "app", "2"), a("2", "blog", "1"), a("3", "app", "1"), a("4", "app", "3", "dismissed"), a("5", " ", "1")]);
    expect(g.map((x) => x.project)).toEqual(["app", "blog", "Other"]);
    expect(g[0].actions.map((x) => x.id)).toEqual(["3", "1"]);
  });
  it("links only http(s) refs", () => {
    expect(safeHref("https://github.com/x/y/pull/1")).toBe("https://github.com/x/y/pull/1");
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("PR #12")).toBeNull();
  });
});

describe("feed and smart notes", () => {
  it("makes the Archive note from a feed card", () => {
    expect(feedNote({ title: " T ", url: "https://x.y", reason: "Because" })).toEqual({
      title: "T", content: "Because\n\nhttps://x.y", tags: ["feed"], source_url: "https://x.y",
    });
    expect(feedNote({ title: "T", url: "https://x.y", reason: "" }).content).toBe("https://x.y");
  });
  it("reads the purpose of a smart note", () => {
    expect(smartPurpose({ purpose: " Track sleep " })).toBe("Track sleep");
    expect(smartPurpose({ purpose: 3 })).toBe("");
    expect(smartPurpose(null)).toBe("");
  });
});

describe("introducing the Workspace module", () => {
  it("switches it on once and remembers that it was offered", () => {
    const once = introduceModules({ enabledModules: ["dashboard", "tracker"] });
    expect(once.enabledModules).toEqual(["dashboard", "tracker", "workspace"]);
    expect(once.introducedModules).toEqual(["workspace"]);
    const off = { ...once, enabledModules: ["dashboard", "tracker"] };
    expect(introduceModules(off)).toBe(off);
  });
  it("keeps it off when a user on the default list switches it off", () => {
    // Defaults carry the marker; a save of an explicit list carries it too.
    const defaults = { enabledModules: ["dashboard", "workspace", "tracker"], introducedModules: offeredModules(undefined) };
    const saved = { ...defaults, enabledModules: ["dashboard", "tracker"], introducedModules: offeredModules(defaults.introducedModules) };
    const reloaded = introduceModules(saved);
    expect(reloaded.enabledModules).toEqual(["dashboard", "tracker"]);
    // The assistant's toggle writes the marker the same way.
    expect(introduceModules({ enabledModules: ["dashboard"], introducedModules: offeredModules(undefined) }).enabledModules).toEqual(["dashboard"]);
    expect(offeredModules(["other", "workspace"])).toEqual(["other", "workspace"]);
  });
  it("places a module the saved order does not know after its default predecessor", () => {
    const defaults = ["dashboard", "workspace", "tracker", "paths"] as const;
    expect(completeModuleOrder(["tracker", "dashboard", "paths"], defaults)).toEqual(["tracker", "dashboard", "workspace", "paths"]);
    expect(completeModuleOrder(undefined, defaults)).toEqual([...defaults]);
    expect(completeModuleOrder(["paths", "gone", "paths"], defaults)).toEqual(["dashboard", "workspace", "tracker", "paths"]);
  });
});
