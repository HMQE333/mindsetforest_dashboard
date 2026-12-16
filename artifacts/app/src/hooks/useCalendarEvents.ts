import { useRef, useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { CALENDAR_EVENTS_CHANGED_EVENT, onAppEvent } from "@/lib/app-events";
import { format, startOfWeek, endOfWeek, startOfMonth, endOfMonth, addMonths, subMonths } from "date-fns";

export interface CalendarEvent {
  id: string;
  user_id: string;
  title: string;
  date: string;
  color: string;
  tag: string;
  notes: string;
  created_at: string;
  start_minute?: number | null;
  end_minute?: number | null;
}

export type CalendarEventInsert = Omit<CalendarEvent, "id" | "user_id" | "created_at">;

export function useCalendarEvents() {
  const { user } = useAuth();
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentMonth, setCurrentMonth] = useState(new Date());

  const seq = useRef(0);
  const month = useRef(currentMonth);
  month.current = currentMonth;
  const fetchEvents = useCallback(async () => {
    if (!user) return;
    const request = ++seq.current;
    setLoading(true);
    const start = format(startOfWeek(startOfMonth(month.current), { weekStartsOn: 1 }), "yyyy-MM-dd");
    const end = format(endOfWeek(endOfMonth(month.current), { weekStartsOn: 1 }), "yyyy-MM-dd");

    const { data, error } = await supabase
      .from("calendar_events")
      .select("*")
      .gte("date", start)
      .lte("date", end)
      .order("date");

    if (request !== seq.current) return;
    if (error) {
      console.error(error);
      toast.error("Failed to load events");
    } else {
      setEvents((data as CalendarEvent[]) || []);
    }
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    fetchEvents();
    return () => { seq.current++; };
  }, [fetchEvents, currentMonth]);

  const addEvent = async (evt: CalendarEventInsert) => {
    if (!user) return;
    const { error } = await supabase.from("calendar_events").insert({ ...evt, user_id: user.id });
    if (error) {
      toast.error("Failed to add event");
      return false;
    }
    toast.success("Event added");
    fetchEvents();
    return true;
  };

  const updateEvent = async (id: string, evt: Partial<CalendarEventInsert>) => {
    if (!user) return;
    const { error } = await supabase.from("calendar_events").update(evt).eq("id", id);
    if (error) {
      toast.error("Failed to update event");
      return false;
    }
    toast.success("Event updated");
    fetchEvents();
    return true;
  };

  const deleteEvent = async (id: string) => {
    if (!user) return;
    const { error } = await supabase.from("calendar_events").delete().eq("id", id);
    if (error) {
      toast.error("Failed to delete event");
      return false;
    }
    toast.success("Event deleted");
    fetchEvents();
    return true;
  };

  const nextMonth = () => setCurrentMonth(prev => addMonths(prev, 1));
  const prevMonth = () => setCurrentMonth(prev => subMonths(prev, 1));

  useEffect(() => onAppEvent(CALENDAR_EVENTS_CHANGED_EVENT, () => { void fetchEvents(); }), [fetchEvents]);

  return { events, loading, currentMonth, setCurrentMonth, nextMonth, prevMonth, addEvent, updateEvent, deleteEvent };
}
