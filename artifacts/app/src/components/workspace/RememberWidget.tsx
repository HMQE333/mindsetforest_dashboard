import { Check } from "lucide-react";
import { toast } from "sonner";
import { useReminders } from "@/hooks/useReminders";
import { formatWhen, type Reminder } from "@/lib/reminders";
import { EmptyState } from "./shared";

/** Reminders that arrived (and wait to be dismissed) and the next ones coming. Same data as the bell. */
export default function RememberWidget({ compact }: { compact: boolean }) {
  const { due, upcoming, dismiss } = useReminders();
  const rows: { r: Reminder; arrived: boolean }[] = [
    ...due.map((r) => ({ r, arrived: true })),
    ...upcoming.map((r) => ({ r, arrived: false })),
  ].slice(0, compact ? 4 : 8);
  if (!rows.length) {
    return (
      <EmptyState icon="🕊️" title="Nothing to remember">
        Ask the assistant above, e.g. “remind me on Friday at 9 to send the invoice”. Agents with the <b>reminders</b> permission can add them too.
      </EmptyState>
    );
  }
  const done = async (id: string) => {
    if (!(await dismiss(id))) toast.error("Couldn't dismiss the reminder");
  };
  return (
    <ul className="flex flex-col gap-0.5">
      {rows.map(({ r, arrived }) => {
        const soon = !arrived && new Date(r.deliverAt).getTime() - Date.now() < 2 * 86_400_000;
        return (
          <li key={r.id} className="group flex items-start gap-2.5 py-1.5">
            <button onClick={() => void done(r.id)} aria-label="Dismiss reminder" title="Dismiss"
              className="mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border border-white/20 transition-colors hover:border-emerald-400 hover:bg-emerald-400/15">
              <Check className="h-3 w-3 text-emerald-400 opacity-0 group-hover:opacity-100" />
            </button>
            <div className="min-w-0">
              <p className="break-words text-sm leading-snug">{r.message}</p>
              <p className={`text-[11px] ${arrived ? "text-primary" : soon ? "text-amber-300" : "text-muted-foreground"}`}>
                {arrived ? "Now · " : ""}{formatWhen(r.deliverAt)}
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
