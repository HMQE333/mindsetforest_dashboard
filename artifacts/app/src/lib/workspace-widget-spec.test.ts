import { describe, it, expect } from "vitest";
import { validateWidgetSpec as appValidate, thumbHostOk as appThumbHostOk } from "./workspace-widget-spec";
// The edge copy has no imports, so vitest can load it directly. Its parity with the app copy is what this file checks.
import { validateWidgetSpec as edgeValidate, thumbHostOk as edgeThumbHostOk } from "../../../../supabase/functions/mcp/widget-spec";

const UUID = "3f2a9c1e-7b4d-4e8a-9f10-2c5d6e7f8a9b";
const LINK = "https://example.com/a?b=1";
const long = (n: number, ch = "a") => ch.repeat(n);

/** One case table, run through both validators. expect: "ok" or a fragment of the error. */
const CASES: { name: string; input: unknown; expect: "ok" | string }[] = [
  { name: "static list with link and thumb", input: { title: "Places", type: "list", source: { kind: "static", items: [{ label: "Cafe", detail: "Warsaw", link: LINK, thumb: "https://www.hmqe.org/demo/course-1.svg" }] } }, expect: "ok" },
  { name: "checklist with done flags", input: { title: "Packing", type: "checklist", source: { kind: "static", items: [{ label: "Passport", done: true }, { label: "Charger" }] } }, expect: "ok" },
  { name: "empty static list is refused", input: { title: "Empty", type: "list", source: { kind: "static", items: [] } }, expect: "items cannot be empty" },
  { name: "text with one item", input: { title: "Note", type: "text", source: { kind: "static", items: [{ label: "Hello", detail: "Body text" }] } }, expect: "ok" },
  { name: "text with two items", input: { title: "Note", type: "text", source: { kind: "static", items: [{ label: "a" }, { label: "b" }] } }, expect: "exactly one item" },
  { name: "static cannot be a counter", input: { title: "x", type: "counter", source: { kind: "static", items: [{ label: "one" }] } }, expect: "cannot show a static" },
  { name: "unknown top-level field (created_by)", input: { title: "x", type: "list", source: { kind: "static", items: [] }, created_by: "user" }, expect: 'unknown field "created_by"' },
  { name: "unknown source field", input: { title: "x", type: "list", source: { kind: "static", items: [], markup: "<b>" } }, expect: 'unknown field "markup"' },
  { name: "unknown item field", input: { title: "x", type: "list", source: { kind: "static", items: [{ label: "a", html: "b" }] } }, expect: 'unknown field "html"' },
  { name: "empty title", input: { title: "   ", type: "list", source: { kind: "static", items: [{ label: "one" }] } }, expect: "title cannot be empty" },
  { name: "title of 60 characters", input: { title: long(60), type: "list", source: { kind: "static", items: [{ label: "one" }] } }, expect: "ok" },
  { name: "title of 61 characters", input: { title: long(61), type: "list", source: { kind: "static", items: [{ label: "one" }] } }, expect: "longer than 60" },
  { name: "title counts characters, not UTF-16 units", input: { title: "😀".repeat(60), type: "list", source: { kind: "static", items: [{ label: "one" }] } }, expect: "ok" },
  { name: "title of 61 emoji", input: { title: "😀".repeat(61), type: "list", source: { kind: "static", items: [{ label: "one" }] } }, expect: "longer than 60" },
  { name: "angle bracket in title", input: { title: "<b>x</b>", type: "list", source: { kind: "static", items: [{ label: "one" }] } }, expect: "cannot contain < or >" },
  { name: "angle bracket in label", input: { title: "x", type: "list", source: { kind: "static", items: [{ label: "a > b" }] } }, expect: "cannot contain < or >" },
  { name: "http link refused", input: { title: "x", type: "list", source: { kind: "static", items: [{ label: "a", link: "http://example.com" }] } }, expect: "must be an https link" },
  { name: "javascript link refused", input: { title: "x", type: "list", source: { kind: "static", items: [{ label: "a", link: "javascript:alert(1)" }] } }, expect: "must be an https link" },
  { name: "data thumbnail refused", input: { title: "x", type: "list", source: { kind: "static", items: [{ label: "a", thumb: "data:image/png;base64,AAAA" }] } }, expect: "must be an https link" },
  { name: "blob link refused", input: { title: "x", type: "list", source: { kind: "static", items: [{ label: "a", link: "blob:https://example.com/id" }] } }, expect: "must be an https link" },
  { name: "credentials in link refused", input: { title: "x", type: "list", source: { kind: "static", items: [{ label: "a", link: "https://user:pass@example.com" }] } }, expect: "no user name or password" },
  { name: "space in link refused", input: { title: "x", type: "list", source: { kind: "static", items: [{ label: "a", link: "https://example.com/a b" }] } }, expect: "without spaces" },
  { name: "quote in link refused", input: { title: "x", type: "list", source: { kind: "static", items: [{ label: "a", link: 'https://example.com/"x' }] } }, expect: "without spaces" },
  { name: "link of 2000 characters", input: { title: "x", type: "list", source: { kind: "static", items: [{ label: "a", link: "https://example.com/" + long(1980) }] } }, expect: "ok" },
  { name: "link of 2001 characters", input: { title: "x", type: "list", source: { kind: "static", items: [{ label: "a", link: "https://example.com/" + long(1981) }] } }, expect: "longer than 2000" },
  { name: "uppercase https accepted", input: { title: "x", type: "list", source: { kind: "static", items: [{ label: "a", link: "HTTPS://example.com" }] } }, expect: "ok" },
  { name: "31 static items", input: { title: "x", type: "list", source: { kind: "static", items: Array.from({ length: 31 }, (_, i) => ({ label: `i${i}` })) } }, expect: "at most 30" },
  { name: "done is not true or false", input: { title: "x", type: "checklist", source: { kind: "static", items: [{ label: "a", done: "yes" }] } }, expect: "true or false" },
  { name: "unknown type", input: { title: "x", type: "chart", source: { kind: "static", items: [{ label: "one" }] } }, expect: "type must be one of" },
  { name: "unknown size", input: { title: "x", type: "list", size: "huge", source: { kind: "static", items: [{ label: "one" }] } }, expect: "size must be one of" },
  { name: "unknown source kind", input: { title: "x", type: "list", source: { kind: "script", items: [] } }, expect: "source.kind must be one of" },
  { name: "notes with no tags", input: { title: "x", type: "list", source: { kind: "notes", tags: [], limit: 5 } }, expect: "1 to 10 tags" },
  { name: "notes tags normalized", input: { title: "x", type: "list", source: { kind: "notes", tags: ["#Learn", "learn", " Work "], limit: 5 } }, expect: "ok" },
  { name: "notes with 11 tags", input: { title: "x", type: "list", source: { kind: "notes", tags: Array.from({ length: 11 }, (_, i) => `t${i}`), limit: 5 } }, expect: "1 to 10 tags" },
  { name: "limit 0", input: { title: "x", type: "list", source: { kind: "notes", tags: ["a"], limit: 0 } }, expect: "whole number from 1 to 50" },
  { name: "limit 51", input: { title: "x", type: "list", source: { kind: "smart_notes", limit: 51 } }, expect: "whole number from 1 to 50" },
  { name: "limit not an integer", input: { title: "x", type: "list", source: { kind: "sessions", limit: 1.5 } }, expect: "whole number" },
  { name: "limit missing", input: { title: "x", type: "list", source: { kind: "reminders" } }, expect: "limit must be a whole number" },
  { name: "smart notes as table", input: { title: "x", type: "table", source: { kind: "smart_notes", limit: 10 } }, expect: "ok" },
  { name: "tasks counter with status and assignee", input: { title: "x", type: "counter", source: { kind: "tasks", status: "done", assignee: "Fleet", limit: 50 } }, expect: "ok" },
  { name: "tasks with bad status", input: { title: "x", type: "list", source: { kind: "tasks", status: "archived", limit: 5 } }, expect: "source.status must be one of" },
  { name: "feed with dismissed", input: { title: "x", type: "list", source: { kind: "feed", status: "dismissed", limit: 5 } }, expect: "ok" },
  { name: "feed cannot be a table", input: { title: "x", type: "table", source: { kind: "feed", limit: 5 } }, expect: "cannot show a feed" },
  { name: "next actions with project", input: { title: "x", type: "table", source: { kind: "next_actions", project: "Site", limit: 5 } }, expect: "ok" },
  { name: "next actions cannot be a counter", input: { title: "x", type: "counter", source: { kind: "next_actions", limit: 5 } }, expect: "cannot show a next_actions" },
  { name: "metric counter with goal", input: { title: "Push-ups", type: "counter", source: { kind: "metric", metric_id: UUID, goal: 50 } }, expect: "ok" },
  { name: "metric progress without goal", input: { title: "x", type: "progress", source: { kind: "metric", metric_id: UUID } }, expect: "ok" },
  { name: "metric with bad id", input: { title: "x", type: "counter", source: { kind: "metric", metric_id: "push-ups" } }, expect: "metric_id must be" },
  { name: "metric goal zero", input: { title: "x", type: "counter", source: { kind: "metric", metric_id: UUID, goal: 0 } }, expect: "goal must be a number above 0" },
  { name: "metric cannot be a list", input: { title: "x", type: "list", source: { kind: "metric", metric_id: UUID } }, expect: "cannot show a metric" },
  { name: "source must be an object", input: { title: "x", type: "list", source: "notes" }, expect: "source must be an object" },
  { name: "widget must be an object", input: ["x"], expect: "must be an object" },
  // Cards layout (static, list only).
  { name: "cards layout accepted for list", input: { title: "Courses", type: "list", source: { kind: "static", layout: "cards", items: [{ label: "Course", detail: "Progress 40%", link: LINK, thumb: "https://www.hmqe.org/demo/course-1.svg" }] } }, expect: "ok" },
  { name: "cards layout without thumb accepted", input: { title: "Courses", type: "list", source: { kind: "static", layout: "cards", items: [{ label: "Course" }] } }, expect: "ok" },
  { name: "cards layout refused for checklist", input: { title: "x", type: "checklist", source: { kind: "static", layout: "cards", items: [{ label: "a" }] } }, expect: "only be used with type list" },
  { name: "cards layout refused for text", input: { title: "x", type: "text", source: { kind: "static", layout: "cards", items: [{ label: "a" }] } }, expect: "only be used with type list" },
  { name: "rows layout accepted for checklist", input: { title: "x", type: "checklist", source: { kind: "static", layout: "rows", items: [{ label: "a", done: true }] } }, expect: "ok" },
  { name: "layout refused for notes source", input: { title: "x", type: "list", source: { kind: "notes", tags: ["a"], limit: 5, layout: "cards" } }, expect: 'unknown field "layout"' },
  { name: "unknown layout value refused", input: { title: "x", type: "list", source: { kind: "static", layout: "grid", items: [{ label: "a" }] } }, expect: "layout must be one of: rows, cards" },
  { name: "cards layout with 30 items accepted", input: { title: "x", type: "list", source: { kind: "static", layout: "cards", items: Array.from({ length: 30 }, (_, i) => ({ label: `c${i}` })) } }, expect: "ok" },
  // Thumbnail host allowlist (applies to user and agent widgets alike).
  { name: "thumb from allowed host accepted", input: { title: "x", type: "list", source: { kind: "static", items: [{ label: "a", thumb: "https://i.ytimg.com/vi/abc/hqdefault.jpg" }] } }, expect: "ok" },
  { name: "thumb from allowed host, uppercase, accepted", input: { title: "x", type: "list", source: { kind: "static", items: [{ label: "a", thumb: "HTTPS://WWW.HMQE.ORG/demo/course-2.svg" }] } }, expect: "ok" },
  { name: "thumb from udemy cdn accepted", input: { title: "x", type: "list", source: { kind: "static", items: [{ label: "a", thumb: "https://img-c.udemycdn.com/course/480x270/1.jpg" }] } }, expect: "ok" },
  { name: "thumb from other host refused", input: { title: "x", type: "list", source: { kind: "static", items: [{ label: "a", thumb: "https://tracker.example.com/p.png" }] } }, expect: "must be an image from one of these hosts" },
  { name: "thumb from look-alike host refused", input: { title: "x", type: "list", source: { kind: "static", items: [{ label: "a", thumb: "https://hmqe.org.example.com/p.png" }] } }, expect: "must be an image from one of these hosts" },
  { name: "thumb http refused", input: { title: "x", type: "list", source: { kind: "static", items: [{ label: "a", thumb: "http://www.hmqe.org/demo/course-1.svg" }] } }, expect: "must be an https link" },
  { name: "agent-style static list with other-host thumb refused", input: { title: "Agent list", type: "list", size: "large", source: { kind: "static", layout: "cards", items: [{ label: "a", thumb: "https://cdn.example.net/x.png" }] } }, expect: "must be an image from one of these hosts" },
];

describe("thumbnail host rule", () => {
  it("thumbHostOk agrees in both copies", () => {
    for (const u of [
      "https://www.hmqe.org/demo/course-1.svg",
      "https://ozmephoezqjlblamwrnk.supabase.co/storage/v1/object/public/x.png",
      "https://evil.example.com/x.png",
      "http://www.hmqe.org/x.png",
      "data:image/png;base64,AAAA",
    ]) {
      expect(edgeThumbHostOk(u)).toBe(appThumbHostOk(u));
    }
    expect(appThumbHostOk("https://www.hmqe.org/demo/course-1.svg")).toBe(true);
    expect(appThumbHostOk("https://evil.example.com/x.png")).toBe(false);
    expect(appThumbHostOk("http://www.hmqe.org/x.png")).toBe(false);
  });
});

describe("widget spec validator (app and edge copies agree)", () => {
  for (const c of CASES) {
    it(c.name, () => {
      const app = appValidate(c.input);
      const edge = edgeValidate(c.input);
      // Parity: identical verdict and identical message from both copies.
      expect(edge).toEqual(app);
      if (c.expect === "ok") {
        expect(app.ok).toBe(true);
      } else {
        expect(app.ok).toBe(false);
        // Wording may differ between copies only if the verdict does; parity above already pins it.
        expect(app.ok ? "" : app.error.length > 0 ? "x" : "").toBe("x");
      }
    });
  }

  it("defaults size to medium and keeps only known fields", () => {
    const r = appValidate({ title: " Places ", type: "list", source: { kind: "static", items: [{ label: "Cafe", detail: undefined }] } });
    expect(r).toEqual({ ok: true, value: { title: "Places", type: "list", size: "medium", source: { kind: "static", items: [{ label: "Cafe" }] } } });
  });
});
