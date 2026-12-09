import { describe, it, expect } from "vitest";
import { undoPatch } from "@/lib/agents";

describe("undoPatch", () => {
  const before = { id: "n1", title: "T", content: "old", tags: ["a"], smart: { purpose: "p" }, embedding: "[1,2]", updated_at: "2026-01-01" };
  const after = { ...before, content: "old\n\nnew", updated_at: "2026-01-02" };

  it("restores only the fields the action changed", () => {
    expect(undoPatch(before, after)).toEqual({ content: "old" });
  });

  it("never carries smart, embedding or updated_at when the action did not change them", () => {
    const p = undoPatch(before, after);
    expect(p).not.toHaveProperty("smart");
    expect(p).not.toHaveProperty("embedding");
    expect(p).not.toHaveProperty("updated_at");
  });

  it("compares structured values by content", () => {
    expect(undoPatch({ tags: ["a", "b"] }, { tags: ["a", "b"] })).toEqual({});
    expect(undoPatch({ tags: ["a"] }, { tags: ["a", "b"] })).toEqual({ tags: ["a"] });
  });

  it("ignores keys the after snapshot lacks", () => {
    expect(undoPatch({ content: "x", extra: 1 }, { content: "y" })).toEqual({ content: "x" });
  });
});
