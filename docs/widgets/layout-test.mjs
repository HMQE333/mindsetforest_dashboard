// node docs/widgets/layout-test.mjs (Node 24)
import assert from "node:assert/strict";
import {arrange} from "../../artifacts/app/src/components/workspace/canvas-grid.ts";
const ids=["a","b","c"];
const start=arrange(ids,{},12);
assert.equal(start.a.x,0);
assert.equal(start.b.x,24);
const swapped=arrange(ids,start,12,"a",start.b,true);
assert.deepEqual(swapped.b,start.a);
assert.deepEqual(swapped.a,start.b);
assert.deepEqual(arrange([...ids].reverse(),swapped,12),swapped);
const mobile=arrange(ids,{},36);
assert.equal(mobile.a.w,48);
assert.equal(mobile.b.y,mobile.a.h);
const fewer=arrange(["a","c"],start,12);
assert.deepEqual(fewer.c,start.c);
assert.ok(!fewer.b);
let seed=24;
function rnd(){seed=(seed*16807)%2147483647;return seed/2147483647;}
for(const min of [10,17,24,34,48]) {
  const keys=Array.from({length:12},(_,i)=>"w"+i);
  let layout=arrange(keys,{},min);
  for(let i=0;i<200;i++){
    const id=keys[Math.floor(rnd()*keys.length)];
    const p={x:rnd()*60-6,y:rnd()*350-10,w:rnd()*52,h:rnd()*150};
    layout=arrange(keys,layout,min,id,p,i%2===0);
    for(const a of Object.values(layout)){
      assert.ok(a.x>=0 && a.y>=0 && a.w>=min && a.x+a.w<=48 && a.h>=22 && a.h<=125);
      for(const b of Object.values(layout)) if(a!==b)
        assert.ok(a.x+a.w<=b.x || b.x+b.w<=a.x || a.y+a.h<=b.y || b.y+b.h<=a.y);
    }
  }
}
console.log("1000 layout changes passed");
