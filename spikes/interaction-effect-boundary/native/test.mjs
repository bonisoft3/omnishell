import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {createEngine} from './engine.js';
import {Statechart} from '../../../interpreter/statechart.js';
import * as pure from './transforms.js';
import program from './program.json' with {type:'json'};
const options=program.contract.options;
await assert.rejects(createEngine(options,'outside'),/Unknown admitted/);await assert.rejects(createEngine(options,42),/Unknown admitted/);await assert.rejects(createEngine(options.map(item=>({...item,owner:'injected'}))),/Invalid options/);
const engine=await createEngine(options),writes=[];
const turn=event=>{const receipt=engine.turn({...event,owner:engine.snapshot().lease});engine.apply(receipt,effect=>{if(effect.type==='commit')writes.push(effect.value)});return receipt};
const results={pins:{db:'1.0.0-rc.1.4',dbIvm:'1.0.0-rc.1.2',xstate:'5.32.6'},checks:{}};
turn({kind:'INPUT',value:'Cir'});assert.deepEqual(engine.snapshot().visible.map(row=>row.id),['cirrus']);assert.deepEqual(writes,[]);turn({kind:'NEXT'});assert.equal(engine.snapshot().row.highlighted,'cirrus');turn({kind:'COMMIT'});assert.deepEqual(writes,['cirrus']);
turn({kind:'ADMIT',value:'atlas'});assert.equal(engine.snapshot().row.draft,'Atlas');assert.deepEqual(writes,['cirrus']);
turn({kind:'INPUT',value:''});assert.deepEqual(writes,['cirrus',null]);turn({kind:'NEXT'});assert.equal(engine.snapshot().row.highlighted,'atlas');
const reordered=options.map(option=>({...option,order:2-option.order}));engine.apply(engine.updateOptions(reordered),()=>{});assert.equal(engine.snapshot().row.highlighted,'atlas');
engine.apply(engine.updateOptions(reordered.map(option=>({...option,disabled:option.id==='atlas'||option.disabled}))),()=>{});assert.equal(engine.snapshot().row.highlighted,null);turn({kind:'COMMIT'});assert.deepEqual(writes,['cirrus',null]);
turn({kind:'NEXT'});const stale=engine.turn({kind:'COMMIT',owner:engine.snapshot().lease});assert.throws(()=>{stale.effects[0].type='commit'},TypeError);engine.updateOptions(options.filter(option=>option.id!=='cirrus'));assert.throws(()=>engine.apply(stale,()=>{}),/Stale/);
turn({kind:'ADMIT',value:'atlas'});engine.apply(engine.updateOptions(options.filter(option=>option.id!=='atlas')),()=>{});assert.equal(engine.snapshot().row.value,'atlas');assert.deepEqual(writes,['cirrus',null]);
turn({kind:'COMPOSITION_START'});turn({kind:'INPUT',value:'Cir'});turn({kind:'COMMIT'});assert.deepEqual(writes,['cirrus',null]);turn({kind:'COMPOSITION_END',value:'Cir'});turn({kind:'NEXT'});turn({kind:'COMMIT'});assert.deepEqual(writes,['cirrus',null,'cirrus']);
engine.apply(engine.updateOptions([...options,{id:'symbol',label:'Rate%_100',disabled:false,order:3}]),()=>{});turn({kind:'INPUT',value:'%_'});assert.deepEqual(engine.snapshot().visible.map(item=>item.id),['symbol']);turn({kind:'INPUT',value:'R_te'});assert.deepEqual(engine.snapshot().visible,[]);assert.throws(()=>engine.turn({kind:'NEXT',owner:0}),/Stale owner/);assert.throws(()=>engine.turn({kind:'NEXT'}),/Stale owner/);assert.throws(()=>turn({kind:'UNKNOWN'}),/Invalid event/);assert.throws(()=>turn({kind:'INPUT'}),/Invalid input/);
const forged=engine.turn({kind:'NEXT',owner:engine.snapshot().lease});assert.throws(()=>forged.effects.push({type:'commit',value:'outside'}),TypeError);assert.throws(()=>engine.apply({...forged,effects:[{type:'commit',value:'outside'}]},()=>{}),/Stale effect/);
const snap=engine.snapshot();assert.ok(snap.publicationCount>0);await engine.dispose();assert.throws(()=>engine.turn({kind:'NEXT'}),/Disposed/);results.checks={maintainedProjection:true,publications:snap.publicationCount,reorderPreserved:true,disabledReconciled:true,staleCommitRejected:true,selectedRemovalNoWrite:true,compositionGuard:true,externalAdmissionNoEcho:true,ownerRevoked:true};
const machine=Statechart(program.chart,pure),initial={id:'widget',phase:'closed',draft:'',value:null,highlighted:null,focused:false,showAll:false,effects:[]};
const queue=[initial],visited=new Set(),coverage=new Set(),blocked=new Set();
while(queue.length){const row=queue.shift(),key=JSON.stringify([row.phase,row.draft,row.value,row.highlighted,row.showAll]);if(visited.has(key))continue;visited.add(key);assert.ok(visited.size<200);
 for(const [kind,arrow]of Object.entries(program.chart.states[row.phase].on)){
  const event={kind,value:kind==='ADMIT'?'atlas':'Cir',key:'cirrus',all:options,enabled:options.filter(option=>!option.disabled)};
  const next=machine({...row,effects:[]},event),allowed=!arrow.guard||pure.guard(row,arrow.guard,event);
  (allowed?coverage:blocked).add(`${row.phase}/${kind}`);assert.equal(next.phase,allowed?arrow.target??row.phase:row.phase);assert.ok(next.highlighted===null||options.some(option=>option.id===next.highlighted));queue.push(next);
 }
}
const declared=Object.entries(program.chart.states).flatMap(([state,node])=>Object.keys(node.on).map(event=>`${state}/${event}`));assert.deepEqual([...coverage].sort(),declared.sort());results.chart={states:visited.size,covered:[...coverage].sort(),guardRefusals:[...blocked].sort(),declared:declared.length};results.passed=true;
await writeFile('native/results.json',JSON.stringify(results,null,2)+'\n');console.log(JSON.stringify(results));
