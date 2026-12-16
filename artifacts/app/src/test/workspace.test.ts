import { describe, it, expect } from "vitest";
import {
  applyChanges, hiddenWidgets, hideChange, nextPosition, nextSize, orderWidgets, reorderChanges, resizeChange,
  shiftChanges, showChange, visibleWidgets, type LayoutRow,
} from "../lib/workspace-layout";
import {
  answerFor, answerPatch, canCancel, feedNote, fleetTask, groupNextActions, groupSessions, metricToday, preview,
  questionOptions, safeHref, sessionPending, smartPurpose, sortTasks, staticRows, taskMatches, taskRows, taskViewRows,
  nextActionViewRows, feedViewRows, reminderViewRows, showsCards,
  type AgentSession, type AgentTask, type NextAction,
} from "../lib/workspace-data";
import { validateWidgetSpec, safeHttpsUrl, thumbHostOk } from "../lib/workspace-widget-spec";
import { completeModuleOrder, introduceModules, offeredModules } from "../lib/workspace-module";
import widgetSpecCases from "./widget-spec-cases.json";

const row = (id: string, position: number, extra: Partial<LayoutRow> = {}): LayoutRow => ({ id, position, size: "medium", hidden: false, ...extra });
const ids = (rows: LayoutRow[]) => orderWidgets(rows).map((w) => w.id);
const apply = (rows: LayoutRow[], changes: ReturnType<typeof reorderChanges>) => applyChanges(rows, changes);

describe("widget layout over rows", () => {
  const rows = [row("a", 0), row("b", 1), row("c", 2, { hidden: true }), row("d", 3)];
  it("orders by position and separates the hidden ones", () => {
    expect(ids([row("z", 5), row("y", 1)])).toEqual(["y", "z"]);
    expect(visibleWidgets(rows).map((w) => w.id)).toEqual(["a", "b", "d"]);
    expect(hiddenWidgets(rows).map((w) => w.id)).toEqual(["c"]);
  });
  it("drag puts the widget in the other's place and renumbers", () => {
    const next = apply(rows, reorderChanges(rows, "d", "a"));
    expect(ids(next)).toEqual(["d", "a", "b", "c"]);
    expect(reorderChanges(rows, "a", "a")).toEqual([]);
    expect(reorderChanges(rows, "a", "nope")).toEqual([]);
  });
  it("arrows swap with the neighbour on screen, skipping hidden widgets", () => {
    const next = apply(rows, shiftChanges(rows, "b", 1));
    expect(ids(next)).toEqual(["a", "c", "d", "b"]);
    expect(visibleWidgets(next).map((w) => w.id)).toEqual(["a", "d", "b"]);
    expect(shiftChanges(rows, "a", -1)).toEqual([]);
    expect(shiftChanges(rows, "d", 1)).toEqual([]);
  });
  it("cycles sizes and hides or shows", () => {
    expect(nextSize("small")).toBe("medium");
    expect(nextSize("wide")).toBe("small");
    expect(resizeChange(row("a", 0, { size: "large" }))).toEqual({ id: "a", size: "wide" });
    expect(applyChanges(rows, [hideChange("a")]).find((w) => w.id === "a")!.hidden).toBe(true);
    expect(applyChanges(rows, [showChange("c")]).find((w) => w.id === "c")!.hidden).toBe(false);
  });
  it("never mutates the rows it was given", () => {
    const before = JSON.stringify(rows);
    apply(rows, reorderChanges(rows, "d", "a"));
    applyChanges(rows, [hideChange("a")]);
    expect(JSON.stringify(rows)).toBe(before);
  });
  it("adds a new widget at the end", () => {
    expect(nextPosition([])).toBe(0);
    expect(nextPosition(rows)).toBe(4);
  });
});

describe("widget spec validator", () => {
  const list = (items: unknown[]) => ({ title: "Places", type: "list", source: { kind: "static", items } });
  it("accepts a static list with links and thumbnails, and defaults the size", () => {
    const r = validateWidgetSpec(list([{ label: "Cafe", detail: "Bread", link: "https://example.com/x", thumb: "https://www.hmqe.org/demo/course-1.svg" }]));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.size).toBe("medium");
  });
  it("accepts the dynamic sources with their limits", () => {
    expect(validateWidgetSpec({ title: "Open", type: "table", source: { kind: "tasks", status: "queued", limit: 10 } }).ok).toBe(true);
    expect(validateWidgetSpec({ title: "Learn", type: "list", source: { kind: "notes", tags: ["learn"], limit: 5 } }).ok).toBe(true);
    expect(validateWidgetSpec({ title: "Pushups", type: "counter", source: { kind: "metric", metric_id: "3f2a1b4c-1234-4abc-8def-0123456789ab", goal: 50 } }).ok).toBe(true);
    expect(validateWidgetSpec({ title: "Feed", type: "feed", source: { kind: "feed", limit: 3 } }).ok).toBe(true);
  });
  it("refuses unknown fields, wrong kinds and types, and pairs a native type only with its source", () => {
    expect(validateWidgetSpec({ ...list([{ label: "a" }]), html: "<b>x</b>" }).ok).toBe(false);
    expect(validateWidgetSpec({ title: "x", type: "script", source: { kind: "static", items: [{ label: "a" }] } }).ok).toBe(false);
    expect(validateWidgetSpec({ title: "x", type: "list", source: { kind: "nope" } }).ok).toBe(false);
    expect(validateWidgetSpec({ title: "x", type: "list", source: { kind: "static", items: [{ label: "a", onclick: "x" }] } }).ok).toBe(false);
    expect(validateWidgetSpec({ title: "x", type: "feed", source: { kind: "tasks", limit: 3 } }).ok).toBe(false);
    expect(validateWidgetSpec({ title: "x", type: "counter", source: { kind: "notes", tags: [], limit: 3 } }).ok).toBe(false);
    expect(validateWidgetSpec({ title: "x", type: "list", source: { kind: "static", items: [{ label: "a" }] }, size: "huge" }).ok).toBe(false);
  });
  it("limits sizes of text, items, tags and numbers", () => {
    expect(validateWidgetSpec({ title: "", type: "list", source: { kind: "static", items: [{ label: "a" }] } }).ok).toBe(false);
    expect(validateWidgetSpec({ title: "t".repeat(61), type: "list", source: { kind: "static", items: [{ label: "a" }] } }).ok).toBe(false);
    expect(validateWidgetSpec(list(Array.from({ length: 31 }, (_, i) => ({ label: String(i) })))).ok).toBe(false);
    expect(validateWidgetSpec({ title: "x", type: "list", source: { kind: "notes", tags: ["a"], limit: 0 } }).ok).toBe(false);
    expect(validateWidgetSpec({ title: "x", type: "list", source: { kind: "notes", tags: ["a"], limit: 51 } }).ok).toBe(false);
    expect(validateWidgetSpec({ title: "x", type: "list", source: { kind: "notes", tags: ["a"], limit: 2.5 } }).ok).toBe(false);
    expect(validateWidgetSpec({ title: "x", type: "counter", source: { kind: "metric", metric_id: "3f2a1b4c-1234-4abc-8def-0123456789ab", goal: 0 } }).ok).toBe(false);
  });
  it("refuses angle brackets in any text field", () => {
    expect(validateWidgetSpec({ title: "<img>", type: "list", source: { kind: "static", items: [{ label: "a" }] } }).ok).toBe(false);
    expect(validateWidgetSpec(list([{ label: "a", detail: "x > y" }])).ok).toBe(false);
    expect(validateWidgetSpec({ title: "x", type: "list", source: { kind: "notes", tags: ["<b>"], limit: 3 } }).ok).toBe(false);
  });
  it("accepts https links only, without credentials", () => {
    for (const bad of ["http://a.example", "javascript:alert(1)", "data:text/html,x", "blob:https://a", "https://user:pw@a.example", "not a url", "https://" + "a".repeat(2000)]) {
      expect(validateWidgetSpec(list([{ label: "a", link: bad }])).ok).toBe(false);
      expect(safeHttpsUrl(bad)).toBeNull();
    }
    expect(safeHttpsUrl("https://a.example/path?q=1")).toBe("https://a.example/path?q=1");
  });
  it("normalises note tags the way the archive stores them, and refuses empty ones", () => {
    const r = validateWidgetSpec({ title: "Learn", type: "list", source: { kind: "notes", tags: ["#Learn", " learn ", "Nauka"], limit: 5 } });
    expect(r.ok).toBe(true);
    if (r.ok && r.value.source.kind === "notes") expect(r.value.source.tags).toEqual(["learn", "nauka"]);
    expect(validateWidgetSpec({ title: "x", type: "list", source: { kind: "notes", tags: ["#"], limit: 3 } }).ok).toBe(false);
    expect(validateWidgetSpec({ title: "x", type: "list", source: { kind: "notes", tags: Array.from({ length: 11 }, (_, i) => `t${i}`), limit: 3 } }).ok).toBe(false);
  });
  it("lowercases the assignee and bounds the metric goal", () => {
    const r = validateWidgetSpec({ title: "x", type: "table", source: { kind: "tasks", assignee: "Fleet", limit: 3 } });
    if (r.ok && r.value.source.kind === "tasks") expect(r.value.source.assignee).toBe("fleet");
    expect(validateWidgetSpec({ title: "x", type: "counter", source: { kind: "metric", metric_id: "3f2a1b4c-1234-4abc-8def-0123456789ab", goal: 2e9 } }).ok).toBe(false);
  });
  it("refuses a link with a quote in it, and reads an undefined field as absent", () => {
    expect(safeHttpsUrl('https://a.example/"x')).toBeNull();
    expect(validateWidgetSpec(list([{ label: "a", link: undefined, detail: undefined }])).ok).toBe(true);
    expect(validateWidgetSpec({ title: "x", type: "list", source: { kind: "static", items: [{ label: "a" }] }, size: null }).ok).toBe(false);
  });
  it("checks the text widget and the item count", () => {
    expect(validateWidgetSpec({ title: "Note", type: "text", source: { kind: "static", items: [{ label: "Hi", detail: "body" }] } }).ok).toBe(true);
    expect(validateWidgetSpec({ title: "Note", type: "text", source: { kind: "static", items: [{ label: "a" }, { label: "b" }] } }).ok).toBe(false);
  });
});

// The same case table the server copy (supabase/functions/mcp/widget-spec.ts) must pass.
describe("widget spec parity cases", () => {
  for (const c of widgetSpecCases) {
    it(`${c.name}: ${c.ok ? "accepted" : "refused"}`, () => {
      expect(validateWidgetSpec(c.input).ok).toBe(c.ok);
    });
  }
});

describe("widget rows", () => {
  it("maps static items and keeps only https links", () => {
    const r = staticRows([{ label: "A", link: "https://a.example", thumb: "https://img.example/a.png", done: true }]);
    expect(r[0]).toMatchObject({ label: "A", link: "https://a.example", done: true });
  });
  it("counts every matching task, not only the rows a list shows", () => {
    const list = Array.from({ length: 12 }, (_, i) => ({ id: `t${i}`, status: "queued", assignee: "fleet", title: `t${i}`, progress: "", result: null, error: null, updated_at: "2026-12-01" } as unknown as AgentTask));
    expect(taskMatches(list, { status: "queued" })).toHaveLength(12);
    expect(taskRows(list, { status: "queued", limit: 5 })).toHaveLength(5);
  });
  it("filters tasks by status and assignee, then limits", () => {
    const t = (id: string, status: AgentTask["status"], assignee: string) => ({ id, status, assignee, title: id, progress: "", result: null, error: null, updated_at: "2026-12-01" } as AgentTask);
    const list = [t("a", "queued", "fleet"), t("b", "done", "fleet"), t("c", "queued", "claude")];
    expect(taskRows(list, { status: "queued", limit: 10 }).map((x) => x.id)).toEqual(["a", "c"]);
    expect(taskRows(list, { assignee: "fleet", limit: 1 }).map((x) => x.id)).toEqual(["a"]);
    expect(taskViewRows(taskRows(list, { status: "done", limit: 5 }))[0].label).toBe("b");
  });
  it("maps next actions, feed items and reminders with https links only", () => {
    const na = { id: "1", project: "app", text: "Ship", why: "Due", ref: "https://github.com/x/y/pull/1", status: "open", created_at: "1" } as NextAction;
    expect(nextActionViewRows([na], "app", 5)[0].link).toBe("https://github.com/x/y/pull/1");
    expect(nextActionViewRows([na], "blog", 5)).toEqual([]);
    const feed = [{ id: "f", title: "V", url: "http://x.example", source: "YT", reason: "why", kind: "video", thumbnail_url: "https://t.example/a.jpg" } as never];
    expect(feedViewRows(feed, 5)[0]).toMatchObject({ label: "V", link: undefined, thumb: "https://t.example/a.jpg" });
    expect(reminderViewRows([{ id: "r", message: "Call", deliverAt: "2026-12-20T10:00:00.000Z" } as never], 3)[0].label).toBe("Call");
  });
  it("totals a metric for today against its goal", () => {
    const m = metricToday([{ value: 20, date: "2026-12-16" }, { value: 10, date: "2026-12-16" }, { value: 99, date: "2026-12-15" }], "2026-12-16", 20);
    expect(m).toEqual({ total: 30, share: 1 });
    expect(metricToday([{ value: 5, date: "2026-12-16" }], "2026-12-16").share).toBeNull();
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

describe("widget thumbnails and cards", () => {
  it("allows thumbs only on the known image hosts, over https", () => {
    expect(thumbHostOk("https://www.hmqe.org/demo/course-1.svg")).toBe(true);
    expect(thumbHostOk("https://i.ytimg.com/vi/abc/hqdefault.jpg")).toBe(true);
    expect(thumbHostOk("https://IMG-C.UDEMYCDN.COM/x.jpg")).toBe(true);
    expect(thumbHostOk("https://evil.example.com/a.jpg")).toBe(false);
    expect(thumbHostOk("https://hmqe.org.evil.example/a.jpg")).toBe(false);
    expect(thumbHostOk("http://www.hmqe.org/demo/course-1.svg")).toBe(false);
    expect(thumbHostOk("data:image/png;base64,AAAA")).toBe(false);
    expect(thumbHostOk(undefined)).toBe(false);
  });
  it("shows the card grid only for a static list with layout cards", () => {
    expect(showsCards("list", { kind: "static", layout: "cards" })).toBe(true);
    expect(showsCards("list", { kind: "static" })).toBe(false);
    expect(showsCards("list", { kind: "static", layout: "rows" })).toBe(false);
    expect(showsCards("checklist", { kind: "static", layout: "cards" })).toBe(false);
    expect(showsCards("table", { kind: "static", layout: "cards" })).toBe(false);
    expect(showsCards("list", { kind: "notes", layout: "cards" })).toBe(false);
  });
});

describe("drag to resize snaps to a preset", () => {
  it("snaps a dragged width to the nearest preset column count", async () => {
    const { snapSize, sizeChange } = await import("@/lib/workspace-layout");
    expect(snapSize(3)).toBe("small");
    expect(snapSize(3.4)).toBe("small");
    expect(snapSize(4.6)).toBe("medium");
    expect(snapSize(4.9)).toBe("medium");
    expect(snapSize(5.4)).toBe("large");
    expect(snapSize(7)).toBe("large");
    expect(snapSize(11)).toBe("wide");
    expect(snapSize(12)).toBe("wide");
    expect(sizeChange({ id: "a", size: "small" } as never, "small")).toEqual([]);
    expect(sizeChange({ id: "a", size: "small" } as never, "large")).toEqual([{ id: "a", size: "large" }]);
  });
});
