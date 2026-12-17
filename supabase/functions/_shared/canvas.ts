// Shared by the MCP function and the browser. Always compile from data.
// No agent-supplied markup, selectors, URLs, scripts, styles or event handlers.
type Dict = Record<string, unknown>;
export const MAX_BYTES = 360000;
const colors = ["violet","mint","sky","amber","rose"] as const;
const types = ["stack","grid","panel","details","text","heading","metric","progress","bars","line","table","png"];
function check(ok: unknown, message:string): asserts ok {
  if (!ok) throw new Error(message);
}
function object(v:unknown):Dict {
  check(v && typeof v==="object" && !Array.isArray(v),"Expected an object");
  return v as Dict;
}
function only(o:Dict,names:string) {
  const keys=names.split(" ");
  check(Object.keys(o).every(k=>keys.includes(k)),"Unknown property in canvas");
}
function text(v:unknown,n=120) {
  check(typeof v==="string" && v.trim() && v.length<=n && !/[\u0000-\u0008\u000b-\u001f\u202a-\u202e\u2066-\u2069]/u.test(v),"Missing, invalid or oversized text");
  return v;
}
function esc(v:unknown,n=120) {
  return text(v,n).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
}
function list(v:unknown,n:number) {
  check(Array.isArray(v) && v.length>0 && v.length<=n,"Invalid list length");
  return v as unknown[];
}
function png(v:unknown) {
  check(typeof v==="string" && v.length<=340000 && v.length%4===0 && /^[A-Za-z0-9+/]+={0,2}$/.test(v),"Expected raw PNG base64");
  const bin=atob(v);
  check(bin.startsWith("\x89PNG\r\n\x1a\n") && bin.length>=57,"Invalid PNG");
  const data=new DataView(Uint8Array.from(bin,c=>c.charCodeAt(0)).buffer);
  const w=data.getUint32(16), h=data.getUint32(20);
  check(w>0 && h>0 && w<=2048 && h<=2048 && w*h<=2400000,"PNG dimensions exceed limit");
  let parts=0, pixels=false;
  for(let i=8;i+12<=bin.length;) {
    const size=data.getUint32(i), tag=bin.slice(i+4,i+8);
    check(++parts<=128 && i+12+size<=bin.length,"Invalid PNG chunks");
    if(i===8) check(tag==="IHDR" && size===13,"Invalid PNG header");
    else if(tag==="IDAT") pixels=true;
    else if(tag==="IEND") {
      check(pixels && size===0 && i+12===bin.length,"Invalid PNG end");
      return v;
    } else check(["PLTE","tRNS","sRGB","gAMA","pHYs","cHRM"].includes(tag),"Strip PNG metadata and animation first");
    i+=size+12;
  }
  throw Error("Incomplete PNG");
}
const css=`
*{box-sizing:border-box}body{margin:0;color:#ededf6;font:14px/1.5 system-ui,sans-serif;overflow-wrap:anywhere;color-scheme:dark}
.violet{--c:#bc9aff}.sky{--c:#7dd3fc}.mint{--c:#62e1b5}.amber{--c:#ffc875}.rose{--c:#f695ad}
main,section,details[open]>div{display:grid;gap:12px;align-content:start;min-width:0}
.grid{grid-template-columns:repeat(auto-fit,minmax(min(126px,100%),1fr))}
.panel,details{padding:14px;border:1px solid #ffffff13;border-radius:15px;background:#ffffff06}
summary{cursor:pointer;color:var(--c);font-weight:600}details[open]>div{margin-top:12px}
h3,p,figure{margin:0}p{white-space:pre-wrap;color:#c2c2d3}small,figcaption{font-size:12px;color:#acabbf}
strong{font-size:clamp(20px,5vw,32px);line-height:1.2;color:var(--c);letter-spacing:-.03em;display:block;font-variant-numeric:tabular-nums}
progress,img,svg{display:block;width:100%;accent-color:var(--c);border-radius:8px}img{max-height:520px;object-fit:contain}
progress{appearance:none;height:7px;overflow:hidden;margin-top:8px;background:#ffffff16;border:none}progress::-webkit-progress-bar{background:transparent}progress::-webkit-progress-value{background:var(--c);border-radius:8px}progress::-moz-progress-bar{background:var(--c)}
svg{color:var(--c);margin:8px 0;background:repeating-linear-gradient(#ffffff0c 0 1px,transparent 1px 25%)}
figure,div{min-width:0}figure>small{display:block;text-align:right}
.scroll{overflow:auto}table{border-collapse:collapse;width:100%;text-align:left;font-size:13px}
th,td{padding:7px;border-bottom:1px solid #ffffff12;min-width:80px}th{color:var(--c)}
`;
export function compileCanvas(input:unknown) {
  check(new TextEncoder().encode(JSON.stringify(input)).length<=MAX_BYTES,"Canvas exceeds 360000 bytes");
  const spec=object(input);
  only(spec,"key title blocks");
  const key=text(spec.key,64), title=text(spec.title,100);
  check(/^[a-z0-9-]+$/.test(key),"Invalid widget key");
  let nodes=0, images=0;
  function render(value:unknown,depth:number):string {
    check(++nodes<=60 && depth<=5,"Max 60 blocks, depth 5");
    const b=object(value), t=text(b.type,16), color=b.color??"violet";
    check(types.includes(t) && colors.some(x=>x===color),"Invalid block type or color");
    const allow=(keys:string)=>only(b,"type color "+keys);
    const wrap=(html:string)=>'<div class="'+color+'">'+html+'</div>';
    if(["stack","grid","panel","details"].includes(t)) {
      allow(t==="details"?"children label":"children");
      const content=list(b.children,20).map(x=>render(x,depth+1)).join("");
      return t==="details"?'<details class="'+color+'"><summary>'+esc(b.label)+'</summary><div>'+content+'</div></details>'
        :'<section class="'+t+' '+color+'">'+content+'</section>';
    }
    if(t==="text" || t==="heading") {
      allow("text");
      return t==="heading"?"<h3>"+esc(b.text,180)+"</h3>":"<p>"+esc(b.text,1800)+"</p>";
    }
    if(t==="metric" || t==="progress") {
      allow("label value");
      const name="<small>"+esc(b.label)+"</small>";
      if(t==="metric") return wrap(name+"<strong>"+esc(b.value,48)+"</strong>");
      check(typeof b.value==="number" && b.value>=0 && b.value<=100,"Progress must be 0..100");
      return wrap(name+" · "+b.value+'%<progress max="100" value="'+b.value+'"></progress>');
    }
    if(t==="png") {
      allow("label data");
      check(++images<=2,"Max two images");
      const caption=esc(b.label,240);
      return '<figure><img alt="'+caption+'" src="data:image/png;base64,'+png(b.data)+'"><figcaption>'+caption+'</figcaption></figure>';
    }
    if(t==="table") {
      allow("columns rows");
      const cols=list(b.columns,6);
      const head=cols.map(x=>"<th>"+esc(x,60)+"</th>").join("");
      const rows=list(b.rows,30).map(row=>{
        const cells=list(row,6);
        check(cells.length===cols.length,"Table column mismatch");
        return "<tr>"+cells.map(x=>"<td>"+esc(x,180)+"</td>").join("")+"</tr>";
      }).join("");
      return '<div class="scroll '+color+'"><table><thead><tr>'+head+'</tr></thead><tbody>'+rows+'</tbody></table></div>';
    }
    allow("label values");
    const values=list(b.values,80).map(x=>{
      check(typeof x==="number" && Number.isFinite(x) && Math.abs(x)<=1e9,"Invalid series");
      return x;
    });
    const low=Math.min(0,...values),high=Math.max(0,...values);
    const y=(n:number)=>Math.round(108-100*((n-low)/(high-low||1)));
    const step=400/values.length;
    const points=values.map((n,i)=>[step*(i+.5),y(n)]);
    const plot=t==="bars"?points.map(([x,v])=>'<rect fill="currentColor" rx="2" x="'+(x-step*.36)+'" y="'+Math.min(v,y(0))+'" width="'+step*.72+'" height="'+Math.abs(v-y(0))+'"/>').join("")
      :'<polyline stroke="currentColor" fill="none" stroke-width="3" points="'+points.map(p=>p.join(",")).join(" ")+'"/>'+points.map(([x,v])=>'<circle fill="currentColor" cx="'+x+'" cy="'+v+'" r="2.5"/>').join("");
    return '<figure class="'+color+'"><figcaption>'+esc(b.label)+'</figcaption><svg viewBox="0 0 400 116" role="img"><title>'+values.join(", ")+'</title><path d="M0 '+y(0)+'h400" stroke="#ffffff38"/>'+plot+'</svg><small>min '+Math.min(...values)+' · max '+Math.max(...values)+'</small></figure>';
  }
  const body=list(spec.blocks,20).map(x=>render(x,1)).join("");
  const policy="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-src 'none'";
  const html='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+policy+'"><meta name="referrer" content="no-referrer"><style>'+css+'</style><main>'+body+'</main>';
  return {key,title,html,blocks:spec.blocks};
}
