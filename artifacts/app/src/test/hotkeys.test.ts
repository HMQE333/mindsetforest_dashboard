import { describe, it, expect } from "vitest";
import { comboFromEvent, DEFAULT_HOTKEYS, formatHotkey, hotkeyDiffs, hotkeyProblem, matchesHotkey, resolveHotkeys } from "../lib/hotkeys";

const ev = (code: string, mods: Partial<{ ctrl: boolean; meta: boolean; alt: boolean; shift: boolean }> = {}) => ({
  code,
  ctrlKey: !!mods.ctrl,
  metaKey: !!mods.meta,
  altKey: !!mods.alt,
  shiftKey: !!mods.shift,
});

describe("comboFromEvent", () => {
  it("reads the key from the code, not the layout", () => {
    expect(comboFromEvent(ev("KeyK", { ctrl: true, shift: true }))).toBe("ctrl+shift+k");
    expect(comboFromEvent(ev("KeyC", { alt: true }))).toBe("alt+c");
    expect(comboFromEvent(ev("Enter", { meta: true }))).toBe("ctrl+enter");
    expect(comboFromEvent(ev("Digit3", { alt: true, shift: true }))).toBe("alt+shift+3");
    expect(comboFromEvent(ev("F9"))).toBe("f9");
  });

  it("waits while only modifiers are held", () => {
    expect(comboFromEvent(ev("ShiftLeft", { shift: true }))).toBeNull();
    expect(comboFromEvent(ev("ControlLeft", { ctrl: true }))).toBeNull();
    expect(comboFromEvent(ev("Comma", { ctrl: true }))).toBeNull();
  });

  it("matches only the exact combo", () => {
    expect(matchesHotkey(ev("KeyK", { ctrl: true, shift: true }), "ctrl+shift+k")).toBe(true);
    expect(matchesHotkey(ev("KeyK", { ctrl: true }), "ctrl+shift+k")).toBe(false);
    expect(matchesHotkey(ev("KeyK", { ctrl: true, shift: true }), "")).toBe(false);
  });
});

describe("resolve and diff", () => {
  it("lays the user's choices over the defaults", () => {
    const map = resolveHotkeys({ quickCapture: "alt+q", toggleAssistant: "alt+a", junk: "x" } as never);
    expect(map.quickCapture).toBe("alt+q");
    expect(map.toggleAssistant).toBe("alt+a");
    expect(map.inboxSave).toBe("ctrl+enter");
    expect("junk" in map).toBe(false);
    expect(hotkeyDiffs(map)).toEqual({ quickCapture: "alt+q", toggleAssistant: "alt+a" });
    expect(hotkeyDiffs(resolveHotkeys(null))).toBeNull();
  });

  it("formats for display", () => {
    expect(formatHotkey("ctrl+shift+k")).toBe("Ctrl+Shift+K");
    expect(formatHotkey("ctrl+enter")).toBe("Ctrl+Enter");
    expect(formatHotkey("")).toBe("Not set");
  });
});

describe("hotkeyProblem", () => {
  const map = { ...DEFAULT_HOTKEYS };

  it("accepts sensible combos and an empty one", () => {
    expect(hotkeyProblem("toggleAssistant", "alt+shift+a", map)).toBeNull();
    expect(hotkeyProblem("goHome", "f2", map)).toBeNull();
    expect(hotkeyProblem("toggleAssistant", "", map)).toBeNull();
  });

  it("refuses what would break typing or the browser", () => {
    expect(hotkeyProblem("toggleAssistant", "ctrl+alt+s", map)).toMatch(/AltGr/);
    expect(hotkeyProblem("toggleAssistant", "a", map)).toMatch(/Add Ctrl/);
    expect(hotkeyProblem("toggleAssistant", "shift+a", map)).toMatch(/capitals/);
    expect(hotkeyProblem("toggleAssistant", "ctrl+w", map)).toMatch(/browser/);
    expect(hotkeyProblem("toggleAssistant", "ctrl+c", map)).toMatch(/copy/);
    expect(hotkeyProblem("trackerCapture", "f8", map)).toMatch(/Add Ctrl/);
    expect(hotkeyProblem("trackerCapture", "alt+shift+enter", map)).toMatch(/letter/);
    expect(hotkeyProblem("trackerCapture", "ctrl+alt+s", map)).toMatch(/AltGr/);
    expect(hotkeyProblem("trackerCapture", "f1", map)).toMatch(/Add Ctrl/);
    expect(hotkeyProblem("trackerCapture", "f12", map)).toMatch(/Add Ctrl/);
    expect(hotkeyProblem("trackerCapture", "shift+a", map)).toMatch(/capitals/);
  });

  it("accepts F13-F24 bare and F1-F24 with a modifier for the tracker", () => {
    expect(hotkeyProblem("trackerCapture", "f13", map)).toBeNull();
    expect(hotkeyProblem("trackerCapture", "f24", map)).toBeNull();
    expect(hotkeyProblem("trackerCapture", "ctrl+f1", map)).toBeNull();
    expect(hotkeyProblem("trackerCapture", "shift+f12", map)).toBeNull();
    expect(hotkeyProblem("trackerCapture", "alt+f20", map)).toBeNull();
  });

  it("refuses F-keys outside F1-F24 for the tracker", () => {
    expect(hotkeyProblem("trackerCapture", "ctrl+f0", map)).toMatch(/"f0"/);
    expect(hotkeyProblem("trackerCapture", "f25", map)).toMatch(/"f25"/);
    expect(hotkeyProblem("trackerCapture", "ctrl+f25", map)).toMatch(/"f25"/);
  });

  it("accepts mouse4, mouse5 and mousemiddle only with a modifier", () => {
    for (const b of ["mouse4", "mouse5", "mousemiddle"]) {
      expect(hotkeyProblem("trackerCapture", b, map)).toMatch(/Mouse buttons need/);
      expect(hotkeyProblem("trackerCapture", `ctrl+${b}`, map)).toBeNull();
      expect(hotkeyProblem("trackerCapture", `shift+${b}`, map)).toBeNull();
      expect(hotkeyProblem("trackerCapture", `win+${b}`, map)).toBeNull();
    }
    expect(hotkeyProblem("trackerCapture", "ctrl+alt+mouse4", map)).toBeNull();
    expect(hotkeyProblem("trackerCapture", "alt+shift+mouse5", map)).toBeNull();
  });

  it("accepts numpad keys for the tracker only with a modifier", () => {
    expect(hotkeyProblem("trackerCapture", "ctrl+num1", map)).toBeNull();
    expect(hotkeyProblem("trackerCapture", "alt+shift+numadd", map)).toBeNull();
    expect(hotkeyProblem("trackerCapture", "num1", map)).toMatch(/Add Ctrl/);
    expect(hotkeyProblem("trackerCapture", "ctrl+num10", map)).toMatch(/"num10"/);
  });

  it("refuses mouseleft and mouseright with or without modifiers", () => {
    expect(hotkeyProblem("trackerCapture", "mouseleft", map)).toMatch(/normal clicking/);
    expect(hotkeyProblem("trackerCapture", "mouseright", map)).toMatch(/normal clicking/);
    expect(hotkeyProblem("trackerCapture", "ctrl+mouseleft", map)).toMatch(/normal clicking/);
    expect(hotkeyProblem("trackerCapture", "shift+mouseright", map)).toMatch(/normal clicking/);
  });

  it("refuses other mouse names, naming the token", () => {
    expect(hotkeyProblem("trackerCapture", "mouse3", map)).toMatch(/"mouse3"/);
    expect(hotkeyProblem("trackerCapture", "ctrl+mouse6", map)).toMatch(/"mouse6"/);
    expect(hotkeyProblem("trackerCapture", "mouse", map)).toMatch(/"mouse"/);
    expect(hotkeyProblem("trackerCapture", "mousewheel", map)).toMatch(/"mousewheel"/);
  });

  it("takes exactly one key or mouse button", () => {
    expect(hotkeyProblem("trackerCapture", "mouse4+a", map)).toMatch(/one key/);
    expect(hotkeyProblem("trackerCapture", "ctrl+f13+mouse4", map)).toMatch(/one key/);
    expect(hotkeyProblem("trackerCapture", "ctrl+alt", map)).toMatch(/only modifiers/);
    expect(hotkeyProblem("trackerCapture", "ctrl+shift", map)).toMatch(/only modifiers/);
  });

  it("refuses a repeated modifier and unknown tokens, naming them", () => {
    expect(hotkeyProblem("trackerCapture", "ctrl+ctrl+f13", map)).toMatch(/once/);
    expect(hotkeyProblem("trackerCapture", "foo+f13", map)).toMatch(/"foo"/);
    expect(hotkeyProblem("trackerCapture", "ctrl++a", map)).toMatch(/Unknown key/);
    expect(hotkeyProblem("trackerCapture", "ctrl+enter", map)).toMatch(/"enter"/);
  });

  it("accepts win as a tracker modifier", () => {
    expect(hotkeyProblem("trackerCapture", "win+alt+s", map)).toBeNull();
  });

  it("leaves the other scopes unchanged", () => {
    expect(hotkeyProblem("toggleAssistant", "mouse4", map)).toMatch(/Add Ctrl/);
    expect(hotkeyProblem("toggleAssistant", "f13", map)).toBeNull();
    expect(hotkeyProblem("toggleAssistant", "ctrl+alt+mouse4", map)).toMatch(/AltGr/);
  });

  it("judges a combo the same whatever order its tokens were typed in", () => {
    expect(hotkeyProblem("trackerCapture", "a+shift", map)).toMatch(/capitals/);
    expect(hotkeyProblem("trackerCapture", "shift+a", map)).toMatch(/capitals/);
    expect(hotkeyProblem("trackerCapture", "s+ctrl+alt", map)).toMatch(/AltGr/);
    expect(hotkeyProblem("trackerCapture", "ctrl+alt+s", map)).toMatch(/AltGr/);
    expect(hotkeyProblem("trackerCapture", "f13+alt", map)).toBeNull();
    expect(hotkeyProblem("trackerCapture", "mouse4+ctrl", map)).toBeNull();
  });

  it("lets the tracker take bare F13-F24 but not bare F1-F12", () => {
    expect(hotkeyProblem("trackerCapture", "f13", map)).toBeNull();
    expect(hotkeyProblem("trackerCapture", "f24", map)).toBeNull();
    expect(hotkeyProblem("trackerCapture", "f5", map)).toMatch(/Add Ctrl/);
  });

  it("refuses a combo another action already has", () => {
    expect(hotkeyProblem("toggleAssistant", "ctrl+shift+k", map)).toBe('Already used by "Quick Capture".');
    expect(hotkeyProblem("quickCapture", "ctrl+shift+k", map)).toBeNull();
  });
});
