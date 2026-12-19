import { describe, expect, it } from "vitest";
import { searchWithTab, tabFromSearch } from "./tab-url";

const TABS = ["dashboard", "archive", "planning"] as const;

describe("tab in the address", () => {
  it("reads a known tab and falls back to Home", () => {
    expect(tabFromSearch("?tab=archive", TABS, "dashboard")).toBe("archive");
    expect(tabFromSearch("?tab=nope", TABS, "dashboard")).toBe("dashboard");
    expect(tabFromSearch("", TABS, "dashboard")).toBe("dashboard");
  });

  it("writes the tab, keeps other parameters, and drops it for Home", () => {
    expect(searchWithTab("", "archive", "dashboard")).toBe("?tab=archive");
    expect(searchWithTab("?note=1&tab=archive", "planning", "dashboard")).toBe("?note=1&tab=planning");
    expect(searchWithTab("?tab=archive", "dashboard", "dashboard")).toBe("");
    expect(searchWithTab("?note=1&tab=archive", "dashboard", "dashboard")).toBe("?note=1");
  });
});
