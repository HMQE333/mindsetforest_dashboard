import { describe, expect, it } from "vitest";
import { zipName } from "@/lib/books-zip";
import { unzipSync, strFromU8 } from "fflate";
import { zipSync } from "fflate";

describe("zipName", () => {
  it("makes safe, unique names", () => {
    const taken = new Set<string>();
    expect(zipName("Atomic Habits", taken)).toBe("Atomic Habits.pdf");
    expect(zipName("Atomic Habits", taken)).toBe("Atomic Habits (2).pdf");
    expect(zipName("a/b:c?*", taken)).toBe("a b c.pdf");
    expect(zipName("", taken)).toBe("Book.pdf");
  });
});

describe("zip round trip", () => {
  it("a stored zip reads back with every file", () => {
    const pdf = new Uint8Array([37, 80, 68, 70, 1, 2, 3]);
    const zipped = zipSync({ "A.pdf": pdf }, { level: 0 });
    const back = unzipSync(zipped);
    expect(Object.keys(back)).toEqual(["A.pdf"]);
    expect(Array.from(back["A.pdf"])).toEqual(Array.from(pdf));
    expect(strFromU8(back["A.pdf"]).slice(0, 4)).toBe("%PDF");
  });
});
