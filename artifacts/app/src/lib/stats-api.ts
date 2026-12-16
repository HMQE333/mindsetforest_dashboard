import { supabase } from "@/integrations/supabase/client";
import { defaults, merge, parseStats, type Note, type Rules } from "./stats-notes";

// The generated Supabase schema predates this additive migration.
const db = supabase as unknown as { from(name:"stats_notes"|"stats_rules"):any };
export const changed = "mf:stats-notes";
export async function readStats(uid:string, since?:string) {
  const notes:Note[]=[];
  const {data,error}=await db.from("stats_rules").select("*").eq("user_id",uid).maybeSingle();
  if(error) throw error;
  const rules:Rules=defaults();
  if(data) {
    rules.revision=data.revision;
    rules.pins=data.pins.filter((x:unknown)=>typeof x==="string");
    for(const [from,to] of Object.entries(data.aliases)) {
      if(typeof to!=="string") throw Error("Invalid alias");
      rules.aliases=merge(rules,from,to).aliases;
    }
    for(const [k,v] of Object.entries(data.goals)) if(typeof v==="number" && v>0) rules.goals[k]=v;
  }
  let cursor="";
  for(;;) {
    let q=db.from("stats_notes").select(since?"id,day,points,created_at":"*").eq("user_id",uid);
    if(since) q=q.gte("day",since).eq("deleted",false);
    if(cursor) q=q.gt("id",cursor);
    const page=await q.order("id").limit(500);
    if(page.error) throw page.error;
    notes.push(...page.data);
    if(page.data.length<500) break;
    cursor=notes[notes.length-1].id;
  }
  return {notes,rules};
}
async function owner(uid:string) {
  if((await supabase.auth.getSession()).data.session?.user.id!==uid) throw Error("Account changed. Reload first.");
}
async function commit(q:any, duplicate=false) {
  const {error}=await q.select("revision").single();
  if(error) {
    if(error.code==="23505" && duplicate) throw Error("Already saved that day. For another session, include a time.");
    if(["PGRST116","23505"].includes(error.code)) throw Error("Changed elsewhere. Refresh and retry.");
    throw Error("Stats could not save. Check the connection and database migration.");
  }
  window.dispatchEvent(new Event(changed));
}
export async function saveNote(uid:string,n:Pick<Note,"body"|"day"|"points">) {
  await owner(uid);
  const parsed=parseStats(n);
  if(!parsed || !n.body?.trim() || n.body.length>4000) throw Error("Check the date, text and values.");
  await commit(db.from("stats_notes").insert({...parsed,body:n.body.trim()}),true);
}
export async function updateNote(uid:string,n:Note) {
  await owner(uid);
  const parsed=parseStats(n);
  if(!parsed) throw Error("Invalid date, value or repeated metric.");
  await commit(db.from("stats_notes").update({...parsed,deleted:n.deleted})
    .eq("user_id",uid).eq("id",n.id).eq("revision",n.revision),true);
}
export async function saveRules(uid:string,{aliases,pins,goals,revision}:Rules) {
  await owner(uid);
  const q=db.from("stats_rules");
  await commit(revision?q.update({aliases,pins,goals,revision:revision+1}).eq("user_id",uid).eq("revision",revision)
    :q.insert({aliases,pins,goals}));
}
