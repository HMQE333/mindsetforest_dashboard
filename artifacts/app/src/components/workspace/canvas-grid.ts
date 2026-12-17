// Coordinates use 48 horizontal tracks and 12px vertical steps.
// Only the owner's browser controls these positions. No messages from frames.
export type Rect = { x:number; y:number; w:number; h:number };
export type Layout = Record<string,Rect>;
const cols=48, row=12, gap=12;
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,Math.round(v)));
const hit=(a:Rect,b:Rect)=>a.x<b.x+b.w && a.x+a.w>b.x && a.y<b.y+b.h && a.y+a.h>b.y;
function bounded(p:Rect,min:number,ceiling:number):Rect {
  const w=clamp(p.w,min,cols);
  return {x:clamp(p.x,0,cols-w),y:clamp(p.y,0,ceiling),w,h:clamp(p.h,22,125)};
}
function valid(p:Rect|undefined):p is Rect {
  return !!p && [p.x,p.y,p.w,p.h].every(Number.isFinite);
}
export function arrange(ids:string[],saved:Layout,min:number,active="",next?:Rect,move=false):Layout {
  const out:Layout={};
  const ceiling=Math.max(125,ids.length*125);
  const known=ids.filter(k=>valid(saved[k]) && k!==active).sort((a,b)=>saved[a].y-saved[b].y || saved[a].x-saved[b].x);
  if(next && active) out[active]=bounded(next,min,ceiling);
  const fits=(p:Rect)=>!Object.values(out).some(r=>hit(r,p));
  for (const id of known) {
    let p=bounded(saved[id],min,ceiling);
    if(move && next && hit(p,out[active])) {
      const old=saved[active];
      const swap={...p,x:old.x,y:old.y};
      if(swap.x+p.w<=cols && fits(swap) && !known.some(k=>k!==id && !out[k] && hit(saved[k],swap))) p=swap;
    }
    for(;;) {
      const blockers=Object.values(out).filter(r=>hit(r,p));
      if(!blockers.length) break;
      p.y=Math.max(...blockers.map(r=>r.y+r.h));
    }
    out[id]=p;
  }
  for(const id of ids) {
    if(out[id]) continue;
    const w=min<=24?24:48;
    const levels=[0,...Object.values(out).map(r=>r.y+r.h)].sort((a,b)=>a-b);
    outer: for(const y of levels) for(let x=0;x<=cols-w;x+=w) {
      const p={x,y,w,h:43};
      if(fits(p)) {out[id]=p;break outer;}
    }
  }
  return out;
}

export function mountGrid(root:HTMLElement,uid:string) {
  const elements=Array.from(root.querySelectorAll<HTMLElement>("[data-card]"));
  const ids=elements.map(e=>e.dataset.card!);
  const status=root.querySelector<HTMLElement>("[data-status]")!;
  let width=0,min=0,unit=0,key="",frame=0;
  let layout:Layout={},draft:Layout={};
  type Mode="move"|"corner"|"e"|"s"|"n"|"w";
  let drag:{id:string;pointer:number;mode:Mode;startX:number;startY:number;clientX:number;clientY:number;handle:HTMLElement}|undefined;
  function paint(value:Layout) {
    let end=0;
    for(const el of elements) {
      const p=value[el.dataset.card!];
      if(!p) continue;
      const left=Math.round(p.x*unit);
      el.style.transform="translate3d("+left+"px,"+(p.y*row)+"px,0)";
      el.style.width=(Math.round((p.x+p.w)*unit)-left-gap)+"px";
      el.style.height=(p.h*row-gap)+"px";
      end=Math.max(end,p.y+p.h);
    }
    root.style.height=Math.max(0,end*row-gap)+"px";
  }
  function save() {
    try {localStorage.setItem(key,JSON.stringify(layout));status.textContent="";}
    catch {status.textContent="Layout could not be saved on this device.";}
  }
  function finish(commit:boolean) {
    if(!drag) return;
    const current=drag;
    drag=undefined;
    cancelAnimationFrame(frame);frame=0;
    if(current.handle.hasPointerCapture(current.pointer)) current.handle.releasePointerCapture(current.pointer);
    root.removeAttribute("data-drag");
    for(const el of elements) el.removeAttribute("data-moving");
    if(commit){layout=draft;save();}
    paint(layout);
  }
  function measure(force=false) {
    const w=root.clientWidth;
    if(!w || (!force && w===width)) return;
    finish(false);
    width=w;unit=(w+gap)/cols;
    min=Math.min(cols,Math.ceil(252/unit));
    key="mf.canvas.v1."+uid+"."+(w<492?"phone":w<820?"tablet":"desktop");
    let stored:Layout={};
    try {
      const obj=JSON.parse(localStorage.getItem(key)??"{}");
      if(obj && typeof obj==="object") stored=obj;
    } catch { /* Start with an empty layout when storage is disabled. */ }
    layout=arrange(ids,stored,min);
    paint(layout);
    if(ids.length) save();
  }
  // Each grip changes only the sides it touches: corner (width and height), right/left edges (width, left edge
  // moves the card), bottom/top edges (height, top edge moves the card), and the header moves the whole card.
  function change(id:string,mode:Mode,dx:number,dy:number) {
    const p=layout[id];
    let next:Rect;
    if(mode==="move") next={...p,x:p.x+dx,y:p.y+dy};
    else if(mode==="corner") next={...p,w:clamp(p.w+dx,min,cols-p.x),h:p.h+dy};
    else if(mode==="e") next={...p,w:clamp(p.w+dx,min,cols-p.x)};
    else if(mode==="s") next={...p,h:p.h+dy};
    else if(mode==="w") {const w=clamp(p.w-dx,min,p.x+p.w); next={...p,x:p.x+p.w-w,w};}
    else {next={...p,y:p.y+dy,h:p.h-dy};}
    next.y=Math.min(next.y,Math.max(...Object.values(layout).map(r=>r.y+r.h))+4);
    draft=arrange(ids,layout,min,id,next,mode==="move");
    paint(draft);
  }
  function handle(target:EventTarget|null) {
    const el=target instanceof Element?target.closest<HTMLElement>("[data-grip]"):null;
    const card=el?.closest<HTMLElement>("[data-card]");
    if(el && root.contains(el) && card && card.dataset.card && layout[card.dataset.card])
      return {el,card,id:card.dataset.card,mode:gripMode(el.dataset.grip)};
    return null;
  }
  function gripMode(grip:string|undefined):Mode {
    return grip==="resize"?"corner":grip==="resize-e"?"e":grip==="resize-s"?"s":grip==="resize-w"?"w":grip==="resize-n"?"n":"move";
  }
  function down(e:PointerEvent) {
    const grip=handle(e.target);
    if(!grip || drag || e.button!==0 || !e.isPrimary) return;
    e.preventDefault();
    grip.el.focus({preventScroll:true});
    grip.el.setPointerCapture(e.pointerId);
    const rect=root.getBoundingClientRect();
    drag={id:grip.id,pointer:e.pointerId,mode:grip.mode,handle:grip.el,startX:e.clientX-rect.left,startY:e.clientY-rect.top,clientX:e.clientX,clientY:e.clientY};
    draft=layout;
    root.dataset.drag="true";grip.card.dataset.moving="true";
  }
  function draw(scroll=true) {
    frame=0;
    if(!drag) return;
    const d=drag, rect=root.getBoundingClientRect();
    const dx=Math.round((d.clientX-rect.left-d.startX)/unit);
    const dy=Math.round((d.clientY-rect.top-d.startY)/row);
    change(d.id,d.mode,dx,dy);
    if(scroll) {
      const speed=d.clientY<45?-10:d.clientY>window.innerHeight-45?10:0;
      if(speed && window.scrollY+speed>=0 && d.clientY-rect.top<ids.length*125*row) {
        const before=window.scrollY;
        window.scrollBy(0,speed);
        if(before!==window.scrollY) frame=requestAnimationFrame(()=>draw());
      }
    }
  }
  function move(e:PointerEvent) {
    if(!drag || drag.pointer!==e.pointerId) return;
    drag.clientX=e.clientX;drag.clientY=e.clientY;
    if(!frame) frame=requestAnimationFrame(()=>draw());
  }
  function end(e:PointerEvent) {
    if(!drag || drag.pointer!==e.pointerId) return;
    if(e.type==="pointerup") {
      cancelAnimationFrame(frame);
      drag.clientX=e.clientX;drag.clientY=e.clientY;draw(false);
    }
    finish(e.type==="pointerup");
  }
  function keyboard(e:KeyboardEvent) {
    if(e.key==="Escape"){finish(false);return;}
    const g=handle(e.target);
    if(!g || drag || !e.key.startsWith("Arrow")) return;
    e.preventDefault();
    const step=e.shiftKey?4:1;
    change(g.id,g.mode,step*(Number(e.key==="ArrowRight")-Number(e.key==="ArrowLeft")),step*(Number(e.key==="ArrowDown")-Number(e.key==="ArrowUp")));
    layout=draft;save();
  }
  const cancel=()=>finish(false);
  const reset=()=>{
    finish(false);layout=arrange(ids,{},min);paint(layout);save();
  };
  const observer=new ResizeObserver(()=>measure());
  measure();observer.observe(root);
  root.addEventListener("pointerdown",down);
  root.addEventListener("pointermove",move);
  root.addEventListener("pointerup",end);
  root.addEventListener("pointercancel",end);
  root.addEventListener("lostpointercapture",end);
  window.addEventListener("keydown",keyboard);
  window.addEventListener("blur",cancel);
  root.addEventListener("reset-layout",reset);
  return ()=>{
    cancel();observer.disconnect();
    root.removeEventListener("pointerdown",down);
    root.removeEventListener("pointermove",move);
    root.removeEventListener("pointerup",end);
    root.removeEventListener("pointercancel",end);
    root.removeEventListener("lostpointercapture",end);
    window.removeEventListener("keydown",keyboard);
    window.removeEventListener("blur",cancel);
    root.removeEventListener("reset-layout",reset);
  };
}
