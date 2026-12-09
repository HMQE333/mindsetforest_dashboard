/**
 * Workspace is a module added after most accounts saved their module list.
 * Two small rules let it arrive without a migration:
 *
 * - Introduced once: a saved `enabledModules` that predates the module gets it
 *   switched on, and `introducedModules` remembers that it was offered, so a
 *   user who later switches it off keeps it off.
 * - Placed next to its neighbour: a saved `moduleOrder` that predates the
 *   module gets it right after the module it follows by default (Workspace
 *   after Home), not at the end of the tab bar.
 */

/** Modules that are switched on once for accounts whose settings predate them. */
export const INTRODUCED_MODULES = ["workspace"] as const;

export interface ModulePrefs {
  enabledModules: string[];
  introducedModules?: string[];
}

/** Switch on each introduced module not yet offered to this account; mark it offered. Same object when nothing changes. */
export function introduceModules<T extends ModulePrefs>(prefs: T, introduced: readonly string[] = INTRODUCED_MODULES): T {
  const seen = new Set(prefs.introducedModules ?? []);
  const fresh = introduced.filter((id) => !seen.has(id));
  if (!fresh.length) return prefs;
  const enabled = [...prefs.enabledModules];
  for (const id of fresh) if (!enabled.includes(id)) enabled.push(id);
  return { ...prefs, enabledModules: enabled, introducedModules: [...seen, ...fresh] };
}

/**
 * The offered-marker for a write that stores `enabledModules`: such a list is
 * an explicit choice made with every module in view, so each introduced module
 * counts as offered from then on and a module left out of it stays off.
 */
export function offeredModules(introducedModules: readonly string[] | undefined, introduced: readonly string[] = INTRODUCED_MODULES): string[] {
  return Array.from(new Set([...(introducedModules ?? []), ...introduced]));
}

/**
 * A saved order completed with the modules it does not name: each one goes
 * right after its nearest predecessor in the default order that the saved
 * order does contain (or first, when none does). Unknown saved ids are dropped.
 */
export function completeModuleOrder<T extends string>(saved: readonly string[] | undefined, defaults: readonly T[]): T[] {
  const known = new Set<string>(defaults);
  const out = (saved ?? []).filter((id, i, all): id is T => known.has(id) && all.indexOf(id) === i) as T[];
  if (!out.length) return [...defaults];
  defaults.forEach((id, i) => {
    if (out.includes(id)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = out.indexOf(defaults[j]);
      if (k >= 0) { at = k + 1; break; }
    }
    out.splice(at, 0, id);
  });
  return out;
}
