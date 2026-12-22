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
