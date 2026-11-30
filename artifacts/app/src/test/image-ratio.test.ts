import { describe, expect, it } from "vitest";
import { ratioFor, rememberRatio } from "@/lib/image-ratio";

describe("image ratio memory", () => {
  it("uses a neutral shape for an unseen picture, then the one it loaded with", () => {
    expect(ratioFor("https://x/a.jpg")).toBeCloseTo(4 / 3);
    rememberRatio("https://x/a.jpg", 1600, 900);
    expect(ratioFor("https://x/a.jpg")).toBeCloseTo(1600 / 900, 2);
  });
  it("keeps extreme shapes within bounds and ignores broken sizes", () => {
    rememberRatio("https://x/tall.jpg", 100, 1000);
    expect(ratioFor("https://x/tall.jpg")).toBeCloseTo(0.5);
    rememberRatio("https://x/broken.jpg", 0, 0);
    expect(ratioFor("https://x/broken.jpg")).toBeCloseTo(4 / 3);
  });
});
