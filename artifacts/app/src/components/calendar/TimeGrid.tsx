import { useEffect, useRef, useState } from "react";
import { addDays, format, isToday, startOfWeek } from "date-fns";
import type { CalendarEvent } from "@/hooks/useCalendarEvents";
import { clock, positionBlocks } from "@/lib/time-blocks";

interface Props {
  anchor: Date;
  events: CalendarEvent[];
  edit: (event: CalendarEvent) => void;
  create: (date: string, start: number, end: number) => void;
  move: (id: string, date: string, start: number, end: number) => void;
}

const hours = Array.from({ length: 24 }, (_, i) => i);
const snap = (y: number) => Math.round(y / 18) * 15;
type Gesture = { date: string; origin: number; event?: CalendarEvent; resize?: boolean; offset: number };

export default function TimeGrid({ anchor, events, edit, create, move }: Props) {
  const monday = startOfWeek(anchor, { weekStartsOn: 1 });
  const scroll = useRef<HTMLDivElement>(null);
  const drag = useRef<Gesture | null>(null);
  const [preview, setPreview] = useState<{ date: string; start: number; end: number } | null>(null);
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 7 * 72;
    const t = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(t);
  }, []);
  const clear = () => { drag.current = null; setPreview(null); };
  function range(e: React.DragEvent<HTMLDivElement>, date: string) {
    const g = drag.current;
    if (!g) return;
    const minute = snap(e.clientY - e.currentTarget.getBoundingClientRect().top);
    if (g.resize) return { date: g.date, start: g.origin, end: Math.min(1440, Math.max(g.origin + 15, minute)) };
    if (g.event) {
      const length = g.event.end_minute! - g.origin;
      const start = Math.max(0, Math.min(1440 - length, minute - g.offset));
      return { date, start, end: start + length };
    }
    return { date: g.date, start: Math.max(0, Math.min(g.origin, minute)), end: Math.min(1440, Math.max(g.origin + 15, minute)) };
  }
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  return <>
    <p className="text-xs text-muted-foreground">Select a time or drag to plan. Drag a block to move it, or its bottom edge to resize. Select a block to edit.</p>
    <div ref={scroll} className="max-h-[68vh] overflow-auto rounded-2xl border border-white/10 bg-card/60">
      <div className="grid min-w-[860px] grid-cols-[56px_repeat(7,minmax(0,1fr))] text-xs">
        <div className="sticky top-0 z-30 bg-card" />
        {days.map(day => {
          const key = format(day, "yyyy-MM-dd");
          return <div key={key} className="sticky top-0 z-30 border-l border-white/10 bg-card p-2">
            <div className={isToday(day) ? "font-bold text-purple-300" : "font-semibold"}>{format(day,"EEE d")}</div>
            {events.filter(e => e.date === key && e.start_minute == null).map(e => <button key={e.id} onClick={() => edit(e)} className="mt-1 block w-full truncate rounded bg-white/10 p-1 text-left" title={e.title}>{e.title}</button>)}
          </div>;
        })}
        <div className="text-center tabular-nums text-muted-foreground">{hours.map(h => <div key={h} className="h-[72px]">{clock(h * 60)}</div>)}</div>
        {days.map(day => {
          const date = format(day, "yyyy-MM-dd");
          return <div key={date} className="relative border-l border-white/10"
            onDragOver={e => { const r = range(e, date); if (r) { e.preventDefault(); setPreview(r); } }}
            onDrop={e => {
              const r = range(e, date), event = drag.current?.event;
              clear();
              if (!r) return;
              e.preventDefault();
              if (event) move(event.id, r.date, r.start, r.end);
              else create(r.date, r.start, r.end);
            }}>
            {hours.map(h => <div key={h} className="h-[72px]">
              {[0, 30].map(m => {
                const start = h * 60 + m;
                return <button key={m} draggable aria-label={date + " " + clock(start)} className="block h-9 w-full border-t border-white/[0.05] first:border-white/10 hover:bg-purple-500/15 focus:bg-purple-500/20"
                  onClick={() => create(date, start, Math.min(1440, start + 60))}
                  onDragStart={e => { e.dataTransfer.setData("text/plain", "block"); drag.current = { date, origin: start, offset: 0 }; }} onDragEnd={clear} />;
              })}
            </div>)}
            {positionBlocks(events.filter(e => e.date === date)).map(({event, start, end, lane, count}) =>
              <div key={event.id} className="absolute z-10 rounded-md border-l-[3px] bg-card"
                style={{ top: start * 1.2, height: (end - start) * 1.2, left: lane * 100 / count + "%", width: 100 / count + "%", borderColor: event.color }}>
                <button draggable onClick={() => edit(event)} title={clock(start) + "–" + clock(end) + " " + event.title}
                  onDragStart={e => { e.dataTransfer.setData("text/plain", event.id); drag.current = { date, event, origin: start, offset: snap(e.clientY - e.currentTarget.getBoundingClientRect().top) }; }}
                  onDragEnd={clear} className="flex h-full w-full cursor-grab flex-col overflow-hidden rounded px-1 text-left text-[11px] leading-4" style={{ backgroundColor: event.color + "30" }}>
                  <strong className="w-full truncate">{event.title}</strong>
                  <span>{clock(start)}–{clock(end)}</span>
                </button>
                <div draggable className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize rounded bg-white/10 hover:bg-white/40"
                  onDragStart={e => { e.dataTransfer.setData("text/plain", event.id); drag.current = { date, event, origin: start, resize: true, offset: 0 }; }} onDragEnd={clear} />
              </div>)}
            {preview?.date === date && <div className="pointer-events-none absolute inset-x-0 z-20 rounded border border-purple-300 bg-purple-800/80 text-white" style={{ top: preview.start * 1.2, height: (preview.end - preview.start) * 1.2 }}>{clock(preview.start)}–{clock(preview.end)}</div>}
            {isToday(day) && <div className="pointer-events-none absolute inset-x-0 z-20 border-t-2 border-rose-400" style={{ top: (now.getHours() * 60 + now.getMinutes()) * 1.2 }} />}
          </div>;
        })}
      </div>
    </div>
  </>;
}
