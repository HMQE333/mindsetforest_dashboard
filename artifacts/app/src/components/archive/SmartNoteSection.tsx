import { useEffect, useState, type KeyboardEvent } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  SMART_CONTEXTS,
  SMART_FREQUENCIES,
  SMART_INSTRUCTION_MAX,
  SMART_PURPOSE_MAX,
  SMART_UPDATE_MODES,
  type SmartDraft,
} from "@/lib/smart-note";

const MODE_LABELS: Record<SmartDraft["mode"], string> = { manual: "Manual", scheduled: "Scheduled", "on-change": "When sources change" };
const FREQ_LABELS: Record<SmartDraft["frequency"], string> = { daily: "Daily", weekly: "Weekly" };
const CONTEXT_LABELS: Record<SmartDraft["context"], string> = { always: "Always", related: "When related", never: "Never" };

const FIELD = "bg-background/50 border-white/10 text-xs";
const stop = (e: KeyboardEvent) => e.stopPropagation();

/** One row of choices, drawn like the dialog's pillar chips. */
function Choice<T extends string>({ label, options, labels, value, onChange }: { label: string; options: readonly T[]; labels: Record<T, string>; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mr-0.5">{label}</span>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          aria-pressed={value === o}
          onClick={() => onChange(o)}
          className={`text-[11px] px-2.5 py-0.5 rounded-full font-semibold transition-colors ${value === o ? "gradient-purple text-primary-foreground" : "bg-muted/40 text-muted-foreground hover:text-foreground"}`}
        >
          {labels[o]}
        </button>
      ))}
    </div>
  );
}

/**
 * The edit dialog's "Smart note" section: a switch that makes the note a smart
 * note, and what it is for and what AI should do with it. Only he writes
 * these; agents read them (lib/smart-note.ts).
 */
export default function SmartNoteSection({ value, onChange }: { value: SmartDraft; onChange: (next: SmartDraft) => void }) {
  const [open, setOpen] = useState(value.on);
  // A smart note opens with its section unfolded (the draft arrives just after the dialog opens).
  useEffect(() => { if (value.on) setOpen(true); }, [value.on]);
  const set = <K extends keyof SmartDraft>(key: K, v: SmartDraft[K]) => onChange({ ...value, [key]: v });

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="text-[11px] text-muted-foreground hover:text-foreground font-semibold transition-colors flex items-center gap-1">
        ✦ Smart note{value.on && <span className="text-violet-300"> · on</span>} {open ? "▾" : "▸"}
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2 space-y-2.5 rounded-xl border border-white/10 bg-background/30 p-2.5">
        <label className="flex items-center justify-between gap-3 text-xs font-semibold">
          <span>Make this a smart note</span>
          <Switch checked={value.on} onCheckedChange={(on) => set("on", on)} aria-label="Smart note" />
        </label>
        <p className="text-[10px] text-muted-foreground">Only you write these. Agents and AI read them and never change them.</p>
        {value.on && (
          <>
            <Input value={value.purpose} maxLength={SMART_PURPOSE_MAX} onChange={(e) => set("purpose", e.target.value)} placeholder="Purpose: what this note is for" className={FIELD} onKeyDown={stop} />
            <Textarea value={value.read_instruction} maxLength={SMART_INSTRUCTION_MAX} onChange={(e) => set("read_instruction", e.target.value)} placeholder="When AI reads this note, it should…" className={`${FIELD} min-h-[56px]`} onKeyDown={stop} />
            <Textarea value={value.write_instruction} maxLength={SMART_INSTRUCTION_MAX} onChange={(e) => set("write_instruction", e.target.value)} placeholder="When AI writes into this note, it should…" className={`${FIELD} min-h-[56px]`} onKeyDown={stop} />
            <div className="flex gap-2">
              <Input value={value.tags} onChange={(e) => set("tags", e.target.value)} placeholder="Source tags (comma separated)" className={`${FIELD} flex-1`} onKeyDown={stop} />
              <Input value={value.period_days} onChange={(e) => set("period_days", e.target.value.replace(/[^\d]/g, ""))} placeholder="Days" inputMode="numeric" title="Only sources from the last N days (empty: no limit)" className={`${FIELD} w-20`} onKeyDown={stop} />
            </div>
            <Choice label="Update" options={SMART_UPDATE_MODES} labels={MODE_LABELS} value={value.mode} onChange={(v) => set("mode", v)} />
            {value.mode === "scheduled" && (
              <Choice label="Every" options={SMART_FREQUENCIES} labels={FREQ_LABELS} value={value.frequency} onChange={(v) => set("frequency", v)} />
            )}
            <Choice label="In AI context" options={SMART_CONTEXTS} labels={CONTEXT_LABELS} value={value.context} onChange={(v) => set("context", v)} />
          </>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
