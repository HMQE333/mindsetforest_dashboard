import { forwardRef, memo, useMemo, useState } from "react";
import { pl } from "react-day-picker/locale";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, MoreHorizontal, Search, Sparkles, X } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { hitLabel } from "./stream-find";
import { ECHO_COUNTS, type EchoCount } from "@/lib/resurface";

export interface StreamJumpBarProps {
  /** Local days with notes (oldest first): the calendar's dots and its range. */
  days: readonly Date[];
  onPickDay: (d: Date) => void;
  query: string;
  onQuery: (q: string) => void;
  /** Notes matching the query, and which of them is the current one (-1: none yet). */
  count: number;
  current: number;
  /** -1 older (up), +1 newer (down). */
  onStep: (dir: 1 | -1) => void;
  /** Esc, or ✕: the query cleared and the stream back at its newest note. */
  onClose: () => void;
  /** The query handed to the Library, which searches by meaning. */
  onLibrary?: () => void;
  /** "Z archiwum: 0 / 1 / 3": how many old notes show over the composer. */
  echoCount?: EchoCount;
  onEchoCount?: (n: EchoCount) => void;
}

/**
 * The day picker's look, in react-day-picker 9's own class names (ui/calendar.tsx still
 * names version 8's): a month and year dropdown, since a jump is often years back.
 */
const DAY_PICKER_CLASSES = {
  months: "relative flex flex-col",
  month: "space-y-3",
  month_caption: "flex h-8 items-center justify-center",
  caption_label: "inline-flex items-center gap-1 text-sm font-medium capitalize",
  dropdowns: "flex items-center gap-3",
  dropdown_root: "relative inline-flex items-center rounded-md px-1.5 py-0.5 hover:bg-white/[0.06] has-[:focus-visible]:ring-1 has-[:focus-visible]:ring-primary/60",
  dropdown: "absolute inset-0 z-10 w-full cursor-pointer appearance-none opacity-0",
  nav: "pointer-events-none absolute inset-x-0 top-0 z-20 flex h-8 items-center justify-between",
  button_previous: "pointer-events-auto inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-white/10 hover:text-foreground disabled:opacity-30",
  button_next: "pointer-events-auto inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-white/10 hover:text-foreground disabled:opacity-30",
  month_grid: "w-full border-collapse",
  weekdays: "flex",
  weekday: "w-9 text-[0.75rem] font-normal text-muted-foreground",
  weeks: "",
  week: "mt-1 flex w-full",
  day: "relative h-9 w-9 p-0 text-center text-sm",
  day_button: "h-9 w-9 rounded-md transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/60",
  today: "font-semibold text-primary",
  outside: "text-muted-foreground opacity-40",
  disabled: "text-muted-foreground opacity-30",
  hidden: "invisible",
  selected: "",
};

function PickerChevron({ orientation }: { orientation?: "up" | "down" | "left" | "right" }) {
  if (orientation === "left") return <ChevronLeft className="h-4 w-4" />;
  if (orientation === "right") return <ChevronRight className="h-4 w-4" />;
  return <ChevronDown className="h-3.5 w-3.5 opacity-60" />;
}

const iconBtn = "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent";

/**
 * The slim bar over the Strumień: a calendar (dots on the days with notes)
 * that jumps to a day, and a find field that marks matching notes and steps
 * through them with ↑/↓ (Enter: older, Shift+Enter: newer) without hiding the
 * rest. Esc returns to the newest note.
 */
const StreamJumpBar = forwardRef<HTMLInputElement, StreamJumpBarProps>(function StreamJumpBar(
  { days, onPickDay, query, onQuery, count, current, onStep, onClose, onLibrary, echoCount, onEchoCount },
  inputRef,
) {
  const [calendarOpen, setCalendarOpen] = useState(false);
  const first = days[0];
  const last = days[days.length - 1];
  const today = useMemo(() => new Date(), []);
  const searching = query.trim().length > 0;

  return (
    <div className="flex shrink-0 items-center gap-1 border-b border-white/10 bg-background/60 px-2 py-1">
      <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
        <PopoverTrigger asChild>
          <button type="button" className={iconBtn} title="Przejdź do dnia" aria-label="Przejdź do dnia" disabled={!days.length}>
            <CalendarDays className="h-4 w-4" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            locale={pl}
            weekStartsOn={1}
            captionLayout="dropdown"
            defaultMonth={last ?? today}
            startMonth={first ?? today}
            endMonth={today}
            modifiers={{ notes: days as Date[] }}
            modifiersClassNames={{
              notes: "relative after:pointer-events-none after:absolute after:bottom-1 after:left-1/2 after:h-1 after:w-1 after:-translate-x-1/2 after:rounded-full after:bg-primary",
            }}
            classNames={DAY_PICKER_CLASSES}
            components={{ Chevron: PickerChevron }}
            onSelect={(d) => {
              if (!d) return;
              setCalendarOpen(false);
              onPickDay(d);
            }}
            className="p-3"
          />
        </PopoverContent>
      </Popover>

      <label className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 focus-within:bg-white/[0.04]">
        <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" aria-hidden />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); return; }
            if (e.key === "Enter" || e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              onStep(e.key === "ArrowDown" || (e.key === "Enter" && e.shiftKey) ? 1 : -1);
            }
          }}
          placeholder="Znajdź w strumieniu"
          aria-label="Znajdź w strumieniu"
          className="h-7 min-w-0 flex-1 bg-transparent text-[13px] text-foreground placeholder:text-muted-foreground/55 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
        />
      </label>

      {searching && (
        <>
          <span className="shrink-0 px-1 text-[11px] tabular-nums text-muted-foreground" aria-live="polite">{hitLabel(count, current)}</span>
          <button type="button" className={iconBtn} title="Starsze (Enter)" aria-label="Starsze" disabled={!count} onClick={() => onStep(-1)}>
            <ChevronUp className="h-4 w-4" />
          </button>
          <button type="button" className={iconBtn} title="Nowsze (Shift+Enter)" aria-label="Nowsze" disabled={!count} onClick={() => onStep(1)}>
            <ChevronDown className="h-4 w-4" />
          </button>
          {onLibrary && (
            <button
              type="button"
              onClick={onLibrary}
              className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-primary hover:bg-white/[0.06]"
              title="Szukaj znaczeniowo w Bibliotece"
            >
              <Sparkles className="h-3 w-3" aria-hidden />
              <span className="hidden sm:inline">Szukaj znaczeniowo w Bibliotece</span>
              <span className="sm:hidden">Po znaczeniu</span>
            </button>
          )}
          <button type="button" className={iconBtn} title="Zamknij (Esc)" aria-label="Zamknij wyszukiwanie" onClick={onClose}>
            <X className="h-3.5 w-3.5" />
          </button>
        </>
      )}

      {onEchoCount && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={iconBtn} title="Ustawienia strumienia" aria-label="Ustawienia strumienia">
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[180px]">
            <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Z archiwum nad polem wpisu</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={String(echoCount ?? 1)} onValueChange={(v) => onEchoCount(Number(v) as EchoCount)}>
              {ECHO_COUNTS.map((n) => (
                <DropdownMenuRadioItem key={n} value={String(n)} className="text-sm">
                  {n === 0 ? "Wyłączone" : n === 1 ? "1 notatka" : `${n} notatki`}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
});

export default memo(StreamJumpBar);
