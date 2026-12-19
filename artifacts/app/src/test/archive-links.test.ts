import { describe, expect, it } from "vitest";
import {
  applyLinkCompletion,
  idWikiLink,
  indexArchive,
  linkCandidates,
  linkFor,
  linkRefs,
  plainLinks,
  normTitle,
  resolveWikiLink,
  splitReplies,
  wikiQueryAt,
  withReplies,
} from "@/lib/archive-links";
import { wikiLinks } from "@/lib/kos-vault";
import { parseInline } from "@/components/archive/lectures/markdown";

const note = (id: string, title: string, content = "", created_at = "2026-12-01T10:00:00Z") => ({ id, title, content, created_at });

// Newest first, as the cache holds them.
const A = note("aaaaaaaa-0000-0000-0000-000000000001", "Pierwsza myśl", "o czymś", "2026-12-10T10:00:00Z");
const B = note("bbbbbbbb-0000-0000-0000-000000000002", "Odpowiedź", "↪ [[Pierwsza myśl]]\nzgadzam się", "2026-12-11T10:00:00Z");
const D1 = note("dddddddd-0000-0000-0000-000000000003", "Lista", "nowsza lista", "2026-12-09T10:00:00Z");
const D2 = note("eeeeeeee-0000-0000-0000-000000000004", "lista ", "starsza lista", "2026-12-01T10:00:00Z");
const C = note("cccccccc-0000-0000-0000-000000000005", "Zbiór", "Zobacz [[#eeeeeeee|starą listę]], [[Brak takiej]] i [[Pierwsza myśl]] znowu [[pierwsza  MYŚL]]", "2026-12-12T10:00:00Z");
const blocks = [C, B, A, D1, D2];

describe("indexArchive", () => {
  const index = indexArchive(blocks);

  it("keeps the oldest note for a title and counts the title's notes", () => {
    expect(index.byTitle.get("lista")).toBe(D2.id);
    expect(index.titleCount.get("lista")).toBe(2);
    expect(index.byIdPrefix.get("eeeeeeee")).toBe(D2.id);
  });

  it("finds outgoing links and backlinks, each once, by title and by id", () => {
    expect(index.outgoing.get(C.id)).toEqual([D2.id, A.id]);
    expect(index.outgoing.get(B.id)).toEqual([A.id]);
    expect(index.backlinks.get(A.id)).toEqual([C.id, B.id]);
    expect(index.backlinks.get(D2.id)).toEqual([C.id]);
    expect(index.outgoing.has(A.id)).toBe(false);
  });

  it("keeps a [[Tytuł]] on its note when a newer note takes the same title", () => {
    const first = note("11111111-0000", "Dzień dobry", "", "2026-12-01T10:00:00Z");
    const reply = note("22222222-0000", "Odp", "↪ [[Dzień dobry]]\nhej", "2026-12-02T10:00:00Z");
    const later = note("33333333-0000", "Dzień dobry", "", "2026-12-03T10:00:00Z");
    // In any order: the time decides.
    for (const list of [[later, reply, first], [first, reply, later]]) {
      const idx = indexArchive(list);
      expect(idx.outgoing.get(reply.id)).toEqual([first.id]);
      expect(idx.backlinks.has(later.id)).toBe(false);
    }
  });

  it("does not count a note's link to itself", () => {
    const self = note("ffffffff-0000-0000-0000-000000000006", "Ja", "[[Ja]]");
    expect(indexArchive([self]).outgoing.size).toBe(0);
  });
});

describe("resolving a [[link]]", () => {
  const index = indexArchive(blocks);
  it("resolves a title (any case and spacing), an id, and a folder path's name", () => {
    expect(resolveWikiLink(index, wikiLinks("[[PIERWSZA   myśl]]")[0])).toBe(A.id);
    expect(resolveWikiLink(index, idWikiLink("[[#bbbbbbbb|cokolwiek]]")!)).toBe(B.id);
    expect(resolveWikiLink(index, wikiLinks("[[Import/Pierwsza myśl]]")[0])).toBe(A.id);
  });
  it("leaves an unknown title or id unresolved", () => {
    expect(resolveWikiLink(index, wikiLinks("[[Nie ma]]")[0])).toBeNull();
    expect(resolveWikiLink(index, idWikiLink("[[#12345678]]")!)).toBeNull();
  });
  it("reads the id form only as an id link", () => {
    expect(idWikiLink("[[#ab12cd34|Tytuł]]")).toEqual({ target: "", name: "", anchor: "ab12cd34", alias: "Tytuł" });
    expect(idWikiLink("[[#Nagłówek]]")).toBeNull();
    expect(idWikiLink("[[Nazwa#ab12cd34]]")).toBeNull();
  });
  it("lists the refs in a text", () => {
    expect(linkRefs("x [[A]] [[#ab12cd34|b]] [[C#^t0750|c]]")).toEqual([{ title: "A" }, { id8: "ab12cd34" }, { title: "C" }]);
    expect(linkRefs("bez linków")).toEqual([]);
  });
});

describe("the markdown renderer reads the id form", () => {
  it("parses [[#id8|Tytuł]] as a wiki link and leaves the vault's links as they were", () => {
    const [x] = parseInline("[[#ab12cd34|Tytuł]]");
    expect(x).toMatchObject({ t: "wiki", link: { target: "", anchor: "ab12cd34", alias: "Tytuł" } });
    const [y] = parseInline("[[Wykład#^t0750|12:30]]");
    expect(y).toMatchObject({ t: "wiki", link: { target: "Wykład", anchor: "^t0750", alias: "12:30" } });
    // A heading link without a name still is not a link.
    expect(parseInline("[[#Nagłówek]]")[0]).toMatchObject({ t: "text" });
  });
});

describe("linkFor", () => {
  const index = indexArchive(blocks);
  it("writes a unique title as [[Tytuł]]", () => {
    expect(linkFor(index, A)).toBe("[[Pierwsza myśl]]");
  });
  it("writes a shared title with the id", () => {
    expect(linkFor(index, D2)).toBe("[[#eeeeeeee|lista]]");
  });
  it("writes a title read as a path or a file name with the id", () => {
    const ab = note("45678901-0000", "A/B test");
    const md = note("56789012-0000", "notatki.md");
    const idx = indexArchive([ab, md]);
    expect(linkFor(idx, ab)).toBe("[[#45678901|A/B test]]");
    expect(linkFor(idx, md)).toBe("[[#56789012|notatki.md]]");
  });
  it("writes an empty, picture or bracketed title with the id", () => {
    const pic = note("12345678-0000", "Obraz · 14 gru 21:03");
    const empty = note("23456789-0000", "  ");
    const odd = note("34567890-0000", "a [b] | c #d");
    const idx = indexArchive([pic, empty, odd]);
    expect(linkFor(idx, pic)).toBe("[[#12345678|Obraz · 14 gru 21:03]]");
    expect(linkFor(idx, empty)).toBe("[[#23456789|Bez tytułu]]");
    expect(linkFor(idx, odd)).toBe("[[#34567890|a b c #d]]");
    // Each one resolves back to its note.
    for (const b of [pic, empty, odd]) {
      const raw = linkFor(idx, b);
      expect(resolveWikiLink(idx, wikiLinks(raw)[0] ?? idWikiLink(raw)!)).toBe(b.id);
    }
  });
});

describe("replies", () => {
  it("puts one ↪ line per note in front and reads them back", () => {
    const c = withReplies("moja odpowiedź\nz drugą linią", ["[[A]]", "[[#ab12cd34|B]]"]);
    expect(c).toBe("↪ [[A]]\n↪ [[#ab12cd34|B]]\nmoja odpowiedź\nz drugą linią");
    expect(splitReplies(c)).toEqual({ replies: ["[[A]]", "[[#ab12cd34|B]]"], body: "moja odpowiedź\nz drugą linią" });
  });
  it("leaves a note without reply lines as it is", () => {
    expect(withReplies("tekst", [])).toBe("tekst");
    expect(splitReplies("↪ nie link\n[[A]]")).toEqual({ replies: [], body: "↪ nie link\n[[A]]" });
  });
});

describe("[[ autocomplete", () => {
  it("finds an open [[ before the caret on the same line", () => {
    expect(wikiQueryAt("abc [[Pier", 10)).toEqual({ start: 4, query: "Pier" });
    expect(wikiQueryAt("[[", 2)).toEqual({ start: 0, query: "" });
    expect(wikiQueryAt("[[A]] dalej", 11)).toBeNull();
    expect(wikiQueryAt("[[A\nb", 5)).toBeNull();
    expect(wikiQueryAt("[", 1)).toBeNull();
  });
  it("replaces [[query (and a closing ]] after the caret) with the link", () => {
    expect(applyLinkCompletion("x [[Pi y", 2, 6, "[[Pierwsza myśl]]")).toEqual({ text: "x [[Pierwsza myśl]] y", caret: 19 });
    expect(applyLinkCompletion("[[Pi]]", 0, 4, "[[Pierwsza]]")).toEqual({ text: "[[Pierwsza]]", caret: 12 });
  });
  it("offers titles holding the query, newest first, without the excluded note", () => {
    const index = indexArchive(blocks);
    expect(linkCandidates(index, "lista").map((b) => b.id)).toEqual([D1.id, D2.id]);
    expect(linkCandidates(index, "", 2).map((b) => b.id)).toEqual([C.id, B.id]);
    expect(linkCandidates(index, "", 2, C.id).map((b) => b.id)).toEqual([B.id, A.id]);
  });
  it("compares titles without case or extra spaces", () => {
    expect(normTitle("  Ala   MA\tkota ")).toBe("ala ma kota");
  });
});

describe("plainLinks", () => {
  it("shows each link as its alias, else its title", () => {
    expect(plainLinks("a [[X]] b [[#ab12cd34|Y]] c [[Z#^t1|zz]] [[#ab12cd34]]")).toBe("a X b Y c zz #ab12cd34");
    expect(plainLinks("bez")).toBe("bez");
  });
});
