import { describe, expect, it } from "vitest";
import type { ArchiveBlock } from "../lib/archive-data";
import { findImage, imagesIn, noteWithoutImage, removeImage, shortAddress } from "../lib/note-images";

const list = "My refs\n\n- https://a.com/1.png\n- https://a.com/page\n- https://a.com/2.jpg?w=300\n\n[image] https://cdn.x/f?id=1\n[image] https://cdn.x/f?id=12\nend";
const note = (content: string, more: Partial<ArchiveBlock> = {}) => ({ id: "1", title: "T", content, source_url: null, tags: [], pillars: [], ...more }) as unknown as ArchiveBlock;

describe("pictures of a note", () => {
  it("lists tagged ones first, and a tagged file with a query once", () => {
    expect(imagesIn(list)).toEqual(["https://cdn.x/f?id=1", "https://cdn.x/f?id=12", "https://a.com/1.png", "https://a.com/2.jpg"]);
    expect(imagesIn("[image] https://a.com/1.png?t=2")).toEqual(["https://a.com/1.png?t=2"]);
  });
  it("takes out exactly the one asked for, with its line", () => {
    expect(removeImage(list, "https://a.com/1.png")).toBe(list.replace("- https://a.com/1.png\n", ""));
    expect(removeImage(list, "https://a.com/2.jpg")).toBe(list.replace("- https://a.com/2.jpg?w=300\n", ""));
    expect(removeImage(list, "https://cdn.x/f?id=1")).toBe(list.replace("[image] https://cdn.x/f?id=1\n", ""));
    expect(removeImage(list, "https://a.com/3.png")).toBe(list);
  });
  it("every picture it lists can be removed, one after another", () => {
    let t = `${list}\n![a chair](https://b.com/c.webp) next to text\n[image]\nhttps://b.com/below.png`;
    const all = imagesIn(t);
    expect(all).toHaveLength(6);
    for (const u of all) { t = removeImage(t, u); expect(imagesIn(t)).not.toContain(u); }
    expect(t).toBe("My refs\n\n- https://a.com/page\n\nend\n next to text");
  });
  it("finds the link in the text", () => {
    for (const u of imagesIn(list)) { const [a, b] = findImage(list, u)!; expect(list.slice(a, b)).toBe(u); }
    const [a] = findImage(list, "https://cdn.x/f?id=12")!; expect(list.slice(a - 8, a)).toBe("[image] ");
    expect(findImage(list, "https://no.com/x.png")).toBeNull();
  });
  it("a note that was only the picture goes, one with anything else stays", () => {
    expect(noteWithoutImage(note("[image] https://a.com/1.png"), "https://a.com/1.png")).toBeNull();
    expect(noteWithoutImage(note("[image] https://a.com/1.png", { source_url: "https://a.com" }), "https://a.com/1.png")).toEqual({ content: "", source_url: "https://a.com", title: "T" });
    expect(noteWithoutImage(note("Hi\nhttps://a.com/1.png", { title: "Hi https://a.com/1.png" }), "https://a.com/1.png")).toMatchObject({ content: "Hi", title: "Hi" });
  });
  it("stays quick on a list of thousands", () => {
    const big = Array.from({ length: 6000 }, (_, i) => `https://site${i}.com/${i % 50 ? "page" : "pic.png"}`).join("\n"), t = performance.now();
    expect(imagesIn(removeImage(big, "https://site50.com/pic.png"))).toHaveLength(119);
    expect(performance.now() - t).toBeLessThan(300);
  });
  it("shortens an address", () => {
    expect(shortAddress("https://www.a.com/x/y/chair%20one.png?w=1")).toBe("a.com/…/chair one.png");
    expect(shortAddress("https://a.com/c.png")).toBe("a.com/c.png");
  });
});
