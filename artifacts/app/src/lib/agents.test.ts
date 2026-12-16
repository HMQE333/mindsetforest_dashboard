import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AGENT_SCOPES, SCOPE_PRESETS, UNDOABLE, UNDO_CREATE_ONLY, canUndo, omitSmart } from "./agents";

const repo = (p: string) => fileURLToPath(new URL(`../../../../${p}`, import.meta.url));
const server = readFileSync(repo("supabase/functions/mcp/index.ts"), "utf8");
// The newest create_agent_key (it adds the widgets scope).
const migration = readFileSync(repo("supabase/migrations/20261217120000_workspace_widgets.sql"), "utf8");

const act = (over: Partial<Parameters<typeof canUndo>[0]>) => ({ status: "done", target_table: "reminders", target_id: "x", before: null, ...over });

describe("canUndo", () => {
  it("allows any done change on the stage-1 tables", () => {
    expect(canUndo(act({}))).toBe(true);
    expect(canUndo(act({ target_table: "archive_blocks", before: { id: "x" } }))).toBe(true);
  });
  it("allows only creations on the create-only tables", () => {
    for (const t of ["agent_tasks", "feed_items", "next_actions"]) {
      expect(canUndo(act({ target_table: t }))).toBe(true);
      expect(canUndo(act({ target_table: t, before: { id: "x", status: "queued" } }))).toBe(false);
    }
  });
  it("refuses undone, untargeted and unknown entries", () => {
    expect(canUndo(act({ status: "undone" }))).toBe(false);
    expect(canUndo(act({ target_table: null }))).toBe(false);
    expect(canUndo(act({ target_id: null }))).toBe(false);
    expect(canUndo(act({ target_table: "agent_questions" }))).toBe(false);
    expect(canUndo(act({ target_table: "agent_sessions" }))).toBe(false);
  });
});

describe("scopes", () => {
  it("match the scopes create_agent_key accepts", () => {
    const allowed = migration.match(/v_allowed text\[\] := ARRAY\[([^\]]+)\]/)![1].match(/'([a-z]+)'/g)!.map((s) => s.slice(1, -1));
    expect(AGENT_SCOPES.map((s) => s.id).sort()).toEqual([...allowed].sort());
  });
  it("presets only use known scopes and always include read", () => {
    const ids = new Set(AGENT_SCOPES.map((s) => s.id));
    for (const preset of Object.values(SCOPE_PRESETS)) {
      expect(preset).toContain("read");
      for (const s of preset) expect(ids.has(s)).toBe(true);
    }
    expect([...SCOPE_PRESETS.device].sort()).toEqual(["questions", "read", "tasks"]);
  });
  it("marks a scope live exactly when the server has a tool for it", () => {
    const serverScopes = new Set([...server.matchAll(/scope: "([a-z]+)"/g)].map((m) => m[1]));
    for (const s of AGENT_SCOPES) expect(s.live).toBe(serverScopes.has(s.id));
  });
});

describe("undo rules stay in step with the MCP server", () => {
  it("has the same undoable tables", () => {
    const set = server.match(/const UNDOABLE = new Set\(\[([^\]]+)\]\)/)![1].match(/"([a-z_]+)"/g)!.map((s) => s.slice(1, -1));
    expect([...UNDOABLE].sort()).toEqual(set.sort());
  });
  it("has the same create-only guards", () => {
    const block = server.match(/const UNDO_CREATE_ONLY[^{]*\{([^}]+)\}/)![1];
    const guards = Object.fromEntries([...block.matchAll(/([a-z_]+): \["([a-z_]+)", "([a-z_]+)"\]/g)].map((m) => [m[1], [m[2], m[3]]]));
    expect(guards).toEqual(UNDO_CREATE_ONLY);
  });
});

describe("smart notes stay the user's", () => {
  it("omitSmart drops only the smart setup", () => {
    expect(omitSmart({ id: "n", title: "t", smart: { purpose: "p" } })).toEqual({ id: "n", title: "t" });
  });
  it("the server never deletes a smart note on undo and never writes created_by as the user", () => {
    expect(server).toMatch(/del = del\.is\("smart", null\)/);
    expect(server).toContain("created_by: `agent:${ctx.agent.name}`");
  });
});

describe("widget undo", () => {
  it("runs through the owner-checked RPC that the migration defines and grants", () => {
    const app = readFileSync(repo("artifacts/app/src/lib/agents.ts"), "utf8");
    expect(app).toContain('rpc("undo_widget_action"');
    expect(migration).toMatch(/CREATE OR REPLACE FUNCTION public\.undo_widget_action\(p_action_id uuid\)/);
    expect(migration).toMatch(/GRANT EXECUTE ON FUNCTION public\.undo_widget_action\(uuid\) TO authenticated/);
  });
  it("keeps app-made widget writes away from agent-made rows", () => {
    expect(migration).toMatch(/created_by = 'user' AND created_by_key IS NULL/);
  });
});
