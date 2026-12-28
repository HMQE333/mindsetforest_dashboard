import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { TYPE_INFO, TYPE_TAGS } from "@app/archive-tags";
import { DATE_PRESETS } from "@app/date-filter";
import { HUES, HUE_SWATCH } from "@app/image-palette";
import { NO_FILTERS, type Filters } from "../core/find";

type Set = (f: Partial<Filters>) => void;
const SORTS = { newest: "Newest first", oldest: "Oldest first", az: "A to Z" } as const;
const KIND_LABELS: Record<string, string> = { picture: "Pictures", colour: "Colours", quote: "Quotes", video: "Videos", link: "Links", file: "Files", note: "Notes" };

function Menu({ label, on, children }: { label: string; on: boolean; children: ReactNode }) {
  const [open, set] = useState(false), ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) set(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); set(false); ref.current?.querySelector("button")?.focus(); } };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc, true); };
  }, [open]);
  return <div className="menu" ref={ref}><button className={on ? "on" : ""} aria-expanded={open} onClick={() => set(!open)}>{label}</button>{open && <div className="drop">{children}</div>}</div>;
}
const Row = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) => <button className={`row${on ? " on" : ""}`} aria-pressed={on} onClick={onClick}>{children}</button>;

export function WhoseTags({ f, set }: { f: Filters; set: Set }) {
  return (
    <div className="whose" role="group" aria-label="Whose tags count">
      <button aria-pressed={f.tagsFrom === "mine"} onClick={() => set({ tagsFrom: "mine" })}>My tags</button>
      <button aria-pressed={f.tagsFrom === "all"} onClick={() => set({ tagsFrom: "all" })}>+ AI tags</button>
    </div>
  );
}

export function FilterLine({ f, set, areas, hues, anySmart }: { f: Filters; set: Set; areas: string[]; hues: string[]; anySmart: boolean }) {
  const more: [keyof Filters, string][] = [["starred", "Starred only"], ["untagged", "Without a tag"], ["hideBareLinks", "Hide saved links"], ["hideLinks", "Hide everything with a link"], ...(anySmart ? [["smart", "Smart notes only"] as [keyof Filters, string]] : []), ["insidePictures", "Search inside pictures"], ["exact", "Exact words only"]];
  return (
    <div className="filters" role="group" aria-label="Filters">
      <WhoseTags f={f} set={set} />
      <Menu label="Kind" on={!!f.kind}>{Object.entries(KIND_LABELS).map(([k, l]) => <Row key={k} on={f.kind === k} onClick={() => set({ kind: f.kind === k ? null : k })}>{l}</Row>)}</Menu>
      <Menu label="Type" on={!!f.type}>{TYPE_TAGS.map((t) => <Row key={t} on={f.type === t} onClick={() => set({ type: f.type === t ? null : t })}>{TYPE_INFO[t].label}</Row>)}<Row on={f.type === "none"} onClick={() => set({ type: f.type === "none" ? null : "none" })}>No type</Row></Menu>
      {hues.length > 0 && <Menu label="Colour" on={f.hues.length > 0}><div className="hues">{HUES.filter((h) => hues.includes(h)).map((h) => <button key={h} title={h} aria-label={h} aria-pressed={f.hues.includes(h)} style={{ background: HUE_SWATCH[h] }} onClick={() => set({ hues: f.hues.includes(h) ? f.hues.filter((x) => x !== h) : [...f.hues, h] })} />)}</div></Menu>}
      <Menu label="When" on={f.when.preset !== "all"}>
        {DATE_PRESETS.map((d) => <Row key={d.id} on={f.when.preset === d.id} onClick={() => set({ when: { preset: d.id } })}>{d.label}</Row>)}
        <div className="dates"><input type="date" aria-label="From" value={f.when.from ?? ""} onChange={(e) => set({ when: { ...f.when, preset: "custom", from: e.target.value || undefined } })} /><input type="date" aria-label="To" value={f.when.to ?? ""} onChange={(e) => set({ when: { ...f.when, preset: "custom", to: e.target.value || undefined } })} /></div>
      </Menu>
      {areas.length > 0 && <Menu label="Area" on={!!f.pillar}>{areas.map((a) => <Row key={a} on={f.pillar === a} onClick={() => set({ pillar: f.pillar === a ? null : a })}>{areaName(a)}</Row>)}</Menu>}
      <Menu label="Sort" on={f.sort !== "newest"}>{(Object.keys(SORTS) as (keyof typeof SORTS)[]).map((s) => <Row key={s} on={f.sort === s} onClick={() => set({ sort: s })}>{SORTS[s]}</Row>)}</Menu>
      <Menu label="More" on={more.some(([k]) => f[k] !== NO_FILTERS[k])}>{more.map(([k, l]) => <Row key={k} on={!!f[k]} onClick={() => set({ [k]: !f[k] })}>{l}</Row>)}</Menu>
    </div>
  );
}
export const areaName = (id: string) => id.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());

/** What is on, each taken off with one click. Shown even when the filters are folded away: nothing filters in secret. */
export function Active({ f, set }: { f: Filters; set: Set }) {
  const on: [string, Partial<Filters>][] = [
    ...f.tags.map((t): [string, Partial<Filters>] => [`#${t}`, { tags: f.tags.filter((x) => x !== t) }]),
    ...f.hues.map((h): [string, Partial<Filters>] => [h, { hues: f.hues.filter((x) => x !== h) }]),
  ];
  if (f.tagsFrom === "all") on.push(["with AI tags", { tagsFrom: "mine" }]);
  if (f.kind) on.push([KIND_LABELS[f.kind], { kind: null }]);
  if (f.type) on.push([f.type === "none" ? "no type" : TYPE_INFO[f.type].label, { type: null }]);
  if (f.pillar) on.push([areaName(f.pillar), { pillar: null }]);
  if (f.when.preset !== "all") on.push([f.when.preset === "custom" ? [f.when.from, f.when.to].filter(Boolean).join(" – ") || "dates" : DATE_PRESETS.find((d) => d.id === f.when.preset)!.label, { when: { preset: "all" } }]);
  if (f.sort !== "newest") on.push([SORTS[f.sort], { sort: "newest" }]);
  for (const [k, l] of [["starred", "starred"], ["untagged", "without a tag"], ["smart", "smart notes"], ["hideBareLinks", "no saved links"], ["hideLinks", "nothing with a link"], ["exact", "exact words"]] as const) if (f[k]) on.push([l, { [k]: false }]);
  if (!f.insidePictures) on.push(["not inside pictures", { insidePictures: true }]);
  if (!on.length) return null;
  return <div className="active">{on.map(([l, off]) => <button key={l} onClick={() => set(off)} aria-label={`Remove filter ${l}`}>{l}<X /></button>)}{on.length > 1 && <button className="all" onClick={() => set(NO_FILTERS)}>Clear all</button>}</div>;
}
