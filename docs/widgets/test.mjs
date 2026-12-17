// Node 24+. Run from the repository root.
import {strict as assert} from "node:assert";
import {readFileSync} from "node:fs";
import {compileCanvas} from "../../supabase/functions/_shared/canvas.ts";
const run=(block)=>compileCanvas({key:"test",title:"Test",blocks:[block]});
const text={type:"text",text:"</p><script>window.pwned=1</script><img src=https://blocked.invalid><form><input>"};
const result=run(text);
assert.ok(result.html.includes("&lt;script&gt;"));
assert.doesNotMatch(result.html,/<script|<img|<form|<input/);
assert.match(result.html,/default-src 'none'/);
const invalid=[
 {...text,url:"https://blocked.invalid"}, {...text,style:"url(https://blocked.invalid)"},
 {type:"html",text:"hi"}, {type:"script"}, {type:"iframe"}, {type:"link"},
 {type:"png",label:"x",data:"PHN2Zy8+"}, {type:"png",label:"x",data:"A".repeat(360001)},
 {type:"table",columns:["one"],rows:[["one","two"]]},
 {type:"line",label:"a",values:[NaN]}, {type:"bars",label:"b",values:[1,"2"]},
 {type:"metric",label:"a",value:"1",color:"red\" onclick=foo"},
 {type:"progress",label:"x",value:101},
 {type:"stack",children:Array(21).fill(text)},
 Array.from({length:5}).reduce(x=>({type:"grid",children:[x]}),text),
 {type:"grid",children:Array(4).fill({type:"stack",children:Array(18).fill(text)})}
];
for(const x of invalid) assert.throws(()=>run(x));
assert.throws(()=>compileCanvas({key:"A B",title:"a",blocks:[text]}));
assert.throws(()=>compileCanvas({key:"test",title:"a",blocks:[text],user_id:"someone"}));
for(const type of ["bars","line"]) assert.ok(!run({type,label:"X",values:[0,0]}).html.includes("NaN"));
if(process.argv[2]) {
  const demo=JSON.parse(readFileSync(process.argv[2],"utf8"));
  assert.match(compileCanvas(demo).html,/src="data:image\/png;base64,/);
  const png=demo.blocks.find(x=>x.type==="png");
  const corrupt=Buffer.from(png.data,"base64");
  corrupt.writeUInt32BE(50000,16);
  assert.throws(()=>run({...png,data:corrupt.toString("base64")}));
}
console.log("Canvas validation passed");
