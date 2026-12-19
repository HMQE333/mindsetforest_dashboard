import { describe, expect, it } from "vitest";
import {
  ALREADY_HAVE_MIN,
  RELATED_MIN,
  alreadyHave,
  cleanRows,
  isMissingRpc,
  percent,
  relatedNotes,
  withRelatedLink,
} from "@/lib/related-notes";

const byId = new Map(["a", "b", "c", "d", "e", "f", "g"].map((id) => [id, { id }]));

describe("isMissingRpc", () => {
  it("reads PostgREST's missing-function answers", () => {
    expect(isMissingRpc({ code: "PGRST202", message: "Could not find the function public.related_archive_blocks" })).toBe(true);
    expect(isMissingRpc({ status: 404 })).toBe(true);
    expect(isMissingRpc({ message: "Could not find the function x in the schema cache" })).toBe(true);
    expect(isMissingRpc({ code: "42883" })).toBe(true);
  });

  it("does not take other errors for a missing function", () => {
    expect(isMissingRpc(null)).toBe(false);
    expect(isMissingRpc({ code: "42501", message: "permission denied" })).toBe(false);
    expect(isMissingRpc("boom")).toBe(false);
  });
});

describe("cleanRows", () => {
  it("keeps rows with an id and a finite similarity, nearest first", () => {
    expect(cleanRows([{ id: "a", similarity: 0.4 }, { id: "b", similarity: "0.9" }, { id: 3, similarity: 1 }, { id: "c", similarity: null }, { id: "d" }])).toEqual([
      { id: "b", similarity: 0.9 },
      { id: "a", similarity: 0.4 },
    ]);
  });

  it("gives nothing for no data", () => {
    expect(cleanRows(null)).toEqual([]);
    expect(cleanRows({})).toEqual([]);
  });
});

describe("relatedNotes", () => {
  const rows = [
    { id: "a", similarity: 0.5 },
    { id: "b", similarity: 0.9 },
    { id: "zz", similarity: 0.95 }, // not in the cache (deleted meanwhile)
    { id: "c", similarity: RELATED_MIN - 0.01 },
    { id: "d", similarity: 0.6 },
    { id: "self", similarity: 1 },
  ];

  it("lists cached notes above the floor, nearest first, without the note itself", () => {
    expect(relatedNotes(rows, byId, { self: "self" }).map((r) => r.block.id)).toEqual(["b", "d", "a"]);
  });

  it("leaves out notes already linked, and stops at the limit", () => {
    expect(relatedNotes(rows, byId, { exclude: ["b"] }).map((r) => r.block.id)).toEqual(["d", "a"]);
    expect(relatedNotes(rows, byId, { limit: 1 }).map((r) => r.block.id)).toEqual(["b"]);
  });

  it("lists each note once", () => {
    expect(relatedNotes([{ id: "a", similarity: 0.7 }, { id: "a", similarity: 0.6 }], byId).length).toBe(1);
  });
});

describe("alreadyHave", () => {
  it("shows nothing unless the nearest is close enough", () => {
    expect(alreadyHave([{ id: "a", similarity: ALREADY_HAVE_MIN - 0.01 }, { id: "b", similarity: 0.4 }], byId)).toEqual([]);
  });

  it("then names up to three that pass the ordinary floor", () => {
    const rows = ["a", "b", "c", "d", "e"].map((id, i) => ({ id, similarity: 0.8 - i * 0.05 }));
    expect(alreadyHave(rows, byId).map((r) => r.block.id)).toEqual(["a", "b", "c"]);
  });

  it("judges the nearest among notes still held, not one deleted", () => {
    expect(alreadyHave([{ id: "gone", similarity: 0.9 }, { id: "a", similarity: 0.4 }], byId)).toEqual([]);
  });
});

describe("withRelatedLink", () => {
  it("adds a Powiązane line under the text", () => {
    expect(withRelatedLink("Myśl o czymś\n", "[[Inna]]")).toBe("Myśl o czymś\n\nPowiązane: [[Inna]]");
    expect(withRelatedLink("", "[[Inna]]")).toBe("Powiązane: [[Inna]]");
  });

  it("extends a Powiązane line already at the end", () => {
    expect(withRelatedLink("Tekst\n\nPowiązane: [[A]]", "[[#ab12cd34|B]]")).toBe("Tekst\n\nPowiązane: [[A]], [[#ab12cd34|B]]");
  });

  it("leaves a text that has the link already", () => {
    expect(withRelatedLink("Zobacz [[A]] tutaj", "[[A]]")).toBe("Zobacz [[A]] tutaj");
  });
});

describe("percent", () => {
  it("rounds and clamps", () => {
    expect(percent(0.456)).toBe(46);
    expect(percent(1.2)).toBe(100);
    expect(percent(-0.1)).toBe(0);
  });
});
