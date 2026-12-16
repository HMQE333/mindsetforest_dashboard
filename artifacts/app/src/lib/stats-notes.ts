import { addDays, todayKey, computeStreak } from "./today";

export const modes = ["sum", "average", "last", "max", "count"] as const;
export type Mode = typeof modes[number];
export type Point = { label: string; unit: string; value: number; mode: Mode };
export type Note = { id: string; day: string; body: string; points: Point[]; revision: number; deleted: boolean; created_at: string };
export type Sample = Point & { day: string; time: string; raw: string; noteId?: string; index?: number };
export type Rules = { revision: number; aliases: Record<string,string>; pins: string[]; goals: Record<string,number> };
export const defaults = (): Rules => ({revision:0,aliases:{},pins:[],goals:{}});
export const clean = (s:string) => s.normalize("NFC").trim().replace(/\s+/g," ");
const fold = (s:string) => clean(s).toLowerCase();
export const key = (p:Point) => JSON.stringify([fold(p.label),fold(p.unit),p.mode]);
export function readKey(k:string): Point {
  const [label,unit,mode] = JSON.parse(k);
  const point={label,unit,mode,value:0};
  if(typeof label!=="string" || typeof unit!=="string" || !modes.includes(mode) || key(point)!==k) throw Error("Invalid metric key");
  return point;
}
export function compatible(a:Point,b:Point) {
  return a.mode === b.mode && fold(a.unit) === fold(b.unit);
}
export function normalize(raw:unknown): Point | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Point;
  if (typeof p.label !== "string" || typeof p.unit !== "string" || !modes.includes(p.mode)
    || !Number.isFinite(p.value) || Math.abs(p.value) > 1e9) return null;
  let label = clean(p.label), unit = clean(p.unit), value = p.value;
  if (!label || label.length > 64 || !unit || unit.length > 20) return null;
  if (p.mode === "count" && value !== 1) return null;
  const u = fold(unit);
  if (/^(h|hr|hrs|hours?|godz\.?|godzin[ayę]?)$/.test(u)) { unit="min"; value*=60; }
  else if (/^(min|mins|minutes?|minut[ayę]?)$/.test(u)) unit="min";
  else if (/^(l|lit(er|re)s?|litr(y|ów)?)$/.test(u)) { unit="ml"; value*=1000; }
  else if (/^(ml|mililitr(y|ów)?)$/.test(u)) unit="ml";
  else if (/^(pages?|stron[ayę]?|str\.?)$/.test(u)) unit="pages";
  else if (/^(reps?|powtórzeni[ae]|powtórzeń|pompek|pompki)$/.test(u)) unit="reps";
  else if (/^(kg|kilograms?|kilogramy|kilogramów)$/.test(u)) unit="kg";
  else if (/^(\/10|1-10|0-10|1–10|0–10)$/.test(u)) unit="/10";
  if (p.mode==="count" && value!==1) return null;
  if (unit==="/10" && (value<0 || value>10 || p.mode==="sum")) return null;
  if (unit==="%" && (value<0 || value>100)) return null;
  if (["pages","reps","min","ml","kg","km","steps"].includes(unit) && value<0) return null;
  if (["pages","reps","steps"].includes(unit) && !Number.isInteger(value)) return null;
  if (Math.abs(value)>1e9) return null;
  if (unit==="pages" && /^(czytanie|przeczytane strony|strony|reading|pages read)$/.test(fold(label))) label="Pages Read";
  if (unit==="reps" && /^(push[ -]?ups?|pompki|pompek)$/.test(fold(label))) label="Push-ups";
  if (unit==="min" && /^(nauka|study|study hours|studying)$/.test(fold(label))) label="Study Hours";
  if (unit==="min" && /^(trening|training|training hours)$/.test(fold(label))) label="Training Hours";
  if (unit==="ml" && /^(woda|water|water intake)$/.test(fold(label))) label="Water";
  if (unit==="/10" && /^(nastrój|mood)$/.test(fold(label))) label="Mood";
  return {label,unit,value,mode:p.mode};
}

export function parseStats(input:Record<string,unknown>, today=todayKey()) {
  const day = input.day === "yesterday" ? addDays(today,-1) : !input.day || input.day === "today" ? today : input.day;
  if (typeof day!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day>today || day<"1900-01-01" || addDays(day,0)!==day) return null;
  if (!Array.isArray(input.points) || !input.points.length || input.points.length>24) return null;
  const points:Point[]=[];
  for (const raw of input.points) {
    const p=normalize(raw);
    if (!p || points.some(other=>key(other)===key(p))) return null;
    points.push(p);
  }
  return {day,points};
}
export function samples(notes:Note[], entries:{metricId:string;value:number;date:string;createdAt:string}[],
                        metrics:{id:string;label:string;unit:string}[]):Sample[] {
  const out:Sample[]=[];
  const byId=new Map(metrics.map(m=>[m.id,m]));
  for (const e of entries) {
    const m=byId.get(e.metricId);
    const p=normalize({label:m?.label || e.metricId,unit:m?.unit || "units",mode:"sum",value:Number(e.value)});
    if (p) out.push({...p,day:e.date,time:e.createdAt,raw:key(p)});
  }
  for(const n of notes) if(!n.deleted) n.points.forEach((point,index)=>{
    const p=normalize(point);
    if(p) out.push({...p,day:n.day,time:n.created_at,raw:key(p),noteId:n.id,index});
  });
  return out;
}
export function group(rows:Sample[], rules:Rules) {
  const groups=new Map<string,Sample[]>();
  for (const row of rows) {
    const id=rules.aliases[row.raw] || row.raw;
    if (!groups.has(id)) groups.set(id,[]);
    groups.get(id)!.push(row);
  }
  return groups;
}
export function merge(r:Rules,from:string,to:string):Rules {
  if (from===to || r.aliases[from] || r.aliases[to] || Object.values(r.aliases).includes(from) ||
      !compatible(readKey(from),readKey(to))) throw Error("Choose two compatible metrics. Unlink nested groups first.");
  return {...r,aliases:{...r.aliases,[from]:to}};
}
export function aggregate(rows:Sample[]):number|null {
  if(!rows.length) return null;
  const mode=rows[0].mode;
  if(mode==="last") return rows.reduce((a,b)=>a.day>b.day || (a.day===b.day && Date.parse(a.time)>Date.parse(b.time))?a:b).value;
  if(mode==="max") return rows.reduce((n,r)=>Math.max(n,r.value),-Infinity);
  if(mode==="count") return rows.length;
  const total=rows.reduce((n,r)=>n+r.value,0);
  return mode==="average"?total/rows.length:total;
}
export function summary(rows:Sample[],days:string[]) {
  const map=new Map<string,Sample[]>();
  for(const r of rows) {
    if(!map.has(r.day)) map.set(r.day,[]);
    map.get(r.day)!.push(r);
  }
  const current=days.flatMap(day=>map.get(day)??[]);
  const values=days.map(day=>aggregate(map.get(day)??[]));
  const streak=computeStreak([...map].filter(([,rs])=>rs.some(x=>x.value>0)).map(([d])=>d),days[days.length-1],0);
  return {total:aggregate(current),values,active:values.filter(v=>v!==null).length,streak,current};
}
export const numberText=(v:number)=>v.toLocaleString(undefined,{maximumFractionDigits:3});
export function amount(v:number|null,u:string) {
  if(v===null) return "—";
  if(u==="min" && v>=60 && Number.isInteger(v)) return Math.floor(v/60)+" h"+(v%60?" "+(v%60)+" min":"");
  if(u==="ml" && v>=1000) return numberText(v/1000)+" L";
  return (u==="/10"?v.toLocaleString(undefined,{maximumFractionDigits:1}):numberText(v))+(u.startsWith("/") || u==="%"?"":" ")+u;
}
export function similar(a:Point,b:Point) {
  const tokens=(s:string)=>fold(s).normalize("NFD").replace(/\p{M}/gu,"").replace(/[^\p{L}\d]+/gu," ").split(" ").filter(t=>t.length>=3);
  return compatible(a,b) && tokens(a.label).some(t=>tokens(b.label).some(x=>x.startsWith(t)||t.startsWith(x)));
}
