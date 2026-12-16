export function clock(n: number) {
  return String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");
}

export function positionBlocks<T extends { start_minute?: number | null; end_minute?: number | null }>(events: T[]) {
  const sorted = events.flatMap(event => event.start_minute == null || event.end_minute == null ? [] :
    [{ event, start: event.start_minute, end: event.end_minute, lane: 0, count: 1 }])
    .sort((a,b) => a.start - b.start || b.end - a.end);
  let group: typeof sorted = [];
  let ends: number[] = [];
  for (const item of sorted) {
    if (ends.every(end => end <= item.start)) { group = []; ends = []; }
    const free = ends.findIndex(end => end <= item.start);
    item.lane = free < 0 ? ends.length : free;
    ends[item.lane] = item.end;
    group.push(item);
    for (const part of group) part.count = ends.length;
  }
  return sorted;
}
