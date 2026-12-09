import { useSyncExternalStore } from "react";
import type { AppState } from "@/core/types";
import { fixtures } from "./fixtures";

/**
 * Where state lives. The prototype keeps it in the browser; the next phase
 * swaps this for SQLite shared with the MCP server. The UI only sees `Store`.
 */
export interface Repository {
  load(): AppState | null;
  save(state: AppState): void;
  /** Called when another writer (another tab, later the MCP server) changed the data. */
  watch(onChange: (state: AppState) => void): () => void;
}

const KEY = "mf.pie.state.v1";

export const browserRepository: Repository = {
  load() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? (JSON.parse(raw) as AppState) : null;
    } catch { return null; }
  },
  save(state) {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full or blocked: stay in memory */ }
  },
  watch(onChange) {
    const fn = (e: StorageEvent) => {
      if (e.key === KEY && e.newValue) {
        try { onChange(JSON.parse(e.newValue)); } catch { /* ignore a torn write */ }
      }
    };
    window.addEventListener("storage", fn);
    return () => window.removeEventListener("storage", fn);
  },
};

export const uid = (p = "id") => `${p}-${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;

function createStore(repo: Repository) {
  let state: AppState = repo.load() ?? fixtures();
  const listeners = new Set<() => void>();
  const snapshots = new Map<string, AppState>();

  const emit = () => listeners.forEach((l) => l());
  repo.watch((next) => { state = next; emit(); });

  return {
    get: () => state,
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
    /** Every write goes through here: one audit line, one save, optional undo point. */
    update(actor: string, action: string, target: string, fn: (s: AppState) => AppState, undoable = false): string | undefined {
      const before = state;
      const next = fn(structuredClone(state));
      next.audit = [{ at: new Date().toISOString(), actor, action, target }, ...next.audit].slice(0, 300);
      state = next;
      repo.save(state);
      emit();
      if (!undoable) return undefined;
      const id = uid("undo");
      snapshots.set(id, before);
      return id;
    },
    undo(id: string) {
      const before = snapshots.get(id);
      if (!before) return false;
      // Keep the chat log: undo reverts the data, not the conversation.
      state = { ...before, chat: state.chat.map((m) => (m.undoId === id ? { ...m, undone: true } : m)) };
      snapshots.delete(id);
      repo.save(state);
      emit();
      return true;
    },
    reset() { state = fixtures(); repo.save(state); emit(); },
  };
}

export const store = createStore(browserRepository);

export function useStore<T>(select: (s: AppState) => T): T {
  return useSyncExternalStore(store.subscribe, () => select(store.get()));
}
