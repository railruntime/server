import test from 'node:test'
import assert from 'node:assert/strict'
import {monitorRows} from '../src/monitorModel.ts'
const engines=['77','88','99'].map(id=>({id,name:'Engine '+id,out:false}))
const groups=[{id:'a',name:'Twin Peaks'}]
const reading={owner:'alex',connected:true,emergency:false,reverse:false,speed:5,target:10}
test('a consist counts once and can be found by operator or member',()=>{
 const rows=monitorRows({'consist:a':{...reading,units:[{id:'77'},{id:'88',speed:4,reverse:true}]}},engines,groups)
 assert.deepEqual(rows.map(r=>r.id),['consist:a','99'])
 assert.equal(rows[0].units[1].speed,4)
 assert.match(rows[0].search,/alex.*engine 88/)
 assert.equal(rows[1].reading,undefined)
})
test('link faults lead, released engines return, and deleted records disappear',()=>{
 const rows=monitorRows({'consist:a':{...reading,connected:false,owner:''},'77':reading,'old':reading},engines,groups)
 assert.deepEqual(rows.map(r=>r.id),['consist:a','77','88','99'])
 assert.equal(rows[0].fault,true)
 assert.equal(monitorRows({'consist:a':reading},engines,[]).length,3)
})
