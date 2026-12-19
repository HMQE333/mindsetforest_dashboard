import { describe, expect, it } from "vitest";
import { imageUrlsIn, insertLineAt, quickCaptureImage, quickCaptureNote, removeImageFrom } from "@/components/archive/quick-capture-model";

const now = new Date(2026, 11, 14, 21, 3);

describe("quick capture: what the box saves", () => {
  it("nothing to save when both fields are blank", () => {
    expect(quickCaptureNote("", "")).toBeNull();
    expect(quickCaptureNote("  ", "\n \n")).toBeNull();
  });

  it("a typed title is kept, the text is trimmed, #tags join quick-capture", () => {
    const n = quickCaptureNote(" Pomysł ", "  coś o #rust\n", now)!;
    expect(n.title).toBe("Pomysł");
    expect(n.content).toBe("coś o #rust");
    expect(n.tags).toEqual(expect.arrayContaining(["quick-capture", "rust"]));
  });

  it("text without a title takes the start of the text, not an English stand-in", () => {
    const n = quickCaptureNote("", "Kupić mleko\ni chleb", now)!;
    expect(n.title).toBe("Kupić mleko i chleb");
    expect(n.title).not.toMatch(/quick capture/i);
  });

  it("a picture alone is titled like the Strumień's: Obraz · 14 gru 21:03", () => {
    const n = quickCaptureNote("", "[image] https://x.test/a.png", now)!;
    expect(n.title).toBe("Obraz · 14 gru 21:03");
    expect(n.content).toBe("[image] https://x.test/a.png");
  });

  it("text with a picture is titled by its words, never the picture's link", () => {
    const n = quickCaptureNote("", "[image] https://x.test/a.png\nParagon z Biedronki", now)!;
    expect(n.title).toBe("Paragon z Biedronki");
    expect(n.content).toBe("[image] https://x.test/a.png\nParagon z Biedronki");
  });

  it("a picture sent from an empty box is one [image] note", () => {
    expect(quickCaptureImage("https://x.test/b.jpg", now)).toEqual({
      title: "Obraz · 14 gru 21:03",
      content: "[image] https://x.test/b.jpg",
      tags: ["quick-capture"],
    });
  });
});

describe("quick capture: a picture's line in the text", () => {
  it("goes on a line of its own at the caret", () => {
    expect(insertLineAt("ab", 1, "[image] u")).toEqual({ text: "a\n[image] u\nb", caret: 11 });
    expect(insertLineAt("a\n", 2, "L")).toEqual({ text: "a\nL", caret: 3 });
  });

  it("without a caret it goes at the end; into an empty box it is the whole text", () => {
    expect(insertLineAt("tekst", null, "L")).toEqual({ text: "tekst\nL", caret: 7 });
    expect(insertLineAt("", null, "L")).toEqual({ text: "L", caret: 1 });
    expect(insertLineAt("x", 99, "L").text).toBe("x\nL");
  });

  it("the thumbnails list the pictures in order", () => {
    expect(imageUrlsIn("a\n[image] https://x.test/1.png\nb [image]https://x.test/2.png")).toEqual([
      "https://x.test/1.png",
      "https://x.test/2.png",
    ]);
    expect(imageUrlsIn("bez obrazów")).toEqual([]);
  });
});

describe("quick capture: removing a picture from the text", () => {
  it("drops its line whole, with or without the space after [image]", () => {
    expect(removeImageFrom("a\n[image] https://x.test/1.png\nb", "https://x.test/1.png")).toBe("a\nb");
    expect(removeImageFrom("[image]https://x.test/1.png\nb", "https://x.test/1.png")).toBe("b");
  });

  it("a picture inside a line of text leaves the text", () => {
    expect(removeImageFrom("zobacz [image] https://x.test/1.png tutaj", "https://x.test/1.png")).toBe("zobacz tutaj");
  });

  it("leaves other pictures, and a longer link that starts the same, alone", () => {
    const text = "[image] https://x.test/1.png\n[image] https://x.test/1.png?v=2\n[image] https://x.test/2.png";
    expect(removeImageFrom(text, "https://x.test/1.png")).toBe("[image] https://x.test/1.png?v=2\n[image] https://x.test/2.png");
  });
});
