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

import {decoderSummary, layoutByEngine} from '../src/monitorModel.ts'
test('a bench stays with its consist member and cannot replace layout motion',()=>{
 const layout={'consist:a':{...reading,units:[{id:'77',speed:4,reverse:true}]}}
 const decoder={name:'Yard',owner:'Handheld',online:true,demand:250,speed:180,functions:['Bell']}
 const rows=monitorRows(layout,engines,groups,{'77':decoder})
 assert.equal(rows[0].benches[0].id,'77')
 assert.match(rows[0].search,/yard.*handheld.*bell/)
 assert.equal(layoutByEngine(layout).get('77').speed,4)
 assert.equal(rows[0].fault,false)
 assert.match(decoderSummary(decoder),/Speed 18%.*Demand 25%/)
})
test('a bench with missing telemetry stays visible without implying a stopped train',()=>{
 const decoder={name:'Yard',online:true,owner:'Browser 12345678',functions:null}
 const row=monitorRows({},engines,groups,{'99':decoder})[0]
 assert.equal(row.active,true)
 assert.equal(row.fault,true)
 assert.equal(row.layoutFault,false)
 assert.equal(row.id,'99')
 assert.match(decoderSummary(decoder),/Telemetry unknown/)
 assert.doesNotMatch(decoderSummary(decoder),/0%|Stationary/)
})
