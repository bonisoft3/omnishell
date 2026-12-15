import {createCollection,localOnlyCollectionOptions,createLiveQueryCollection,eq,BTreeIndex,BasicIndex} from '@tanstack/db';
import {Statechart} from '../../../interpreter/statechart.js';
import program from './program.json' with {type:'json'};
import * as pure from './transforms.js';
export async function createEngine(options,value=null,transforms=pure){
 const limits=program.admission,events=new Set(Object.values(program.chart.states).flatMap(state=>Object.keys(state.on)));
 const check=rows=>{if(!Array.isArray(rows)||rows.length>limits.maxOptions||new Set(rows.map(row=>row.id)).size!==rows.length||rows.some(row=>!row||typeof row!=='object'||Object.keys(row).sort().join(',')!=='disabled,id,label,order'||typeof row.id!=='string'||!new RegExp(limits.keyPattern).test(row.id)||typeof row.label!=='string'||row.label.length===0||[...row.label].length>limits.maxText||typeof row.disabled!=='boolean'||(!Number.isInteger(row.order)||row.order<0)))throw Error('Invalid options')};check(options);if(value!==null&&(typeof value!=='string'||!options.some(option=>option.id===value)))throw Error('Unknown admitted key');
 const facts=createCollection(localOnlyCollectionOptions({getKey:row=>row.id,initialData:options.map(row=>({...row,owner:'widget'}))}));
 const ui=createCollection(localOnlyCollectionOptions({getKey:row=>row.id,initialData:[{id:'widget',phase:'closed',draft:options.find(row=>row.id===value)?.label??'',value,highlighted:null,focused:false,showAll:false,revision:0,effects:[]}]}));
 ui.createIndex(row=>row.id,{indexType:BasicIndex});
 facts.createIndex(row=>row.owner,{indexType:BasicIndex});
 facts.createIndex(row=>row.order,{indexType:BTreeIndex});
 const visible=createLiveQueryCollection({query:q=>q.from({option:facts}).join({ui},({option,ui})=>eq(option.owner,ui.id),"inner").fn.where(({option,ui})=>transforms.matches(option.label,ui.draft,ui.showAll)).orderBy(({option})=>option.order).orderBy(({option})=>option.id).select(({option,ui})=>({id:option.id,label:option.label,disabled:option.disabled,order:option.order,revision:ui.revision}))});
 const enabled=createLiveQueryCollection({query:q=>q.from({option:visible}).where(({option})=>eq(option.disabled,false)).orderBy(({option})=>option.order).orderBy(({option})=>option.id)});
 const all=createLiveQueryCollection({query:q=>q.from({option:facts}).orderBy(({option})=>option.order).orderBy(({option})=>option.id)});
 await Promise.all([visible.preload(),enabled.preload(),all.preload()]);
 let epoch=0,lease=1,disposed=false,applied=0,publicationCount=0;
 const subscriptions=[visible,enabled].map(view=>view.subscribeChanges(()=>publicationCount++));
 const machine=Statechart(program.chart,{guard:transforms.guard,reduce:transforms.reduce});
 const row=()=>{const source=ui.get('widget');return JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(source).filter(([key])=>!key.startsWith('$')))))};
 const snapshot=()=>({row:JSON.parse(JSON.stringify(row())),visible:visible.toArray.map(({id,label,disabled,order})=>({id,label,disabled,order})),enabled:enabled.toArray.map(({id,label,disabled,order})=>({id,label,disabled,order})),epoch,lease,publicationCount});
 const turn=event=>{
  if(disposed)throw Error('Disposed owner');
  if(event.owner!==lease)throw Error('Stale owner');
  if(!events.has(event.kind)||Object.keys(event).some(key=>!['kind','value','key','owner'].includes(key)))throw Error('Invalid event');
  if(['INPUT','COMPOSITION_END'].includes(event.kind)&&(typeof event.value!=='string'||[...event.value].length>limits.maxText))throw Error('Invalid input');
  if(event.kind==='SELECT'&&typeof event.key!=='string')throw Error('Invalid selection');
  const before=row(),input=JSON.parse(JSON.stringify({...event,all:all.toArray,enabled:enabled.toArray}));
  if(event.kind==='ADMIT'&&event.value!==null&&!all.toArray.some(option=>option.id===event.value))throw Error('Unknown admitted key');
  const next=machine({...before,effects:[]},input);next.revision=before.revision+1;
  ui.update('widget',draft=>Object.assign(draft,next));epoch++;
  for(const candidate of visible.toArray)if(candidate.revision!==next.revision)throw Error('Projection did not publish synchronously');
  const effects=Object.freeze(JSON.parse(JSON.stringify(next.effects)).map(effect=>Object.freeze(effect)));
  const result=Object.freeze({owner:lease,epoch,revision:next.revision,effects});
  return result;
 };
 const apply=(receipt,emit)=>{
  if(receipt.owner!==lease||receipt.epoch!==epoch||receipt.revision<=applied||receipt.revision!==row().revision||JSON.stringify(receipt.effects)!==JSON.stringify(row().effects))throw Error('Stale effect receipt');
  for(const effect of receipt.effects){if(!['commit','cancel','focus','dispose'].includes(effect.type))throw Error('Unknown effect');if(effect.type==='commit'&&effect.value!==null&&!enabled.toArray.some(option=>option.id===effect.value))throw Error('Commit no longer eligible')}
  applied=receipt.revision;for(const effect of receipt.effects)emit(effect);
 };
 const updateOptions=rows=>{
  if(disposed)throw Error('Disposed owner');check(rows);
  const next=new Set(rows.map(row=>row.id));for(const existing of facts.toArray)if(!next.has(existing.id))facts.delete(existing.id);
  for(const item of rows){if(facts.has(item.id))facts.update(item.id,draft=>Object.assign(draft,item));else facts.insert({...item,owner:'widget'})}
  return turn({kind:'OPTIONS',owner:lease});
 };
 const dispose=()=>{if(disposed)return;const receipt=turn({kind:'DISPOSE',owner:lease});apply(receipt,()=>{});disposed=true;lease++;subscriptions.forEach(subscription=>subscription.unsubscribe());return Promise.all([enabled,visible,all,ui,facts].map(view=>view.cleanup()))};
 return {turn,apply,updateOptions,snapshot,dispose};
}
