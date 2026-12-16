import {describe,it,expect} from "vitest";
import {normalize,parseStats,samples,group,aggregate,summary,key,defaults,merge,amount,type Note,type Point} from "../lib/stats-notes";
import {parseActions,isAutoApply} from "../lib/assistant-actions";

const day="2026-12-16";
const p:Point={label:"Biologia",unit:"min",value:30,mode:"sum"};
const q={...p,label:"Studia"};
const n:Note={id:"a",day,created_at:day,revision:1,body:"30 min biologii",deleted:false,points:[p]};
const rows=samples([n],[{metricId:"study",date:day,value:1,createdAt:day}],[{id:"study",label:q.label,unit:"h"}]);
const action={type:"log_stats_note",day:"today",points:[p]};
const parse=(a:unknown)=>parseActions("```action\n"+JSON.stringify(a)+"\n```",[]);
describe("Stats journal",()=>{
  it("normalizes duration and volume",()=>{
    expect(normalize({...p,value:1.5,unit:"godziny"})?.value).toBe(90);
    expect(normalize({...p,value:1.5,unit:"l"})?.value).toBe(1500);
    expect(amount(90,"min")).toBe("1 h 30 min");
  });
  it("rejects bad dates, repeated measurements and invalid ratings",()=>{
    for(const d of ["2026-02-29","2027-01-01","bad"]) expect(parseStats({day:d,points:[p]},day)).toBe(null);
    expect(parseStats({points:[p,p]},day)).toBe(null);
    expect(normalize({...p,mode:"average",unit:"/10"})).toBe(null);
    expect(parseStats({day:"yesterday",points:[p,q]},day)?.day).toBe("2026-12-15");
  });
  it("links history and future across sources without modifying either",()=>{
    const r=merge(defaults(),key(p),key(q));
    expect(aggregate(group(rows,r).get(key(q))!)).toBe(90);
    expect(aggregate(group([...rows,rows[0]],r).get(key(q))!)).toBe(150);
    expect(group(rows,defaults()).size).toBe(2);
    expect(()=>merge(r,key(q),key(p))).toThrow();
    expect(()=>merge(defaults(),key(p),key({...q,unit:"reps"}))).toThrow();
    expect(()=>merge(defaults(),key(p),key({...q,mode:"max"}))).toThrow();
  });
  it("keeps missing values separate from zero and excludes trash",()=>{
    expect(samples([{...n,deleted:true}],[],[]).length).toBe(0);
    expect(summary([{...rows[0],value:0}],["2026-12-15",day]).values).toEqual([null,0]);
  });
  it("uses observation-weighted averages and chronological last",()=>{
    for(const [mode,result] of [["average",45],["last",30],["max",60],["count",2]] as const)
      expect(aggregate(rows.map((x,i)=>({...x,mode,time:day+"T0"+(i+1)+":00:00Z"})))).toBe(result);
  });
  it("requires confirmation and refuses mixed or malformed writes",()=>{
    const a=parse(action).actions[0];
    expect(a.type).toBe("log_stats_note");
    expect(isAutoApply(a)).toBe(false);
    expect(parse([action,{type:"log_metric",metric:"study",value:1}]).actions.length).toBe(0);
    expect(parse([action,action]).actions.length).toBe(0);
    expect(parse({...action,points:[]}).broken).toBe(true);
  });
});
