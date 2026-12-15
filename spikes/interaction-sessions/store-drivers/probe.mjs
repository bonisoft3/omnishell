import { build } from 'esbuild';
import 'ses';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

const sources = {
  vercel: `import { createSelection } from '@ui-sdk/core';
    export function run() {
      let state={value:[]}, listeners=new Set(), cleanup;
      const set=value=>{state={value}; for(const listener of listeners) listener();};
      const context={store:{get:()=>state,subscribe:fn=>{listeners.add(fn);return ()=>listeners.delete(fn);}}, options:()=>({}),onDestroy:fn=>{cleanup=fn;}};
      const selection=createSelection(context,{key:'value',set:value=>{set(value);return true;},order:()=>['a','b','c','d'],multiple:()=>true,selectable:key=>key!=='b'});
      selection.choose('a',{reason:'test'});
      selection.extend('d',{reason:'test',additive:false});
      const range=[...state.value];
      selection.toggle('b',{reason:'test'});
      const disabled=[...state.value];
      set(['c']); const resetAnchor=selection.anchor();
      cleanup(); const subscriptions=listeners.size;
      selection.choose('a',{reason:'test'});
      return {range,disabled,resetAnchor,subscriptions,retainedCommand:state.value};
    }`,
  ariakit: `import {createComboboxStore} from '@ariakit/components/combobox/combobox-store';
    import {init} from '@ariakit/store';
    export function run() {
      const store=createComboboxStore({id:'probe',defaultSelectedValue:[],defaultItems:[{id:'a',value:'Apple'},{id:'b',value:'Banana',disabled:true},{id:'c',value:'Cherry'}]});
      const dispose=init(store);
      store.setState('renderedItems',store.getState().items);
      store.show(); store.setInputValue('Ch'); store.move('a');
      const next=store.next(); store.move(next); store.setSelectedValue(['Cherry']);
      const selected=store.getState().selectedValue;
      store.hide(); const closed=store.getState().open;
      dispose(); store.setSelectedValue(['Apple']);
      return {next,selected,closed,retainedCommand:store.getState().selectedValue,domSetters:Object.keys(store).filter(key=>/^set.*Element$/.test(key))};
    }`
};
const bundles={};
for(const [name,contents] of Object.entries(sources)) {
  const result=await build({stdin:{contents,resolveDir:process.cwd(),sourcefile:`${name}.js`},bundle:true,write:false,format:'iife',globalName:'probe',platform:'browser',minify:true});
  bundles[name]=result.outputFiles[0].text;
}
lockdown();
const results={};
for(const [name,code] of Object.entries(bundles)) {
  const pending=[];
  const execute=endowments=>new Compartment(endowments).evaluate(`${code}; probe.run()`);
  let noEndowments;
  try { noEndowments={ok:true,result:execute({})}; }
  catch(error) { noEndowments={ok:false,error:String(error)}; }
  const withScheduler=execute({queueMicrotask:fn=>pending.push(fn)});
  let flushes=0;
  while(pending.length) { assert.ok(flushes++<100,'scheduler settles');pending.shift()(); }
  results[name]={bytes:Buffer.byteLength(code),noEndowments,withScheduler,flushes};
}
assert.deepEqual(Array.from(results.vercel.withScheduler.range),['a','c','d']);
assert.deepEqual(Array.from(results.vercel.withScheduler.disabled),['a','c','d']);
assert.equal(results.vercel.withScheduler.resetAnchor,null);
assert.equal(results.vercel.withScheduler.subscriptions,0);
assert.deepEqual(Array.from(results.vercel.withScheduler.retainedCommand),['a']);
assert.equal(results.ariakit.withScheduler.next,'c');
assert.equal(results.ariakit.withScheduler.closed,false);
assert.deepEqual(Array.from(results.ariakit.withScheduler.selected),['Cherry']);
assert.deepEqual(Array.from(results.ariakit.withScheduler.retainedCommand),['Apple']);
await writeFile('results.json',JSON.stringify(results,null,2)+'\n');
console.log(JSON.stringify(results,null,2));
