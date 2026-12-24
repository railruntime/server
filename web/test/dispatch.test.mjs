import test from "node:test"
import assert from "node:assert/strict"
import {stepIndex,nextWork,atLocation} from "../src/dispatchModel.ts"

const order={pickup:"mine",dropoff:"mill",remaining:0,stage:"assigned"}
test("dispatch follows both spotting steps and handling deadlines",()=>{
 assert.equal(stepIndex(order,""),0)
 assert.equal(stepIndex(order,"mine"),1)
 const loading={...order,stage:"loading",remaining:8}
 assert.deepEqual(nextWork(loading,"mine"),{status:"Waiting",action:"8 simulated min left"})
 assert.equal(stepIndex({...loading,remaining:0},"mine"),2)
 assert.equal(stepIndex({...order,stage:"loaded"},"mine"),3)
 assert.equal(stepIndex({...order,stage:"loaded"},"mill"),4)
 const unloaded={...order,stage:"unloading"}
 assert.equal(stepIndex(unloaded,"mill"),5)
 assert.equal(nextWork(unloaded,"mill").status,"Ready")
})
test("location filters include endpoints and the car's last recorded position",()=>{
 for(const id of ["","mine","mill","yard"])assert(atLocation(order,"yard",id))
 assert(!atLocation(order,"yard","junction"))
 assert(!atLocation(order,"yard","unknown"))
 assert(atLocation(order,"","unknown"))
 assert(atLocation(order,"","mine"))
})

test("manifest groups current work first and keeps lineup order within stops",async()=>{
 const {manifestFor}=await import("../src/dispatchModel.ts")
 const jobs=[
  {...order,id:1,carId:"a",stage:"loaded"},
  {...order,id:2,carId:"b",stage:"loading"},
  {...order,id:3,carId:"c"},
  {...order,id:4,carId:"d",stage:"unloading"},
 ]
 const sheet=manifestFor(["loco","a","c","b"],jobs,"mine")
 assert.deepEqual(sheet.jobs.map(j=>j.id),[1,3,2])
 assert.deepEqual(sheet.stops.map(([place,rows])=>[place,rows.map(o=>o.id)]),[["mine",[3,2]],["mill",[1]]])
 assert.equal(sheet.handling.id,2)
 assert.deepEqual(manifestFor(["loco"],jobs,"mine").stops,[])
})
