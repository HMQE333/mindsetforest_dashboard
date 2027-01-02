import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ReportBoard from "../components/workspace/ReportBoard";
import type { ReportRow } from "../hooks/useWorkspaceData";

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const row = (id: string, title: string, position: number): ReportRow => ({
  id, title, position, agent_name: "Grokbot", created_at: "2026-12-01", updated_at: "2026-12-20",
  geometry: null,
  summary: JSON.stringify({ template: "courses", text: "Keep going.", items: [{ label: "Lesson", progress: 40 }] }),
});

describe("ReportBoard edit mode", () => {
  const rows = [row("a", "Coursera", 0), row("b", "Udemy", 1)];

  it("shows reorder controls only while Workspace is in Edit", () => {
    const view = renderToStaticMarkup(<ReportBoard rows={rows} loading={false} />);
    expect(view).not.toContain("Move Coursera earlier");
    expect(view).not.toContain("Drag a report card to reorder");

    const edit = renderToStaticMarkup(<ReportBoard rows={rows} loading={false} editing />);
    expect(edit).toContain("Drag a report card to reorder");
    expect(edit).toContain("Move Coursera earlier");
    expect(edit).toContain("Move Udemy later");
    expect(edit).toContain('draggable="true"');
  });
});
