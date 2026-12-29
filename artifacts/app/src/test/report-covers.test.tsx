import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CoverGrid, parse } from "../components/workspace/ReportBoard";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: (b: string) => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://db.example/${b}/${p}` } }) }) } },
}));

const file = `cover-${"a1".repeat(12)}.jpg`;
const raw = (image: unknown) => JSON.stringify({ template: "courses", text: "t", items: [{ label: "Sil Lim Tao", progress: 29, url: "https://www.udemy.com/x", image }] });

describe("covers on a report card", () => {
  it("draws a cover from the owner's own folder", () => {
    const item = parse(raw(file), "user-1")!.items[0];
    expect(item.image).toMatch(new RegExp(`/archive-images/user-1/${file}$`));
    const html = renderToStaticMarkup(<CoverGrid items={[item, { label: "Without" }]} />);
    expect(html.match(/<img/g)).toHaveLength(1);
    expect(html).toContain("29%");
  });
  it("loads nothing else", () => {
    for (const bad of ["https://evil.example/x.png", "../other/cover.jpg", `${file}?x=1`, 5, null]) expect(parse(raw(bad), "user-1")!.items[0].image).toBeUndefined();
    expect(parse(raw(file))!.items[0].image).toBeUndefined();
  });
});
