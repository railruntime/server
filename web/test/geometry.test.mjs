import test from "node:test"
import assert from "node:assert/strict"
import {geometry,moveJoint,snap} from "../src/geometry.ts"
const a={x:0,y:10},b={x:20,y:10}
test("semicircle and major arcs use the chosen side and radius",()=>{
 const arc=geometry({kind:"arc",a,b,control:{x:10,y:0}})
 assert(Math.abs(arc.radius-10)<1e-6)
 assert(Math.abs(arc.length-Math.PI*10)<1e-6)
 assert(geometry({kind:"arc",a,b,control:{x:10,y:40}}).degrees>180)
 assert.equal(geometry({kind:"arc",a,b,control:{x:10,y:10}}).length,20)
 assert(geometry({kind:"flex",a,b,control:{x:10,y:0}}).length>20)
})
test("shared joints move together and snapping prefers endpoints",()=>{
 const segments=[{kind:"straight",a,b},{kind:"straight",a:b,b:{x:20,y:30}}]
 const to={x:22,y:9}
 const moved=moveJoint(segments,b,to)
 assert.deepEqual(moved[0].b,moved[1].a)
 assert.equal(moveJoint(segments,b,a),segments)
 assert.deepEqual(snap({x:22.1,y:9},{segments:moved,width:48,height:48,grid:6},true,1),to)
})
test("radius adjustment preserves endpoints, sweep and arc side",async()=>{
 const {setRadius}=await import("../src/geometry.ts")
 const arc={kind:"arc",a,b,control:{x:10,y:0}}
 assert.equal(setRadius(arc,9,false,false),undefined)
 const minor=setRadius(arc,18,false,false)
 assert(minor.control.y<10)
 assert(Math.abs(geometry(minor).radius-18)<1e-6)
 const major=setRadius(arc,18,true,true)
 assert(major.control.y>10)
 assert(geometry(major).degrees>180)
 assert(Math.abs(geometry(major).radius-18)<1e-6)
})
test("splitting preserves shape and remaps outer turnout ports",async()=>{
 const {splitSegment,removeSegment}=await import("../src/geometry.ts")
 for(const kind of ["straight","arc","flex"]){
 const original={kind,a,b,block:"Yard",section:"West",...(kind==="straight"?{}:{control:{x:10,y:0}})}
 const d={width:100,height:100,segments:[original,{kind:"straight",a:b,b:{x:50,y:10}},{kind:"straight",a:b,b:{x:70,y:30}}],turnouts:[{common:1,through:2,branch:4}]}
 const split=splitSegment(d,0,.35)
 const [one,two]=split.segments
 for(const half of [one,two]){
   assert.equal(half.block,"Yard")
   assert.equal(half.section,"West")
 }
 assert.deepEqual(split.segments.slice(2),d.segments.slice(1))
 assert.deepEqual(one.b,two.a)
 assert(Math.abs(geometry(one).length+geometry(two).length-geometry(original).length)<.002)
 assert.deepEqual(split.turnouts,[{common:3,through:4,branch:6}])
 assert.deepEqual(removeSegment(split,0).turnouts,d.turnouts)
 assert.deepEqual(removeSegment(split,1).turnouts,[])
 }
})

test("signals require alignment and clear protected track",async()=>{
 const {aspect}=await import("../src/geometry.ts")
 const s={block:"Main",next:"East",turnout:"Yard",position:"normal"}
 const switches=new Map([["Yard","normal"]]), readings=new Map()
 const check=()=>aspect(s,switches,readings)
 assert.equal(check(),"Stop")
 readings.set("Main","clear")
 assert.equal(check(),"Approach")
 assert.equal(aspect({block:"Main"},switches,readings),"Clear")
 readings.set("East","occupied")
 assert.equal(check(),"Approach")
 readings.set("East","clear")
 assert.equal(check(),"Clear")
 switches.set("Yard","reverse")
 assert.equal(check(),"Stop")
 switches.clear()
 assert.equal(check(),"Stop")
 for(const state of ["unknown","occupied"]){
   readings.set("Main",state)
   assert.equal(aspect({block:"Main"},switches,readings),"Stop")
 }
})

test("named paths retain travel direction across splits and deletion",async()=>{
 const {splitSegment,removeSegment}=await import("../src/geometry.ts")
 const routes=[{name:"Out",entries:[0,2]},{name:"Back",entries:[3,1]}]
 const d={width:100,height:100,segments:[{kind:"straight",a,b},{kind:"straight",a:b,b:{x:50,y:10}}],routes}
 const split=splitSegment(d,0,.5)
 assert.deepEqual(split.routes.map(r=>r.entries),[[0,2,4],[5,3,1]])
 assert.deepEqual(removeSegment(split,1).routes,[])
 assert.deepEqual(removeSegment({...split,routes:[{name:"Other",entries:[4]}]},0).routes[0].entries,[2])
})

test("route release preview follows travel direction and groups adjacent sections",async()=>{
 const {routeSequence}=await import("../src/geometry.ts")
 const segments=[{block:"A",section:"1"},{block:"A",section:"1"},{block:"B",section:"1"},{}]
 const preview=entries=>routeSequence({entries},segments)
 assert.deepEqual(preview([5,3,1]),["B / 1","A / 1"])
 assert.deepEqual(preview([0,4,2]),[])
 assert.deepEqual(preview([0,4,6]),[])
})

test("test train follows reversed circular and flex segments without a jump",async()=>{
 const {routePath}=await import("../src/geometry.ts")
 const segments=[{kind:"straight",a,b},{kind:"arc",a:{x:40,y:10},b,control:{x:30,y:0}},{kind:"flex",a:{x:60,y:10},b:{x:40,y:10},control:{x:50,y:6}}]
 assert.match(routePath({entries:[0,3,5]},segments),/^M0 10 L20 10 A10[.0-9]* 10[.0-9]* 0 0 1 40 10 Q50 6 60 10$/)
})

test("detector identity follows whole-section renames, extensions and splits", async () => {
  const {assignSection, splitSegment}=await import("../src/geometry.ts")
  const segments=["A","A","B"].map((section,i)=>({
    block:"Main",section,sectionId:"detector-"+section,id:"track-"+i,kind:"straight",a,b
  }))
  const assign=(selected,area)=>assignSection(segments,new Set(selected),"Main",area)
  assert.equal(assign([0,1],"East")[1].sectionId,"detector-A")
  assert.equal(assign([0],"East")[0].sectionId,undefined)
  assert.equal(assign([0],"B")[0].sectionId,"detector-B")
  assert.equal(assign([0,1],"")[0].sectionId,undefined)
  const split=splitSegment({segments},0,0.5)
  assert.equal(split.segments[0].id,"track-0")
  assert.equal(split.segments[1].id,undefined)
  assert.equal(split.segments[1].sectionId,"detector-A")
})
