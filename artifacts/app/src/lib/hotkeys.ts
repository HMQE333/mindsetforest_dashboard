/**
 * Keyboard shortcuts with a modifier ("ctrl+shift+k"), set by the user in
 * Settings -> Keybinds. The single-key shortcuts of the Home grid live in
 * hooks/useKeyboardShortcuts.ts; these are the ones that work anywhere,
 * inside the Archive inbox, and on the PC through the desktop tracker.
 *
 * A combo is stored lower-case as "ctrl+alt+shift+key" (in that order), with
 * the key read from KeyboardEvent.code so it does not depend on the keyboard
 * layout: Alt+C is "alt+c" on a Polish keyboard too. "" means not set.
 */

export type HotkeyId =
  | "openInbox"
  | "quickCapture"
  | "toggleAssistant"
  | "goHome"
  | "goPaths"
  | "goArchive"
  | "goLibrary"
  | "inboxSave"
  | "inboxTags"
  | "inboxClean"
  | "inboxPrompt"
  | "trackerCapture";

export type HotkeyMap = Record<HotkeyId, string>;

/** app: anywhere in the app; field: inside the Archive inbox / Quick Capture; tracker: anywhere on the PC. */
export type HotkeyScope = "app" | "field" | "tracker";

export interface HotkeyAction {
  id: HotkeyId;
  label: string;
  scope: HotkeyScope;
}

export const HOTKEY_ACTIONS: HotkeyAction[] = [
  { id: "openInbox", label: "Archive · Open Inbox", scope: "app" },
  { id: "quickCapture", label: "Quick Capture", scope: "app" },
  { id: "toggleAssistant", label: "Open / close the assistant", scope: "app" },
  { id: "goHome", label: "Go to Home", scope: "app" },
  { id: "goPaths", label: "Go to Paths", scope: "app" },
  { id: "goArchive", label: "Go to Archive", scope: "app" },
  { id: "goLibrary", label: "Go to Library", scope: "app" },
  { id: "inboxSave", label: "Save", scope: "field" },
  { id: "inboxTags", label: "AI tags", scope: "field" },
  { id: "inboxClean", label: "AI clean and split", scope: "field" },
  { id: "inboxPrompt", label: "AI by your prompt", scope: "field" },
  { id: "trackerCapture", label: "Save selected text to Archive", scope: "tracker" },
];

export const DEFAULT_HOTKEYS: HotkeyMap = {
  openInbox: "alt+shift+n",
  quickCapture: "ctrl+shift+k",
  toggleAssistant: "",
  goHome: "",
  goPaths: "",
  goArchive: "",
  goLibrary: "",
  inboxSave: "ctrl+enter",
  inboxTags: "alt+t",
  inboxClean: "alt+c",
  inboxPrompt: "alt+p",
  trackerCapture: "alt+shift+s",
};

/** The defaults with the user's own choices on top (unknown ids dropped). */
export function resolveHotkeys(custom?: Partial<Record<string, string>> | null): HotkeyMap {
  const out = { ...DEFAULT_HOTKEYS };
  for (const id of Object.keys(DEFAULT_HOTKEYS) as HotkeyId[]) {
    const v = custom?.[id];
    if (typeof v === "string") out[id] = v;
  }
  return out;
}

/** Only the entries that differ from the defaults, or null when none do. */
export function hotkeyDiffs(map: HotkeyMap): Partial<HotkeyMap> | null {
  const diffs: Partial<HotkeyMap> = {};
  for (const id of Object.keys(DEFAULT_HOTKEYS) as HotkeyId[]) {
    if (map[id] !== DEFAULT_HOTKEYS[id]) diffs[id] = map[id];
  }
  return Object.keys(diffs).length > 0 ? diffs : null;
}

interface KeyLike {
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

function keyName(code: string): string | null {
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1].toLowerCase();
  m = /^(?:Digit|Numpad)(\d)$/.exec(code);
  if (m) return m[1];
  m = /^F([1-9]|1\d|2[0-4])$/.exec(code);
  if (m) return `f${m[1]}`;
  if (code === "Enter" || code === "NumpadEnter") return "enter";
  if (code === "Space") return "space";
  return null;
}

/** The combo a key press makes, or null while only modifiers are held (or for an unsupported key). */
export function comboFromEvent(e: KeyLike): string | null {
  const key = keyName(e.code);
  if (!key) return null;
  const parts: string[] = [];
  // Cmd on a Mac counts as Ctrl, as the app's shortcuts always did.
  if (e.ctrlKey || e.metaKey) parts.push("ctrl");
  if (e.altKey) parts.push("alt");
  if (e.shiftKey) parts.push("shift");
  parts.push(key);
  return parts.join("+");
}

export function matchesHotkey(e: KeyLike, combo: string | undefined): boolean {
  return !!combo && comboFromEvent(e) === combo;
}

export function formatHotkey(combo: string): string {
  if (!combo) return "Not set";
  return combo
    .split("+")
    .map((p) => (p === "ctrl" ? "Ctrl" : p === "alt" ? "Alt" : p === "shift" ? "Shift" : p === "enter" ? "Enter" : p === "space" ? "Space" : p.toUpperCase()))
    .join("+");
}

/** Combos the browser keeps for itself, so a page never sees them. */
const BROWSER_KEEPS = new Set([
  "ctrl+t", "ctrl+w", "ctrl+n", "ctrl+shift+t", "ctrl+shift+n", "ctrl+shift+w", "ctrl+shift+q",
  "ctrl+tab", "ctrl+l", "ctrl+r", "ctrl+shift+r", "ctrl+shift+i", "ctrl+shift+j", "ctrl+shift+delete",
  "f5", "f11", "f12",
]);
/** Shortcuts every app uses; taking one would break copy, paste, save and the like. */
const EVERYWHERE = new Set(["a", "c", "v", "x", "z", "y", "s", "f", "p", "o"].map((k) => `ctrl+${k}`));

/** Modifiers the desktop tracker reads (win is only on the PC side). */
const TRACKER_MODIFIERS = new Set(["alt", "ctrl", "shift", "win"]);
/** Mouse buttons the tracker may capture: back, forward and wheel click. */
const TRACKER_MOUSE = new Set(["mouse4", "mouse5", "mousemiddle"]);
/** Numpad keys (num0-num9 and the operators): a numpad digit types, so they need a modifier. */
const TRACKER_NUMPAD = /^(num[0-9]|numadd|numsub|nummul|numdiv|numdot)$/;
/** F13-F24 are not on normal keyboards, so they may be used bare. */
const TRACKER_HIGH_FKEY = /^f(1[3-9]|2[0-4])$/;

/**
 * The desktop tracker's rules for a capture combo: exactly one key or mouse
 * button, each modifier once, and nothing else. Null when the combo is fine.
 */
function trackerProblem(combo: string): string | null {
  const seen = new Set<string>();
  let keys = 0;
  for (const tok of combo.split("+")) {
    if (TRACKER_MODIFIERS.has(tok)) {
      if (seen.has(tok)) return "Each modifier can appear once.";
      seen.add(tok);
      continue;
    }
    if (tok === "mouseleft" || tok === "mouseright") {
      return `${tok} would block normal clicking. Use mouse4, mouse5 or mousemiddle.`;
    }
    if (tok.startsWith("mouse")) {
      if (!TRACKER_MOUSE.has(tok)) return `Unknown mouse button "${tok}". Use mouse4, mouse5 or mousemiddle.`;
    } else if (!/^[a-z0-9]$/.test(tok) && !/^f([1-9]|1\d|2[0-4])$/.test(tok) && !TRACKER_NUMPAD.test(tok)) {
      return `Unknown key "${tok}". The desktop tracker takes a letter, a digit, F1-F24, numpad keys, mouse4, mouse5 or mousemiddle.`;
    }
    keys++;
  }
  if (keys === 0) return "Add a key or a mouse button, not only modifiers.";
  if (keys > 1) return "Use one key or mouse button, plus modifiers.";
  return null;
}

const MODIFIER_ORDER = ["ctrl", "alt", "shift", "win"];

/**
 * The combo with its modifiers in one fixed order and its key last, so "a+shift"
 * and "shift+a" are the same combo. A combo without exactly one key is returned as is.
 */
function canonicalCombo(combo: string): string {
  const parts = combo.split("+").filter(Boolean);
  const keys = parts.filter((p) => !MODIFIER_ORDER.includes(p));
  if (keys.length !== 1) return combo;
  const mods = MODIFIER_ORDER.filter((m) => parts.includes(m));
  return [...mods, keys[0]].join("+");
}

/**
 * Why a combo cannot be used for this action, or null when it can. "" (not
 * set) is always fine.
 */
export function hotkeyProblem(id: HotkeyId, rawCombo: string, map: HotkeyMap): string | null {
  if (!rawCombo) return null;
  const scope = HOTKEY_ACTIONS.find((a) => a.id === id)?.scope ?? "app";
  // Duplicates and bad tokens are checked in whatever order they were typed.
  if (scope === "tracker") {
    const problem = trackerProblem(rawCombo);
    if (problem) return problem;
  }
  const combo = canonicalCombo(rawCombo);
  const parts = combo.split("+");
  const key = parts[parts.length - 1];
  const mods = new Set(parts.slice(0, -1));
  const isFKey = /^f\d+$/.test(key);
  const tracker = scope === "tracker";

  // A mouse button types nothing, so Ctrl+Alt and Shift are harmless with it.
  const isMouse = tracker && TRACKER_MOUSE.has(key);
  const bareOk = tracker ? isMouse || TRACKER_HIGH_FKEY.test(key) : isFKey && scope === "app";

  if (mods.has("ctrl") && mods.has("alt") && !isMouse) {
    return "Ctrl+Alt is AltGr on a Polish keyboard (ą, ę, ś, ż...). Pick another combination.";
  }
  if (tracker && isMouse && mods.size === 0) {
    return "Mouse buttons need Ctrl, Alt, Shift or Win, so Back, Forward and normal clicks keep working.";
  }
  if (mods.size === 0 && !bareOk) {
    return "Add Ctrl, Alt or Shift, or it would fire while you type.";
  }
  if (mods.size === 1 && mods.has("shift") && !isFKey && !isMouse) {
    return "Shift alone types capitals. Add Ctrl or Alt.";
  }
  if (BROWSER_KEEPS.has(combo)) return "The browser keeps this one for itself.";
  if (EVERYWHERE.has(combo)) return "Every app uses this one (copy, paste, save...).";
  const other = HOTKEY_ACTIONS.find((a) => a.id !== id && !!map[a.id] && canonicalCombo(map[a.id]) === combo);
  if (other) return `Already used by "${other.label}".`;
  return null;
}
