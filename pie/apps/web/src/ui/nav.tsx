import { createContext, useContext, useState, type ReactNode } from "react";

/** One overlay at a time over Home: detail views open as sheets, Home stays put. */
export type Sheet =
  | { kind: "course"; id: string }
  | { kind: "project"; id: string }
  | { kind: "note"; id: string }
  | { kind: "notes"; tag?: string }
  | { kind: "context" }
  | { kind: "feed" }
  | { kind: "today" }
  | { kind: "remember" }
  | { kind: "widget"; id: string }
  | { kind: "add-widget" }
  | { kind: "chat" }
  | { kind: "tags" };

interface Nav { sheet: Sheet | null; open: (s: Sheet) => void; close: () => void; editing: boolean; setEditing: (v: boolean) => void }
const Ctx = createContext<Nav | null>(null);

export function NavProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<Sheet[]>([]);
  const [editing, setEditing] = useState(false);
  const value: Nav = {
    sheet: stack[stack.length - 1] ?? null,
    open: (s) => setStack((st) => [...st, s]),
    close: () => setStack((st) => st.slice(0, -1)),
    editing, setEditing,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useNav = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error("useNav outside NavProvider");
  return v;
};
