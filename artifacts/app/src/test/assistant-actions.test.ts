import { describe, it, expect } from "vitest";
import { parseActions, describeAction, buildActionInstructions, draftLine, spokenReadBack, ACTION_SCOPE } from "../lib/assistant-actions";

const block = (json: unknown) => `Sure.\n\`\`\`action\n${JSON.stringify(json)}\n\`\`\``;

describe("assistant apply_preset action", () => {
  it("parses apply_preset when the dashboard scope is granted", () => {
    const { text, actions } = parseActions(block([{ type: "apply_preset", presetName: "  Monk mode " }]), ["dashboard"]);
    expect(text).toBe("Sure.");
    expect(actions).toEqual([{ type: "apply_preset", presetName: "Monk mode" }]);
  });

  it("drops apply_preset without the dashboard scope or without a name", () => {
    expect(parseActions(block([{ type: "apply_preset", presetName: "Monk mode" }]), ["archive"]).actions).toEqual([]);
    expect(parseActions(block([{ type: "apply_preset", presetName: "" }]), ["dashboard"]).actions).toEqual([]);
    expect(parseActions(block([{ type: "apply_preset" }]), ["dashboard"]).actions).toEqual([]);
  });

  it("caps the preset name and describes the action for the confirm card", () => {
    const { actions } = parseActions(block([{ type: "apply_preset", presetName: "x".repeat(100) }]), ["dashboard"]);
    expect(actions[0].type === "apply_preset" && actions[0].presetName.length).toBe(60);
    expect(describeAction({ type: "apply_preset", presetName: "Lock in" })).toContain('"Lock in"');
    expect(ACTION_SCOPE.apply_preset).toBe("dashboard");
  });

  it("only advertises apply_preset in the dashboard instructions", () => {
    expect(buildActionInstructions(["dashboard"])).toContain("apply_preset");
    expect(buildActionInstructions(["planning"])).not.toContain("apply_preset");
  });
});

describe("assistant navigate and complete_mission actions", () => {
  it("navigate is allowed under any scope and rejects unknown modules", () => {
    expect(parseActions(block([{ type: "navigate", module: "Finance" }]), []).actions).toEqual([{ type: "navigate", module: "finance" }]);
    expect(parseActions(block([{ type: "navigate", module: "mars" }]), ["dashboard"]).actions).toEqual([]);
    expect(ACTION_SCOPE.navigate).toBeNull();
    expect(describeAction({ type: "navigate", module: "tracker" })).toBe("Open Stats");
  });

  it("complete_mission needs the dashboard scope and a title", () => {
    const parsed = parseActions(block([{ type: "complete_mission", title: " 50 pushups ", categoryId: "body" }]), ["dashboard"]);
    expect(parsed.actions).toEqual([{ type: "complete_mission", title: "50 pushups", categoryId: "body" }]);
    expect(parseActions(block([{ type: "complete_mission", title: "x" }]), ["archive"]).actions).toEqual([]);
    expect(parseActions(block([{ type: "complete_mission" }]), ["dashboard"]).actions).toEqual([]);
    expect(describeAction({ type: "complete_mission", title: "Read" })).toContain('"Read"');
  });

  it("always advertises navigate and only advertises complete_mission with the dashboard", () => {
    expect(buildActionInstructions([])).toContain("navigate");
    expect(buildActionInstructions(["archive"])).not.toContain("complete_mission");
    expect(buildActionInstructions(["dashboard"])).toContain("complete_mission");
  });
});

describe("assistant control actions", () => {
  const all = ["dashboard", "tracker", "paths", "planning", "calendar", "finance"] as const;
  const one = (a: unknown) => parseActions(block([a]), [...all]).actions;

  it("parses UI actions under any scope and auto-applies only the harmless ones", async () => {
    const { isAutoApply } = await import("../lib/assistant-actions");
    expect(parseActions(block([{ type: "open_settings", tab: "theme" }]), []).actions).toEqual([{ type: "open_settings", tab: "theme" }]);
    expect(parseActions(block([{ type: "set_theme", theme: "OLED" }]), []).actions).toEqual([{ type: "set_theme", theme: "oled", accent: undefined }]);
    expect(one({ type: "set_theme", theme: "rainbow" })).toEqual([]);
    expect(one({ type: "open_settings", tab: "nope" })).toEqual([]);
    expect(isAutoApply({ type: "set_theme", theme: "oled" })).toBe(true);
    expect(isAutoApply({ type: "toggle_module", module: "finance", enabled: false })).toBe(false);
    expect(one({ type: "toggle_module", module: "dashboard", enabled: false })).toEqual([]);
  });

  it("validates mission edits and needs at least one change", () => {
    expect(one({ type: "edit_mission", title: "Read", xp: "25" })).toEqual([
      { type: "edit_mission", title: "Read", categoryId: undefined, newTitle: undefined, description: undefined, duration: undefined, xp: 25 },
    ]);
    expect(one({ type: "edit_mission", title: "Read" })).toEqual([]);
    expect(one({ type: "uncomplete_mission", title: "Read" })[0]).toMatchObject({ type: "uncomplete_mission", title: "Read" });
    expect(parseActions(block([{ type: "remove_mission", title: "Read" }]), ["archive"]).actions).toEqual([]);
  });

  it("checks numbers, dates and kinds on data entry", () => {
    expect(one({ type: "log_metric", metric: "reading", value: "30" })).toEqual([{ type: "log_metric", metric: "reading", value: 30 }]);
    expect(one({ type: "log_metric", metric: "reading", value: -3 })).toEqual([]);
    expect(one({ type: "add_event", title: "Dentist", date: "2026-10-02", time: "9:30" })[0]).toMatchObject({ date: "2026-10-02", time: "9:30" });
    expect(one({ type: "add_event", title: "Dentist", date: "jutro" })).toEqual([]);
    expect(one({ type: "add_event", title: "Dentist", date: "2026-10-02", tag: " zdrowie " })[0]).toMatchObject({ tag: "zdrowie" });
    expect(one({ type: "add_event", title: "Dentist", date: "2026-10-02", tag: "  " })[0].tag).toBeUndefined();
    expect(one({ type: "add_transaction", kind: "expense", amount: 42.5, title: "Groceries" })[0]).toMatchObject({ kind: "expense", amount: 42.5 });
    expect(one({ type: "add_transaction", kind: "gift", amount: 5, title: "x" })).toEqual([]);
  });

  it("builds a new path with clamped steps and shows them on the confirm card", async () => {
    const { mindmapPreview } = await import("../lib/assistant-actions");
    const [a] = one({ type: "create_path", name: "Run a 10k", diagnosis: "No base", steps: [{ title: "Run 3x a week", days: 12 }, { title: "Race" }, { nope: 1 }] });
    expect(a).toMatchObject({ type: "create_path", name: "Run a 10k", diagnosis: "No base" });
    expect(a.type === "create_path" && a.steps).toEqual([
      { title: "Run 3x a week", stage: null, days: 12, xp: undefined },
      { title: "Race", stage: null, days: 1, xp: undefined },
    ]);
    expect(mindmapPreview(a)).toContain("x12 days");
    expect(describeAction(a)).toContain("2 steps");
  });

  it("keeps an omitted days on revise_path undefined, so a matched step keeps its own", () => {
    const [a] = one({ type: "revise_path", pathName: "Run", reason: "r", steps: [{ title: "Run" }, { title: "Race", days: 1 }, { title: "Base", days: 9 }] });
    expect(a.type === "revise_path" && a.steps.map((s) => s.days)).toEqual([undefined, 1, 9]);
  });

  it("only offers each action with its section", () => {
    expect(buildActionInstructions(["tracker"])).toContain("log_metric");
    expect(buildActionInstructions(["tracker"])).not.toContain("add_transaction");
    expect(buildActionInstructions(["finance"])).toContain("add_transaction");
    expect(buildActionInstructions([])).toContain("open_settings");
    expect(buildActionInstructions(["paths"])).toContain("create_path");
  });
});

describe("action blocks in replies", () => {
  it("hides the action block while streaming, including a half-typed fence", async () => {
    const { visibleReplyText } = await import("../lib/assistant-actions");
    expect(visibleReplyText('Robię to.\n```action\n[{"type":"navigate"')).toBe("Robię to.");
    expect(visibleReplyText("Robię to.\n``")).toBe("Robię to.");
    expect(visibleReplyText("Robię to.\n```act")).toBe("Robię to.");
    expect(visibleReplyText("Zwykła odpowiedź")).toBe("Zwykła odpowiedź");
  });

  it("strips a cut-off block instead of showing JSON and flags it", () => {
    const r = parseActions('Przygotowuję zestaw.\n```action\n[{"type":"remove_mission","title":"Read 20', ["dashboard"]);
    expect(r.text).toBe("Przygotowuję zestaw.");
    expect(r.actions).toEqual([]);
    expect(r.broken).toBe(true);
  });

  it("keeps prose after a closed block", () => {
    const r = parseActions('Jasne.\n```action\n[{"type":"navigate","module":"paths"}]\n```\nGotowe?', []);
    expect(r.text).toBe("Jasne.\n\nGotowe?");
    expect(r.actions).toEqual([{ type: "navigate", module: "paths" }]);
    expect(r.broken).toBeUndefined();
  });

  it("leaves no text at all for a reply that is only an action block", async () => {
    const { visibleReplyText } = await import("../lib/assistant-actions");
    const raw = '```action\n[{"type":"navigate","module":"paths"}]\n```';
    expect(visibleReplyText(raw)).toBe("");
    const r = parseActions(raw, []);
    expect(r.text).toBe("");
    expect(r.actions).toEqual([{ type: "navigate", module: "paths" }]);
  });

  it("strips every action block, accepts ```actions and merges the actions", async () => {
    const { visibleReplyText } = await import("../lib/assistant-actions");
    const raw =
      'Najpierw to.\n```action\n[{"type":"navigate","module":"paths"}]\n```\nPotem to.\n' +
      '```actions\n[{"type":"open_settings","tab":"theme"}]\n```\nKoniec.';
    const r = parseActions(raw, []);
    expect(r.actions).toEqual([{ type: "navigate", module: "paths" }, { type: "open_settings", tab: "theme" }]);
    expect(r.text).toBe("Najpierw to.\n\nPotem to.\n\nKoniec.");
    expect(r.text).not.toContain("[{");
    expect(r.broken).toBeUndefined();
    expect(visibleReplyText(raw)).toBe("Najpierw to.\n\nPotem to.\n\nKoniec.");
    // Still streaming the second block: its start is hidden, the first is gone.
    expect(visibleReplyText(raw.slice(0, raw.indexOf("```actions") + 14))).toBe("Najpierw to.\n\nPotem to.");
  });

  it("flags a broken block but keeps the actions of a good one", () => {
    const r = parseActions('A\n```action\n[{"type":"navigate","module":"paths"}]\n```\nB\n```action\n[{"type":', []);
    expect(r.actions).toEqual([{ type: "navigate", module: "paths" }]);
    expect(r.broken).toBe(true);
    expect(r.text).toBe("A\n\nB");
  });

  it("does not mistake another fenced language for an action block", () => {
    const raw = "Kod:\n```actionscript\ntrace(1)\n```";
    expect(parseActions(raw, []).actions).toEqual([]);
    expect(parseActions(raw, []).text).toBe(raw);
  });

  it("returns actions left out for a section that is not in play", () => {
    const r = parseActions(block([{ type: "add_task", title: "Pitch deck" }, { type: "navigate", module: "planning" }]), ["dashboard"]);
    expect(r.actions).toEqual([{ type: "navigate", module: "planning" }]);
    expect(r.dropped).toEqual([{ type: "add_task", title: "Pitch deck", ask: false }]);
    expect(parseActions(block([{ type: "add_task", title: "x" }]), ["planning"]).dropped).toEqual([]);
    expect(parseActions("no block here", []).dropped).toEqual([]);
  });

  it("parses create_preset, drops unknown categories and previews it per pillar", async () => {
    const { mindmapPreview } = await import("../lib/assistant-actions");
    const [a] = parseActions(block([{
      type: "create_preset",
      name: "Balanced day",
      emoji: "⚖️",
      missions: { mind: [{ title: "Read 20 pages", xp: 15 }], body: [{ title: "Walk", xp: "10", duration: "30 min" }], mars: [{ title: "x" }] },
      apply: true,
    }]), ["dashboard"]).actions;
    expect(a).toMatchObject({ type: "create_preset", name: "Balanced day", apply: true });
    expect(a.type === "create_preset" && Object.keys(a.missions)).toEqual(["mind", "body"]);
    expect(describeAction(a)).toContain("2 missions");
    expect(mindmapPreview(a)).toContain("Read 20 pages (+15)");
    expect(parseActions(block([{ type: "create_preset", name: "Empty", missions: {} }]), ["dashboard"]).actions).toEqual([]);
  });
});

describe("assistant add_book action", () => {
  it("adds books with no scope granted, cleaning each entry", () => {
    const { actions } = parseActions(block([{
      type: "add_book",
      books: [
        { title: " Storyworthy ", author: "Matthew Dicks", status: "reading", totalPages: "304", tags: ["Story", " "] },
        { title: "" },
        { title: "Deep Work", status: "someday" },
      ],
    }]), []);
    expect(actions).toEqual([{
      type: "add_book",
      books: [
        { title: "Storyworthy", author: "Matthew Dicks", status: "reading", totalPages: 304, tags: ["story"], notes: undefined },
        { title: "Deep Work", author: undefined, status: "to-read", totalPages: undefined, tags: undefined, notes: undefined },
      ],
    }]);
  });

  it("accepts a single book at the top level and says what it will add", () => {
    const { actions } = parseActions(block([{ type: "add_book", title: "Traction", author: "Gabriel Weinberg" }]), []);
    expect(describeAction(actions[0])).toBe('Add book "Traction" (Gabriel Weinberg)');
    const many = parseActions(block([{ type: "add_book", books: ["A", "B", "C", "D"].map((title) => ({ title })) }]), []).actions[0];
    expect(describeAction(many)).toBe('Add 4 books: "A", "B", "C" +1 more');
    expect(ACTION_SCOPE.add_book).toBeNull();
    expect(buildActionInstructions([])).toContain("- add_book:");
  });

  it("drops an add_book with no usable title", () => {
    expect(parseActions(block([{ type: "add_book", books: [{ author: "Nobody" }] }]), []).actions).toEqual([]);
  });
});

describe("mindmap node trees", () => {
  const nodesOf = (raw: unknown[]) => {
    const [a] = parseActions(block([{ type: "add_mindmap_nodes", nodes: raw }]), ["planning"]).actions;
    return a?.type === "add_mindmap_nodes" ? a.nodes : [];
  };

  it("only accepts a parent that comes earlier, so there are no self or forward links", () => {
    const nodes = nodesOf([
      { title: "Root", level: "goal", parentIndex: 0 },
      { title: "Child", level: "phase", parentIndex: 2 },
      { title: "Leaf", level: "task", parentIndex: 1 },
    ]);
    expect(nodes.map((n) => n.parentIndex)).toEqual([undefined, undefined, 1]);
  });

  it("remaps parent indices after dropping invalid entries, and orphans children of dropped ones", () => {
    const nodes = nodesOf([
      { title: "Launch", level: "goal" },
      { title: "" },
      "junk",
      { title: "Research", level: "phase", parentIndex: 0 },
      { title: "Interview 5 users", level: "task", parentIndex: 3 },
      { title: "Orphan", level: "task", parentIndex: 1 },
    ]);
    expect(nodes.map((n) => [n.title, n.parentIndex])).toEqual([
      ["Launch", undefined],
      ["Research", 0],
      ["Interview 5 users", 1],
      ["Orphan", undefined],
    ]);
  });

  it("previews the whole tree, not just the roots", async () => {
    const { mindmapPreview } = await import("../lib/assistant-actions");
    const [a] = parseActions(block([{
      type: "add_mindmap_nodes",
      nodes: [
        { title: "Launch", level: "goal" },
        { title: "Research", level: "phase", parentIndex: 0 },
        { title: "Interview users", level: "task", parentIndex: 1 },
        { title: "Build", level: "phase", parentIndex: 0 },
      ],
    }]), ["planning"]).actions;
    const lines = mindmapPreview(a)!.split("\n");
    expect(lines).toEqual(["New tree", "○ Launch", "  ○ Research", "    ○ Interview users", "  ○ Build"]);
  });

  it("does not loop on a cyclic tree restored from an older session", async () => {
    const { mindmapPreview } = await import("../lib/assistant-actions");
    const preview = mindmapPreview({
      type: "extend_mindmap",
      attachTo: "X",
      nodes: [
        { title: "A", ask: false },
        { title: "B", ask: false, parentIndex: 2 },
        { title: "C", ask: false, parentIndex: 1 },
        { title: "D", ask: false, parentIndex: 3 },
      ],
    });
    expect(preview).toBe('+ Under "X"\n○ A');
  });
});

describe("planning: two kinds of open loop", () => {
  it("reads a title with the List's grammar but keeps no guess or answer the model wrote", () => {
    expect(draftLine("Contact 10 creators")).toEqual({ title: "Contact 10 creators", ask: false });
    expect(draftLine("Which channel do we push next?")).toEqual({ title: "Which channel do we push next?", ask: true });
    // The user writes his own priors and answers: both come back as the bare question.
    expect(draftLine("Will creators accept CPA? ~ yes if payout > X")).toEqual({ title: "Will creators accept CPA?", ask: true });
    expect(draftLine("Kto wysyła nagrody? = sponsor")).toEqual({ title: "Kto wysyła nagrody?", ask: true });
    // A decision with no question is not the model's to settle: a plain step.
    expect(draftLine("= ZAKAZ LOSOWANIA")).toEqual({ title: "ZAKAZ LOSOWANIA", ask: false });
    // Markers count only after the LAST '?', so maths inside a question stays text.
    expect(draftLine("Czy X ~ N(0,1)?")).toEqual({ title: "Czy X ~ N(0,1)?", ask: true });
    expect(draftLine("Why? Because it is cheaper.")).toEqual({ title: "Why? Because it is cheaper.", ask: false });
    expect(draftLine("> a note")).toEqual({ title: "a note", ask: false });
    expect(draftLine("   ")).toBeNull();
    expect(draftLine("Q? ~")).toEqual({ title: "Q?", ask: true });
  });

  it("cuts at the first '?' before a marker, so a hedged guess or answer never stays in the title", () => {
    expect(draftLine("Which channel? ~ creators?")).toEqual({ title: "Which channel?", ask: true });
    expect(draftLine("Czy działa? = tak, ale czy stabilnie?")).toEqual({ title: "Czy działa?", ask: true });
    expect(draftLine("Kto płaci? = sponsor (może?)")).toEqual({ title: "Kto płaci?", ask: true });
    expect(draftLine("Kto płaci?=sponsor")).toEqual({ title: "Kto płaci?", ask: true });
    // No '?' before the '~': maths inside the question is still text.
    expect(draftLine("Czy X ~ N(0,1)?")).toEqual({ title: "Czy X ~ N(0,1)?", ask: true });
  });

  it("parses a long title before cutting it, so the cut never turns a question into a step", () => {
    const long = `${"Czy ".repeat(150)}to ma sens?`;
    const [a] = parseActions(block([{ type: "add_mindmap_nodes", nodes: [{ title: long }] }]), ["planning"]).actions;
    expect(a).toMatchObject({ type: "add_mindmap_nodes", nodes: [{ ask: true }] });
    expect((a as { nodes: { title: string }[] }).nodes[0].title.length).toBeLessThanOrEqual(200);
  });

  it("add_task: a '?' makes a question, a legacy level or deadline is ignored", () => {
    const { actions } = parseActions(block([
      { type: "add_task", title: "Draft the pitch deck", level: "goal", deadline: "2026-11-01", notes: " why " },
      { type: "add_task", title: "Which creator size converts best? ~ micro" },
      { type: "add_task", title: "   " },
    ]), ["planning"]);
    expect(actions).toEqual([
      { type: "add_task", title: "Draft the pitch deck", ask: false, notes: "why" },
      { type: "add_task", title: "Which creator size converts best?", ask: true },
    ]);
    expect(describeAction(actions[0])).toBe('Add step to Planning: "Draft the pitch deck" (with a note)');
    expect(describeAction(actions[1])).toBe('Add question to Planning: "Which creator size converts best?"');
  });

  it("mindmap actions carry steps and questions, never a level, guess or answer", async () => {
    const { mindmapPreview } = await import("../lib/assistant-actions");
    const [a, b] = parseActions(block([
      {
        type: "add_mindmap_nodes",
        nodes: [
          { title: "Reach 1,000 active users", level: "goal" },
          { title: "Which channel do we push next month? ~ creators", level: "phase", parentIndex: 0 },
          { title: "Creator partnerships", parentIndex: 1 },
          { title: "Referral system = chosen", parentIndex: 1 },
        ],
      },
      { type: "extend_mindmap", attachTo: "Creator partnerships", nodes: [{ title: "Will creators accept CPA? = yes" }, { title: "Contact 10 creators", parentIndex: 0 }] },
    ]), ["planning"]).actions;
    expect(a).toEqual({
      type: "add_mindmap_nodes",
      nodes: [
        { title: "Reach 1,000 active users", ask: false, parentIndex: undefined },
        { title: "Which channel do we push next month?", ask: true, parentIndex: 0 },
        { title: "Creator partnerships", ask: false, parentIndex: 1 },
        { title: "Referral system = chosen", ask: false, parentIndex: 1 },
      ],
    });
    expect(JSON.stringify(a)).not.toContain("level");
    expect(describeAction(a)).toBe('New tree in Planning "Reach 1,000 active users" (3 steps, 1 question)');
    expect(mindmapPreview(a)!.split("\n")).toEqual([
      "New tree",
      "○ Reach 1,000 active users",
      "  ? Which channel do we push next month?",
      "    ○ Creator partnerships",
      "    ○ Referral system = chosen",
    ]);
    expect(b).toEqual({
      type: "extend_mindmap",
      attachTo: "Creator partnerships",
      nodes: [{ title: "Will creators accept CPA?", ask: true, parentIndex: undefined }, { title: "Contact 10 creators", ask: false, parentIndex: 0 }],
    });
    expect(describeAction(b)).toBe('Add under "Creator partnerships" in Planning: 1 step, 1 question');
    expect(mindmapPreview(b)).toBe('+ Under "Creator partnerships"\n? Will creators accept CPA?\n  ○ Contact 10 creators');
  });

  it("complete_task takes the answer for a question but never a node id or a kind from the model", () => {
    const [a] = parseActions(block([
      { type: "complete_task", title: " Which channel? ", outcome: " Creator partnerships ", nodeId: "x", ask: true, verdict: "right" },
    ]), ["planning"]).actions;
    expect(a).toEqual({ type: "complete_task", title: "Which channel?", outcome: "Creator partnerships" });
    expect(parseActions(block([{ type: "complete_task", title: "Ship it", outcome: "  " }]), ["planning"]).actions)
      .toEqual([{ type: "complete_task", title: "Ship it" }]);
    // Before the match the card says what was asked; after it, the exact node and the answer.
    expect(describeAction(a)).toBe('Settle "Which channel?" = "Creator partnerships"');
    expect(describeAction({ type: "complete_task", title: "ship" })).toBe('Mark done in Planning: "ship"');
    expect(describeAction({ type: "complete_task", title: "Which channel do we push next month?", outcome: "Creator partnerships", nodeId: "n1", ask: true }))
      .toBe('Settle question "Which channel do we push next month?" = "Creator partnerships"');
    expect(describeAction({ type: "complete_task", title: "Contact 10 creators", nodeId: "n2", ask: false })).toBe('Tick step "Contact 10 creators"');
    // Two same-titled nodes are told apart by their parent; an answer naming an option says what it drops.
    expect(describeAction({ type: "complete_task", title: "Ile to kosztuje?", outcome: "500 zł", nodeId: "n3", ask: true, parentTitle: "Referral" }))
      .toBe('Settle question "Ile to kosztuje?" (under "Referral") = "500 zł"');
    expect(describeAction({ type: "complete_task", title: "Which channel?", outcome: "Creators", nodeId: "n4", ask: true, parentTitle: null, drops: 1 }))
      .toBe('Settle question "Which channel?" = "Creators"; drops the other open option');
  });

  it("extend_mindmap's card names the node it resolved to, or says they become new roots", async () => {
    const { mindmapPreview } = await import("../lib/assistant-actions");
    const nodes = [{ title: "Will creators accept CPA?", ask: true }];
    const resolved = { type: "extend_mindmap" as const, attachTo: "Domain", nodes, target: { id: "x", title: "Domain setup" } };
    expect(describeAction(resolved)).toBe('Add under "Domain setup" in Planning: 1 question');
    expect(mindmapPreview(resolved)!.split("\n")[0]).toBe('+ Under "Domain setup"');
    const none = { type: "extend_mindmap" as const, attachTo: "Domain", nodes, target: null };
    expect(describeAction(none)).toBe('Add as new roots in Planning (nothing matches "Domain"): 1 question');
    expect(mindmapPreview(none)!.split("\n")[0]).toBe("+ As new roots");
  });

  it("reads a planning close back in voice mode, where no card is shown", () => {
    const settle = { type: "complete_task" as const, title: "Which channel?", outcome: "Creators", nodeId: "q", ask: true };
    expect(spokenReadBack([settle], "pl-PL")).toBe("Zamknę pytanie „Which channel?” odpowiedzią „Creators”.");
    expect(spokenReadBack([settle], "en-US")).toBe('I will settle "Which channel?" with the answer "Creators".');
    expect(spokenReadBack([{ type: "complete_task", title: "Contact 10 creators", nodeId: "s", ask: false }], "pl-PL"))
      .toBe("Odhaczę krok „Contact 10 creators”.");
    expect(spokenReadBack([{ type: "navigate", module: "tracker" }], "pl-PL")).toBe("");
  });

  it("tells the model about questions and forbids writing the user's guesses and answers", () => {
    const text = buildActionInstructions(["planning"]);
    expect(text).not.toMatch(/"level"|"goal","phase"|level \(/);
    expect(text).toContain('[{"type":"add_task","title":"Draft the pitch deck"}]');
    expect(text).toContain('a question when it ends with "?"');
    expect(text).toMatch(/never answer an open \[\?\] question/);
    expect(text).toMatch(/outcome \(string: REQUIRED for an open question/);
    expect(text).toMatch(/never yours/);
    expect(text).toMatch(/board open in Planning is searched first/);
    expect(text).toContain('"Parent > Title"');
    // Without the planning section none of it is offered.
    expect(buildActionInstructions(["dashboard"])).not.toContain("complete_task");
  });
});

describe("assistant reset_day action", () => {
  it("parses only with the dashboard scope and always asks to confirm", async () => {
    const { isAutoApply } = await import("../lib/assistant-actions");
    expect(parseActions(block([{ type: "reset_day" }]), ["dashboard"]).actions).toEqual([{ type: "reset_day" }]);
    expect(parseActions(block([{ type: "reset_day" }]), ["archive"]).actions).toEqual([]);
    expect(isAutoApply({ type: "reset_day" })).toBe(false);
    expect(describeAction({ type: "reset_day" })).toMatch(/Reset today/);
    expect(buildActionInstructions(["dashboard"])).toContain("reset_day");
  });
});

describe("assistant add_reminder action", () => {
  it("takes a message and a local date-time, any distance ahead, in any section", () => {
    const { actions } = parseActions(block([{ type: "add_reminder", message: " Did you ship it? ", at: "2031-10-02T09:00" }]), ["archive"]);
    expect(actions).toEqual([{ type: "add_reminder", message: "Did you ship it?", at: "2031-10-02T09:00" }]);
    expect(describeAction(actions[0])).toMatch(/^Reminder for 2 Oct 2031/);
    expect(ACTION_SCOPE.add_reminder).toBeNull();
    expect(buildActionInstructions([])).toContain("add_reminder");
  });

  it("drops a reminder without a message or with a date it cannot read", () => {
    expect(parseActions(block([{ type: "add_reminder", message: "", at: "2031-10-02T09:00" }]), []).actions).toEqual([]);
    expect(parseActions(block([{ type: "add_reminder", message: "x", at: "in 5 years" }]), []).actions).toEqual([]);
    expect(parseActions(block([{ type: "add_reminder", message: "x", at: "2031-13-45T99:99" }]), []).actions).toEqual([]);
  });
});

describe("assistant log_reading action", () => {
  it("parses pages for a book with the library scope", () => {
    const { actions } = parseActions(block([{ type: "log_reading", bookTitle: "Influence", fromPage: 77, toPage: 100 }]), ["library"]);
    expect(actions).toEqual([{ type: "log_reading", bookTitle: "Influence", fromPage: 77, toPage: 100 }]);
    expect(describeAction(actions[0])).toBe('Reading: "Influence" pages 77-100');
    expect(parseActions(block([{ type: "log_reading", bookTitle: "Influence", toPage: 100 }]), ["archive"]).actions).toEqual([]);
    expect(parseActions(block([{ type: "log_reading", bookTitle: "", toPage: 100 }]), ["library"]).actions).toEqual([]);
  });

  it("keeps the day it was read, and drops a malformed day or first page", () => {
    const [a] = parseActions(block([{ type: "log_reading", bookTitle: "Influence", fromPage: 100, toPage: 123, date: "2026-10-04" }]), ["library"]).actions;
    expect(a).toEqual({ type: "log_reading", bookTitle: "Influence", fromPage: 100, toPage: 123, date: "2026-10-04" });
    expect(describeAction(a)).toBe('Reading: "Influence" pages 100-123 on 2026-10-04');
    const [b] = parseActions(block([{ type: "log_reading", bookTitle: "Influence", fromPage: 0, toPage: 50, date: "yesterday" }]), ["library"]).actions;
    expect(b).toEqual({ type: "log_reading", bookTitle: "Influence", toPage: 50 });
  });
});

describe("Stats from any section", () => {
  it("log_metric is offered and accepted without the Stats section", () => {
    expect(buildActionInstructions(["dashboard"])).toContain("- log_metric:");
    expect(parseActions(block([{ type: "log_metric", metric: "Pages Read", value: 30 }]), ["dashboard"]).actions).toEqual([
      { type: "log_metric", metric: "Pages Read", value: 30 },
    ]);
  });
});
