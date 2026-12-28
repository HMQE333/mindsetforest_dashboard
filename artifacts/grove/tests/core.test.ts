import { describe, expect, it } from "vitest";
import { plainLink } from "../src/extension/links";
import { captionOf, cardOf, picturesOf } from "../src/core/card";
import { buildIndex, findWords, mergeMeaning, NO_FILTERS, readQuery, spacesOf, type Filters } from "../src/core/find";
import { arrange, byColour, byGroup } from "../src/core/layout";
import { justSaved, rowFor, sniffPicture } from "../src/core/save";
import { joinBody, splitBody, withBody } from "../src/web/body";
import { noteText, parseVideo, readAnswer } from "../../../supabase/functions/video-read/note.ts";
import { readablePreview } from "../src/core/card";
import type { Note, PictureMeta, TagSource } from "../src/core/types";

let k = 0;
const note = (content: string, more: Partial<Note> = {}): Note => ({ id: `n${++k}`, title: content.slice(0, 60), content, tags: [], pillars: [], source_url: null, is_pinned: false, is_starred: false, created_at: new Date(2026, 5, 30 - k).toISOString(), updated_at: "x", ...more });
const seen = (block_id: string, url: string, more: Partial<PictureMeta> = {}): PictureMeta => ({ block_id, url, kind: "photo", description: "A leather armchair", text_in_image: null, objects: ["armchair"], tags: ["mid century"], colors: [], hues: ["brown"], ...more });
const find = (notes: Note[], raw: string, f: Partial<Filters> = {}, pics: PictureMeta[] = [], src: TagSource[] = []) => { const q = readQuery(raw, { ...NO_FILTERS, ...f }); return findWords(notes, q.words, q.filters, buildIndex(notes, pics, src)).map((n) => n.id); };

describe("what a note is on the board", () => {
  it.each([
    ["#A4D5DA", "colour"], ["#fbcda0, #f8a #FF0022", "palette"], ["[image] https://x.com/a", "picture"], ["https://x.com/a.png?v=1", "picture"],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "video"], ["https://nytimes.com/a", "link"], ["📎 plan.pdf\nhttps://x.com/f/plan.pdf", "file"],
    ["[private-screenshot] shot-1766900000000-ab12cd34.webp\n\nSource: https://a.b", "picture"], ["“To be, or not to be, that is it”\n— Shakespeare", "quote"],
    ["Buy #A4D5DA paint tomorrow", "note"], ["Long thought about https://x.com/a and why it matters to the way I work", "note"],
  ])("%s is a %s", (text, kind) => { expect(cardOf(note(text)).kind).toBe(kind); });
  it("a private screenshot has a key, never an address", () => { expect(picturesOf("[private-screenshot] shot-1766900000000-ab12cd34.webp")).toEqual(["private:shot-1766900000000-ab12cd34.webp"]); });
  it("a long note with a picture stays a note", () => { expect(cardOf(note(`[image] https://x.com/a\n\n${"word ".repeat(60)}`)).kind).toBe("note"); });
  it("a caption says something, or nothing", () => {
    expect(captionOf(cardOf(note("Just my first words and more of them")))).toBe("");
    const p = note("[image] https://x.com/a", { title: "IMG_2041" });
    expect(captionOf(cardOf(p), null, seen(p.id, "https://x.com/a"))).toBe("A leather armchair");
    expect(captionOf(cardOf(note("“To be, or not to be, that is it”\n— Shakespeare")))).toBe("Quote by Shakespeare");
  });
});

describe("finding", () => {
  const chair = note("[image] https://x.com/c", { title: "Chair", tags: ["dom/meble", "vintage"] });
  const book = note("Książka o nawykach", { tags: ["książki", "insight"], is_starred: true, pillars: ["learning"] });
  const link = note("https://nytimes.com/a", { title: "x" });
  const agent = note("Summary of things", { tags: ["agent-result", "research"] });
  const all = [chair, book, link, agent], pics = [seen(chair.id, "https://x.com/c")];
  const src: TagSource[] = [{ block_id: chair.id, tag: "vintage", accepted: true, source: "ai", created_at: "2026-01-01" }];
  it("words match without accents, all of them", () => { expect(find(all, "ksiazka nawyk")).toEqual([book.id]); expect(find(all, "ksiazka chair")).toEqual([]); });
  it("a folder finds what is inside it", () => { expect(find(all, "#dom")).toEqual([chair.id]); expect(find(all, "#do")).toEqual([]); });
  it("AI's tags count only when asked for", () => {
    expect(find(all, "#vintage", {}, pics, src)).toEqual([]);
    expect(find(all, "#vintage", { tagsFrom: "all" }, pics, src)).toEqual([chair.id]);
    expect(find(all, "#mid-century", { tagsFrom: "all" }, pics, src)).toEqual([chair.id]);
    expect(find(all, "#research", {}, pics, src)).toEqual([]);
  });
  it("a tag taken over is yours: the newest answer wins", () => { expect(find(all, "#vintage", {}, pics, [...src, { ...src[0], source: "manual", created_at: "2026-02-01" }])).toEqual([chair.id]); });
  it("without a tag means without one of yours", () => { expect(find(all, "is:untagged", {}, pics, src)).toEqual([link.id, agent.id]); });
  it("words inside pictures can be left out", () => { expect(find(all, "leather", {}, pics)).toEqual([chair.id]); expect(find(all, "leather", { insidePictures: false }, pics)).toEqual([]); });
  it.each([["type", { type: "insight" }, book], ["starred", { starred: true }, book], ["area", { pillar: "learning" }, book], ["colour", { hues: ["brown"] }, chair], ["kind", { kind: "link" }, link]] as [string, Partial<Filters>, Note][])("filter: %s", (_n, f, want) => { expect(find(all, "", f, pics)).toEqual([want.id]); });
  it("saved links can be hidden, and the order changed", () => {
    expect(find(all, "", { hideBareLinks: true })).not.toContain(link.id);
    expect(find(all, "", { sort: "oldest" })).toEqual([...find(all, "")].reverse());
    expect(find(all, "", { when: { preset: "custom", from: "2030-01-01" } })).toEqual([]);
  });
  it("typed filters read like the chosen ones", () => { const q = readQuery('chair colour:grey type:quote is:pictures "two words" #a4d5da'); expect(q.filters).toMatchObject({ hues: ["gray"], type: "quote", kind: "picture" }); expect(q.words).toEqual(["chair", "two words", "#a4d5da"]); });
  it("meaning comes after words and keeps the filters", () => {
    const ix = buildIndex(all, pics), r = { notes: [{ id: link.id, similarity: 0.4 }, { id: book.id, similarity: 0.6 }], pictures: [{ block_id: chair.id, url: "", similarity: 0.09 }], how: [] };
    expect(mergeMeaning([agent], r, all, NO_FILTERS, ix).map((n) => n.id)[0]).toBe(agent.id);
    expect(mergeMeaning([agent], r, all, NO_FILTERS, ix)).toHaveLength(4);
    expect(mergeMeaning([], r, all, { ...NO_FILTERS, starred: true }, ix).map((n) => n.id)).toEqual([book.id]);
  });
  it("spaces: yours alone, or with AI's marked", () => {
    const ix = buildIndex(all, pics, src);
    expect(spacesOf(all, ix, "mine").map((s) => s.tag)).toEqual(["dom", "książki"]);
    expect(spacesOf(all, ix, "all").find((s) => s.tag === "vintage")?.by).toBe("ai");
    expect(spacesOf(all, ix, "mine", "dom").map((s) => s.tag)).toEqual(["dom/meble"]);
  });
});

describe("the map", () => {
  const key = (s: { x: number; y: number }) => `${s.x},${s.y}`;
  it("every card has its own place", () => {
    const rows = Array.from({ length: 97 }, (_, i) => [Math.sin(i), Math.cos(i * 2), i % 5]);
    expect(new Set(arrange(rows).map(key)).size).toBe(97);
    expect(new Set(byColour(rows.map((_, i) => (i % 7 ? `#${(i * 99999 % 0xffffff).toString(16).padStart(6, "0")}` : null))).map(key)).size).toBe(97);
    expect(new Set([...byGroup([{ name: "a", items: [0, 1, 2, 3, 4] }, { name: "b", items: [5, 6] }]).spots.values()].map(key)).size).toBe(7);
    expect(arrange([])).toEqual([]);
  });
  it("puts alike cards nearer than chance", () => {
    const g = Array.from({ length: 120 }, (_, i) => i % 4), rows = g.map((c, i) => [0, 1, 2, 3].map((d) => (d === c ? 5 : 0) + Math.sin(i * 7 + d) * 0.3)), s = arrange(rows);
    let same = 0, n = 0;
    s.forEach((a, i) => s.forEach((b, j) => { if (i < j && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1) { n++; if (g[i] === g[j]) same++; } }));
    expect(same / n).toBeGreaterThan(0.75);
  });
});

describe("saving", () => {
  it("editing the words never touches the picture's own line", () => {
    for (const head of ["[image] https://x.co/a", "[private-screenshot] shot-1.webp", "📎 a.pdf\nhttps://x.co/a.pdf"]) {
      const long = `${"word ".repeat(80)}\nhttps://a.b\nSource: https://c.d`, one = joinBody(splitBody(`${head}\n\nold`).head, long), two = splitBody(one);
      expect(two).toEqual({ head, body: long });
      expect(joinBody(two.head, `${two.body}!`)).toBe(`${head}\n\n${long}!`);
      expect(joinBody(two.head, "")).toBe(head);
    }
    expect(splitBody("https://a.b")).toEqual({ head: "", body: "https://a.b" });
  });
  it("hashtags in the text become tags once", () => { expect(rowFor({ content: "Fotel #Dom/Meble i #2", tags: ["dom/meble", "idea"] })).toMatchObject({ title: "Fotel #Dom/Meble i #2", tags: ["dom/meble", "idea"] }); });
  it("refuses nothing, and odd sources", () => { expect(() => rowFor({ content: "  " })).toThrow(); expect(() => rowFor({ content: "a", source_url: "javascript:1" })).toThrow(); });
  it("a double paste is one note", () => { const n = note("same", { created_at: new Date().toISOString() }); expect(justSaved([n], " same\n")).toBe(n); expect(justSaved([{ ...n, created_at: "2020-01-01" }], "same")).toBeNull(); });
  it("a picture is what its bytes say", () => { expect(sniffPicture(new TextEncoder().encode("<svg onload=x>"))).toBeNull(); expect(sniffPicture(new Uint8Array([0x89, 80, 78, 71]))).toBe("image/png"); });
});

describe("videos", () => {
  const seen = { url: "https://fb.watch/x1/", title: "T", author: "Ann (A)", duration: 75, cover: "https://s.co/u/reel-1-ab.jpg", points: ["one", "two"], shown: "A **desk**.", transcript: "[0:00] Hi\n**Caption**\nthere", caption: "cap" };
  it("a note written by the function reads back the same", () => {
    const v = parseVideo(noteText({ ...seen, old: "look\nhttps://fb.watch/x1/" }))!;
    expect(v).toMatchObject({ url: seen.url, comment: "look", points: ["one", "two"], shown: "A **desk**.", transcript: "[0:00] Hi\nCaption\nthere", caption: "cap", duration: "1:15", read: true });
  });
  it("keeps the owner's words, picture, source and workshop, and swaps only its own cover", () => {
    const old = "mine\n\nhttps://fb.watch/x1/\n\n[image] https://s.co/u/reel-0-aa.jpg\n\n[image] https://s.co/u/photo.png\n\n**Key points**\n- old\n\n**Workshop**\nbuild it";
    const t = noteText({ ...seen, old });
    expect(t.startsWith("mine\n\nhttps://fb.watch/x1/ (Ann  A) · 1:15")).toBe(true);
    expect(t).toContain("photo.png"); expect(t).not.toContain("reel-0"); expect(t).not.toContain("- old"); expect(t.endsWith("**Workshop**\nbuild it")).toBe(true);
    expect(noteText({ ...seen, cover: null, old })).toContain("reel-0");
  });
  it("new words leave the rest letter for letter", () => {
    const t = noteText({ ...seen, old: seen.url }), u = withBody(t, "hey");
    expect(u).toBe(`hey\n\n${t}`); expect(withBody(u, "")).toBe(t); expect(splitBody(u).body).toBe("hey");
    expect(withBody("https://youtu.be/dQw4w9WgXcQ", "why")).toBe("why\n\nhttps://youtu.be/dQw4w9WgXcQ");
  });
  it("a link inside a sentence stays there", () => { const t = noteText({ ...seen, old: "see https://fb.watch/x1/ now" }); expect(t.match(/fb\.watch/g)).toHaveLength(1); expect(parseVideo(t)!.comment).toBe("see https://fb.watch/x1/ now"); });
  it("other notes are not videos", () => {
    for (const c of ["https://facebook.com/some.page", "https://youtube.com/@channel", "https://a.b/video", `https://youtu.be/dQw4w9WgXcQ ${"word ".repeat(50)}`, "https://youtu.be/dQw4w9WgXcQ\nhttps://youtu.be/aaaaaaaaaaa"]) expect(parseVideo(c), c).toBeNull();
    for (const c of ["https://www.facebook.com/share/r/1FcgshzfwA/", "https://www.instagram.com/reel/Ab_1/?igsh=x", "https://vm.tiktok.com/ZM1/", "https://x.com/a/status/12", "https://www.youtube.com/watch?app=desktop&v=dQw4w9WgXcQ&t=3s", "https://youtube.com/shorts/dQw4w9WgXcQ"]) expect(parseVideo(c)?.url, c).toBe(c);
  });
  it("the model's answer is read also when it is untidy", () => {
    expect(readAnswer("```\nTITLE: **Fix a chair**\n## POINTS\n* a\n2. b\n### SHOWN\nX\n### TRANSCRIPT\nNONE\n```")).toEqual({ title: "Fix a chair", points: ["a", "b"], shown: "X", transcript: "" });
    expect(readAnswer("sorry").points).toEqual([]);
  });
  it("odd characters in titles become readable", () => { expect(readablePreview({ title: "1&#xa0;K &#xb7; a &amp; b &#x110000; &zzz;", description: null, image: null, site: null })!.title).toBe("1 K · a & b &#x110000; &zzz;"); });
});

describe("the Chrome extension's links", () => {
  it("leaves tracking and leaving-pages out, and everything else as it was", () => {
    expect(plainLink("https://shop.pl/fotel?id=7&utm_source=fb&fbclid=x")).toBe("https://shop.pl/fotel?id=7");
    expect(plainLink("https://l.facebook.com/l.php?u=https%3A%2F%2Fshop.pl%2Fa%3Fb%3D1%26fbclid%3Dq&h=z")).toBe("https://shop.pl/a?b=1");
    expect(plainLink("https://www.google.com/url?q=https://a.pl/x&sa=D")).toBe("https://a.pl/x");
    expect(plainLink("https://a.pl/?q=a%20b+c&x")).toBe("https://a.pl/?q=a%20b+c&x");
    expect(plainLink("https://l.facebook.com/l.php?u=javascript%3Aalert(1)")).toContain("l.facebook.com");
  });
  it("shows words taken from a page as words, not as a link card", () => {
    const c = cardOf(note("Measure twice, cut once.", { source_url: "https://oak.shop/tips" }));
    expect(c.kind).toBe("note"); expect(c.host).toBe("oak.shop");
  });
});
