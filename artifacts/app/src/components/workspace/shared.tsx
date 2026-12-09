import type { ReactNode } from "react";
import { setRemembered } from "@/components/archive/remembered";

/** Open another part of the app (Index listens): a module, or a Settings tab. */
export function openModule(module: string, tab?: string) {
  window.dispatchEvent(new CustomEvent("lov:navigate-module", { detail: { module, tab } }));
}

export const openAgentSettings = () => openModule("settings", "agents");

/** The Archive Library, searching for this note's title (there is no link to one note yet). */
export function openArchiveNote(title: string) {
  setRemembered("archive.subView", "library");
  setRemembered("library.search", title);
  openModule("archive");
}

/** A designed empty state: what will appear here, and the one step that makes it appear. */
export function EmptyState({ icon, title, children, action }: { icon: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-6 text-center">
      <span className="text-3xl opacity-80" aria-hidden>{icon}</span>
      <p className="text-sm font-semibold text-foreground/90">{title}</p>
      {children && <div className="max-w-sm text-xs leading-relaxed text-muted-foreground">{children}</div>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

/** The "connect an agent" step that most empty states end with. */
export function ConnectAgentButton({ label = "Connect an agent" }: { label?: string }) {
  return (
    <button
      onClick={openAgentSettings}
      className="rounded-xl bg-primary/15 px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/25"
    >
      {label} · Settings → Agents (MCP)
    </button>
  );
}

export function IconButton({ label, onClick, active, children, disabled }: { label: string; onClick: () => void; active?: boolean; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`grid h-7 w-7 place-items-center rounded-full transition-colors disabled:opacity-40 ${
        active ? "bg-primary/20 text-primary" : "text-muted-foreground hover:bg-white/10 hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

export function AgentBadge({ name }: { name: string }) {
  return (
    <span className="inline-flex max-w-[10rem] items-center truncate rounded-full bg-white/5 px-2 py-0.5 text-[10.5px] font-semibold capitalize text-muted-foreground">
      {name}
    </span>
  );
}
