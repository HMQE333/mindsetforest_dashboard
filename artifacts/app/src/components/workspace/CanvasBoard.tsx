import { GripVertical, Trash2 } from "lucide-react";
import { mountGrid } from "./canvas-grid";
import "./canvas-grid.css";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { compileCanvas } from "../../../../../supabase/functions/_shared/canvas";
import { openAgentSettings } from "./shared";

type Card={id:string;agent_name:string;widget_key:string;title:string;updated_at:string};
const db=supabase as unknown as {from:(name:"agent_canvases")=>any};
const table=()=>db.from("agent_canvases");

function Embed({card,uid}:{card:Card;uid:string}) {
  const box=useRef<HTMLDivElement>(null);
  const [html,setHtml]=useState("");
  const [failed,setFailed]=useState(false);
  const [attempt,retry]=useState(0);

  useEffect(()=>{
    let active=true;
    async function load(){
      try {
        const {data,error}=await table().select("blocks").eq("user_id",uid).eq("id",card.id)
          .eq("updated_at",card.updated_at).single();
        if(!active) return;
        if(error) throw error;
        setHtml(compileCanvas({key:card.widget_key,title:card.title,blocks:data.blocks}).html);
      } catch { if(active) setFailed(true); }
    }
    const observer=new IntersectionObserver(items=>{
      if(items.some(x=>x.isIntersecting)){observer.disconnect();void load();}
    },{rootMargin:"200px"});
    if(box.current) observer.observe(box.current);
    return ()=>{active=false;observer.disconnect();};
  },[uid,card.id,card.updated_at,card.widget_key,card.title,attempt]);
  return <div ref={box} className="mf-embed">
    {failed?<button onClick={()=>{setFailed(false);retry(x=>x+1)}}>Widget unavailable · Retry</button>
    :html?<><iframe sandbox="" title={"Widget · "+card.title} referrerPolicy="no-referrer"
      allow="camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'; fullscreen 'none'"
      srcDoc={html}/></>
    :<span className="text-sm text-muted-foreground">Loading widget…</span>}
  </div>;
}

function Board({uid}:{uid:string}) {
  const [cards,setCards]=useState<Card[]>([]);
  const grid=useRef<HTMLDivElement>(null);
  const [error,setError]=useState("");
  const [remove,setRemove]=useState("");
  const [hidden,setHidden]=useState(false);
  const seq=useRef(0);
  const muteKey="mf.canvas.muted."+uid;
  const [muted,setMuted]=useState<string[]>(()=>{
    try {
      const ids=JSON.parse(localStorage.getItem(muteKey)??"[]");
      return Array.isArray(ids)?ids.filter((id:unknown)=>typeof id==="string"):[];
    } catch {return [];}
  });
  const visibleCards=cards.filter(c=>!muted.includes(c.id));
  function mute(ids:string[]){
    setMuted(ids);setRemove("");
    try {localStorage.setItem(muteKey,JSON.stringify(ids));}
    catch {setError("Could not save hidden widgets on this device.");}
  }
  const ids=visibleCards.map(c=>c.id).join(",");
  useLayoutEffect(()=>{
    return grid.current && !hidden ? mountGrid(grid.current,uid) : undefined;
  },[ids,uid,hidden]);
  async function refresh(){
    const n=++seq.current;
    try {
      const {data,error}=await table().select("id,agent_name,widget_key,title,updated_at")
        .eq("user_id",uid).order("id").limit(1000);
      if(seq.current!==n) return;
      if(error) throw error;
      setCards(data);setError("");
    } catch {if(seq.current===n) setError("Could not load custom widgets.");}
  }
  useEffect(()=>{
    const visible=()=>{if(!document.hidden) void refresh();};
    void refresh();
    const timer=setInterval(visible,30000);
    window.addEventListener("focus",visible);
    document.addEventListener("visibilitychange",visible);
    return ()=>{seq.current++;clearInterval(timer);window.removeEventListener("focus",visible);document.removeEventListener("visibilitychange",visible);};
  },[uid]);
  async function discard(card:Card){
    try {
      const {error}=await table().delete().eq("id",card.id).eq("user_id",uid).eq("updated_at",card.updated_at).select("id").single();
      if(error) throw error;
      setCards(old=>old.filter(c=>c.id!==card.id));setRemove("");void refresh();
    } catch {setError("Could not remove. Refresh and check the latest version.");}
  }
  return <section className="mt-5 text-left" aria-label="Custom widgets">
    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
      <button onClick={()=>setHidden(!hidden)} aria-expanded={!hidden} className="font-semibold text-foreground">Custom widgets {hidden?"＋":"−"}</button>
      {!hidden && muted.length>0 && <button onClick={()=>mute([])}>Restore hidden ({muted.length})</button>}
      {!hidden && visibleCards.length>0 && <button className="ml-auto" onClick={()=>grid.current?.dispatchEvent(new Event("reset-layout"))}>Reset layout</button>}
      <button onClick={()=>void refresh()}>Refresh</button>
      <button className="text-purple-300" onClick={openAgentSettings}>Connect MCP</button>
    </div>
    {error && <p role="status" className="mt-2 text-xs">{error}</p>}
    {!hidden && !cards.length && !error && <p className="mt-2 text-xs text-muted-foreground">Create a widgets-only key and ask your agent to call <code>publish_canvas</code> with a chart, report or PNG.</p>}
    {!hidden && <div ref={grid} className="mf-grid">
      <span data-status="" role="status"/>
      {visibleCards.map(card=><article key={card.id} data-card={card.id} className="glass-card">
        <div className="mf-head">
          <button type="button" data-grip="move" aria-label={"Move "+card.title+" · arrow keys"} title={card.title+" · Drag or use arrow keys"}>
            <GripVertical size={17} opacity={0.65}/>
            <span className="mf-name"><small>Sandbox · {card.agent_name}</small><bdi>{card.title}</bdi></span>
          </button>
          <button className="mf-trash" aria-label={"Remove "+card.title} title="Remove" onClick={()=>setRemove(card.id+card.updated_at)}><Trash2 size={16}/></button>
        </div>
        {remove===card.id+card.updated_at && <div className="mf-confirm">
          <span>Hide on this device, or delete for all devices? The agent can publish again after deletion.</span>
          <button onClick={()=>setRemove("")}>Cancel</button><button onClick={()=>mute([...muted,card.id])}>Hide</button><button onClick={()=>void discard(card)} className="text-rose-300">Delete</button>
        </div>}
        <Embed key={card.updated_at} card={card} uid={uid}/>
        <time dateTime={card.updated_at}>{new Date(card.updated_at).toLocaleString(undefined,{dateStyle:"short",timeStyle:"short"})}</time>
        <button type="button" data-grip="resize-n" tabIndex={-1} aria-label={"Resize "+card.title+" from the top edge · arrow keys"} title="Drag this edge to resize" className="mf-edge mf-edge-n"/>
        <button type="button" data-grip="resize-s" tabIndex={-1} aria-label={"Resize "+card.title+" from the bottom edge · arrow keys"} title="Drag this edge to resize" className="mf-edge mf-edge-s"/>
        <button type="button" data-grip="resize-e" tabIndex={-1} aria-label={"Resize "+card.title+" from the right edge · arrow keys"} title="Drag this edge to resize" className="mf-edge mf-edge-e"/>
        <button type="button" data-grip="resize-w" tabIndex={-1} aria-label={"Resize "+card.title+" from the left edge · arrow keys"} title="Drag this edge to resize" className="mf-edge mf-edge-w"/>
        <button type="button" data-grip="resize" title="Resize · Drag or use arrow keys" aria-label={"Resize "+card.title+" · arrow keys"}>
          <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden="true"><path d="M2 16L16 2M9 16L16 9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>
        </button>
      </article>)}
    </div>}
  </section>;
}
export default function CanvasBoard(){
  const {user}=useAuth();
  return user?<Board key={user.id} uid={user.id}/>:null;
}
