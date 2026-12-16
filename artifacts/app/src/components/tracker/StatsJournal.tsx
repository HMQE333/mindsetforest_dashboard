import { useState, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useAssistant } from "@/hooks/useAssistant";
import type { TrackerEntry } from "@/hooks/useTrackerEntries";
import { todayKey, lastNDays, addDays } from "@/lib/today";
import { readStats, saveRules, updateNote, changed } from "@/lib/stats-api";
import { defaults, compatible, similar, readKey, group, samples, summary, amount, aggregate, merge, modes, key, normalize,
  type Note, type Sample, type Rules } from "@/lib/stats-notes";
import "./stats-journal.css";

type Props={uid:string;entries:TrackerEntry[];metrics:{id:string;unit:string;label:string}[];children:ReactNode};
const tabs=["Overview","Journal","Organize","Classic"] as const;
type Tab=typeof tabs[number];
const title=(id:string)=>readKey(id).label.replace(/^./,x=>x.toUpperCase());
const label=(id:string)=>title(id)+" · "+readKey(id).unit+" · "+readKey(id).mode;
const describe=(rows:Sample[],id:string)=>amount(aggregate(rows),readKey(id).unit);

export default function StatsJournal({uid,entries,metrics,children}:Props) {
  const {openPanel}=useAssistant();
  const [tab,setTab]=useState<Tab>("Overview");
  const [data,setData]=useState<{notes:Note[];rules:Rules}|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [today,setToday]=useState(todayKey);
  const [span,setSpan]=useState(7);
  const [offset,setOffset]=useState(0);
  const [filter,setFilter]=useState("");
  const [trash,setTrash]=useState(false);
  const [limit,setLimit]=useState(30);
  const [edit,setEdit]=useState<(Sample & {version:number})|null>(null);
  const [source,setSource]=useState("");
  const [target,setTarget]=useState("");
  const [all,setAll]=useState(false);
  const [undo,setUndo]=useState<Note|null>(null);
  const ticket=useRef(0);
  const lock=useRef(false);
  async function reload() {
    const current=++ticket.current;
    try {
      const result=await readStats(uid);
      if(ticket.current===current) {setData(result);setError("");}
    } catch { if(ticket.current===current) setError("Journal unavailable. Check your connection or Stats migration."); }
  }
  useEffect(()=>{
    const refresh=()=>{setToday(todayKey());void reload();};
    refresh();
    const onChanged=()=>{if(!lock.current) refresh();};
    window.addEventListener(changed,onChanged);
    window.addEventListener("focus",refresh);
    const timer=setInterval(()=>setToday(todayKey()),60000);
    return ()=>{ticket.current++;clearInterval(timer);window.removeEventListener(changed,onChanged);window.removeEventListener("focus",refresh);};
  },[uid]);
  const rules=data?.rules??defaults();
  const notes=data?.notes??[];
  const rows=useMemo(()=>samples(notes,entries,metrics),[notes,entries,metrics]);
  const groups=useMemo(()=>group(rows,rules),[rows,rules]);
  const days=lastNDays(span,addDays(today,-offset*span));
  const previous=lastNDays(span,addDays(days[0],-1));
  const ids=[...groups.keys()].sort((a,b)=>Number(rules.pins.includes(b))-Number(rules.pins.includes(a)) || title(a).localeCompare(title(b)));
  const cards=ids.map(id=>({id,...summary(groups.get(id)!,days)})).filter(c=>c.active || rules.pins.includes(c.id));
  const byId=new Map(notes.map(n=>[n.id,n]));
  const journal=(filter?groups.get(filter)??[]:rows).filter(r=>days.includes(r.day)).sort((a,b)=>b.day.localeCompare(a.day)||b.time.localeCompare(a.time));
  const journalItems=new Map<string,Sample[]>();
  journal.forEach((r,i)=>{
    const id=r.noteId??"classic-"+i;
    if(!journalItems.has(id)) journalItems.set(id,[]);
    journalItems.get(id)!.push(r);
  });
  const reset=()=>{setSource("");setTarget("");setEdit(null);setAll(false);};
  function show(next:Tab,id="") {
    reset();setTab(next);setLimit(30);setTrash(false);setFilter(id);setMessage("");
  }
  async function write(fn:()=>Promise<void>,msg:string,original?:Note) {
    if(lock.current) return;
    lock.current=true;setBusy(true);setMessage("");
    try {
      await fn();
      setUndo(original?{...original,revision:original.revision+1}:null);
      reset();setMessage(msg);
      await reload();
    } catch(e) {setMessage(e instanceof Error?e.message:"Save failed");await reload(); }
    finally {lock.current=false;setBusy(false);}
  }
  const change=(next:Rules,msg:string)=>write(()=>saveRules(uid,next),msg);
  const modify=(n:Note,next:Note,msg:string)=>write(()=>updateNote(uid,next),msg,n);
  const selected=edit?.noteId?byId.get(edit.noteId):undefined;
  useEffect(()=>{
    if(edit && (!selected || selected.revision!==edit.version)) reset();
  },[selected,edit]);
  const from=source?readKey(source):null;
  const nested=Object.values(rules.aliases).includes(source);
  const options=from?ids.filter(id=>id!==source && compatible(from,readKey(id)))
    .sort((a,b)=>Number(similar(from,readKey(b)))-Number(similar(from,readKey(a)))):[];
  const global=!edit || all;
  const moving=global?groups.get(source)??[]:edit?[edit]:[];
  const dest=groups.get(target)??[];
  const sameDays=new Set(dest.map(x=>x.day));
  const overlap=moving.filter(x=>sameDays.has(x.day)).length;
  const duplicate=edit && selected && selected.points.some((p,i)=>i!==edit.index && key(p)===target);
  const blocked=!options.includes(target) || !moving.length || (global?nested:duplicate);
  const chooser=from && <div className="sj-chooser">
    <strong>Assign {title(source)}</strong>
    {edit && <div className="sj-row">
      <button aria-pressed={!all} onClick={()=>setAll(false)}>Only this measurement</button>
      <button disabled={nested} aria-pressed={all} onClick={()=>setAll(true)}>All past & future</button>
    </div>}
    {nested && <small>Unlink incoming names in Organize before merging the entire group.</small>}
    {options.length===0?<small>No other {from.unit} metric using {from.mode} yet.</small>:<>
      <div className="sj-row">{options.slice(0,5).map(id=><button key={id} aria-pressed={target===id} onClick={()=>setTarget(id)}>{title(id)}</button>)}</div>
      {options.length>5 && <select aria-label="Destination" value={target} onChange={e=>setTarget(e.target.value)}>
        <option value="">All compatible metrics</option>{options.map(id=><option key={id} value={id}>{label(id)}</option>)}
      </select>}
      {target && <div className="sj-preview">
        <small>All dates · {dest.length} existing + {moving.length} incoming · {from.mode}</small>
        <strong>{title(target)} · {describe(dest,target)} → {describe([...dest,...moving],target)}</strong>
        {!!overlap && <p>{overlap} incoming measurements share a date with this group. Both records will count.</p>}
        {duplicate && !global && <p>Already in this note. Choose another destination.</p>}
        {global && <small>Also redirects future entries. Original names, goals and pins are preserved for unlinking. The destination goal applies.</small>}
        <button className="sj-primary" disabled={!!blocked||busy} onClick={()=>{
          if(global) void change(merge(rules,source,target),"Linked · Undo anytime in Organize");
          else if(selected && edit) {
            const points=selected.points.map((p,i)=>i===edit.index?{...readKey(target),value:p.value}:p);
            void modify(selected,{...selected,points},"Reassigned one measurement");
          }
        }}>{global?"Merge all dates":"Move measurement"}</button>
      </div>}
    </>}
    <button onClick={reset}>Cancel</button>
  </div>;
  return <section className="sj">
    <header className="sj-row">
      <nav className="sj-row">{tabs.map(t=><button key={t} aria-pressed={tab===t} onClick={()=>show(t)}>{t}</button>)}</nav>
      <button className="sj-primary" onClick={()=>openPanel()}>✦ Ask assistant</button>
    </header>
    {tab==="Classic"?children:<div className="sj-main">
      {error && <div role="alert">{error} <button onClick={()=>void reload()}>Retry</button></div>}
      {message && <div className="sj-row" role="status">{message}
        {undo && <button disabled={busy} onClick={()=>void write(()=>updateNote(uid,undo),"Undone")}>Undo</button>}
        <button onClick={()=>setMessage("")}>Dismiss</button></div>}
      {!data && !error && <small>Loading measurements…</small>}
      {data && <>
      {tab!=="Organize" && !trash && <div className="sj-row sj-period">
        <div className="sj-row"><button aria-label="Previous period" onClick={()=>{reset();setOffset(offset+1)}}>‹</button>
        <strong>{days[0]}{span>1?" – "+days[span-1]:""}</strong>
        <button aria-label="Next period" disabled={!offset} onClick={()=>{reset();setOffset(offset-1)}}>›</button></div>
        <div className="sj-row">{[1,7,30,90].map(n=><button key={n} aria-pressed={span===n} onClick={()=>{reset();setSpan(n);setOffset(0)}}>{n===1?"1D":n+"D"}</button>)}
        {!!offset && <button onClick={()=>setOffset(0)}>Now</button>}</div>
      </div>}
      {tab==="Overview" && <>
        {!cards.length && <div className="sj-panel"><h3>No measurements in this period</h3><p>Tell your assistant “I studied biology for 45 minutes and read 20 pages.” Review both measurements before saving.</p></div>}
        <div className="sj-grid">{cards.map(({id,total,values,active,streak})=>{
          const p=readKey(id), pinned=rules.pins.includes(id);
          const prev=summary(groups.get(id)!,previous).total;
          const peak=Math.max(0.001,...values.map(v=>Math.abs(v??0)));
          const goal=rules.goals[id];
          return <article className="sj-panel" key={id}>
            <div className="sj-row"><strong>{title(id)}</strong><small>{p.mode}</small>
            <button className="sj-end" aria-pressed={pinned} aria-label={"Pin "+title(id)} onClick={()=>void change({...rules,pins:pinned?rules.pins.filter(x=>x!==id):[...rules.pins,id]},pinned?"Unpinned":"Pinned")}>{pinned?"★":"☆"}</button></div>
            <button className="sj-detail" onClick={()=>show("Journal",id)}>
              <b>{amount(total,p.unit)}</b>
              <small>Previous {span}d · {amount(prev,p.unit)}</small>
              <span className="sj-bars">{values.map((v,i)=><i key={i} title={days[i]+" · "+amount(v,p.unit)} data-state={v===null?"missing":v<0?"negative":"value"} style={{height:Math.max(6,100*Math.abs(v??0)/peak)+"%"}}/>)}</span>
              <small>{active}/{span} active days · {streak}d streak {goal?"· Goal met "+values.filter(x=>x!==null&&x>=goal).length+"d":""}</small>
              <span>View journal →</span>
            </button>
          </article>;
        })}</div>
      </>}
      {tab==="Journal" && <>
        <div className="sj-row">
          {!trash && <select aria-label="Filter by metric" value={filter} onChange={e=>show("Journal",e.target.value)}>
            <option value="">All measurements</option>
            {ids.map(id=><option key={id} value={id}>{label(id)}</option>)}
          </select>}
          <button aria-pressed={trash} onClick={()=>{reset();setTrash(!trash)}}>{trash?"Back to journal":"Trash · all dates"}</button>
        </div>
        {trash?<>
          {!notes.some(n=>n.deleted) && <small>Trash is empty.</small>}
          {notes.filter(n=>n.deleted).map(n=><article key={n.id} className="sj-panel">
            <small>{n.day}</small><p>{n.body}</p>
            <button onClick={()=>void modify(n,{...n,deleted:false},"Restored")}>Restore</button>
          </article>)}
        </>:<>
          {!journalItems.size && <small>No entries in this period.</small>}
          {[...journalItems].slice(0,limit).map(([id,list])=>{
            const n=byId.get(id);
            const opened=n && edit?.noteId===n.id;
            return <article className="sj-panel" key={id}>
              <div className="sj-row"><small>{list[0].day} · {n?"Assistant":"Classic"}</small>
              {n && <button className="sj-end" onClick={()=>void modify(n,{...n,deleted:true},"Moved to trash")}>Trash note</button>}</div>
              {n && <p>{n.body}</p>}
              <div className="sj-row">{list.map(r=>{
                const canonical=rules.aliases[r.raw]??r.raw;
                const text=title(canonical)+" · "+amount(r.value,r.unit);
                return n?<button key={r.index} aria-pressed={!!opened&&edit?.index===r.index} onClick={()=>{
                  reset();setEdit({...r,version:n.revision});setSource(canonical);
                }}>{text} ↗</button>:<span key={r.raw}>{text}</span>;
              })}</div>
              {opened && edit && n && <>
                {chooser}
                <details key={n.revision+"-"+edit.index}><summary>Correct measurement or date</summary>
                  <form className="sj-row" onSubmit={e=>{
                    e.preventDefault();
                    const fields=new FormData(e.currentTarget);
                    const point=normalize({label:fields.get("name"),unit:fields.get("unit"),value:Number(fields.get("value")),mode:fields.get("mode")});
                    if(!point) {setMessage("Check the value, unit and aggregation.");return;}
                    void modify(n,{...n,day:String(fields.get("day")),points:n.points.map((p,i)=>i===edit.index?point:p)},"Corrected · Original message preserved");
                  }}>
                    <label>Original label<input name="name" required maxLength={64} defaultValue={edit.label}/></label>
                    <label>Amount<input name="value" type="number" step="any" required defaultValue={edit.value}/></label>
                    <label>Unit<input name="unit" required maxLength={20} defaultValue={edit.unit}/></label>
                    <label>Calculation<select name="mode" defaultValue={edit.mode}>{modes.map(m=><option key={m}>{m}</option>)}</select></label>
                    <label>Entire note date<input type="date" name="day" required max={today} defaultValue={n.day}/></label>
                    <button disabled={busy}>Save correction</button>
                  </form>
                </details>
              </>}
            </article>;
          })}
          {journalItems.size>limit && <button onClick={()=>setLimit(limit+30)}>Load more</button>}
        </>}
      </>}
      {tab==="Organize" && <>
        <h3>Linked names</h3>
        {!Object.keys(rules.aliases).length && <small>No links yet. Merge matching units and calculations below.</small>}
        {Object.entries(rules.aliases).map(([a,b])=><div key={a} className="sj-row">
          <span>{label(a)} → {title(b)}</span>
          <button onClick={()=>{const aliases={...rules.aliases};delete aliases[a];void change({...rules,aliases},"Original groups restored")}}>Unlink</button>
        </div>)}
        <h3>Measurements · all dates</h3>
        {ids.map(id=>{
          const p=readKey(id);
          return <div key={id} className="sj-panel">
            <div className="sj-row"><strong>{title(id)}</strong><small>{p.unit} · {p.mode} · {groups.get(id)!.length} records</small>
            <button className="sj-end" aria-pressed={source===id} onClick={()=>{reset();if(source!==id)setSource(id)}}>Merge into…</button></div>
            {source===id && chooser}
            <details><summary>Daily goal · {rules.goals[id]?amount(rules.goals[id],p.unit):"Off"}</summary>
              <form key={rules.revision} className="sj-row" onSubmit={e=>{
                e.preventDefault();
                const goal=Number(new FormData(e.currentTarget).get("goal"));
                const goals={...rules.goals};
                if(goal>0) goals[id]=goal; else delete goals[id];
                void change({...rules,goals},"Goal updated");
              }}>
                <label>At least ({p.unit})<input type="number" name="goal" step="any" min="0" max="1000000000" defaultValue={rules.goals[id]}/></label>
                <button>Save</button><small>Clear to turn off</small>
              </form>
            </details>
          </div>;
        })}
      </>}
      </>}
    </div>}
  </section>;
}
