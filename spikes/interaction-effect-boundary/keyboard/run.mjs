import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
import {patchedSource} from '../delegate/patch.mjs';
import {keyboardSource} from './patch.mjs';
import '../../../interpreter/vendor/ses.umd.min.js';
const hashes={};
const plugins=[{name:'keyboard-boundary',setup(b){
 b.onLoad({filter:/react-aria\/dist\/private\/(selection\/useSelectableCollection|interactions\/useKeyboard)\.mjs$/},async args=>{const p=await keyboardSource(args.path);hashes[args.path.split('/').pop()]=p.hash;return {contents:p.source,loader:'js'}});
 b.onLoad({filter:/react-aria\/dist\/private\/selection\/ListKeyboardDelegate\.mjs$/},async args=>{const p=await patchedSource(args.path);return {contents:p.source,loader:'js'}});
}}];
const options={bundle:true,write:false,platform:'browser',format:'iife',globalName:'Probe',define:{'process.env.NODE_ENV':'"production"'}};
const candidate=(await build({...options,entryPoints:['keyboard/candidate.js'],plugins})).outputFiles[0].text;
const original=(await build({...options,entryPoints:['keyboard/browser.jsx']})).outputFiles[0].text;
const fallback=(await build({...options,entryPoints:['keyboard/browser.jsx'],plugins})).outputFiles[0].text;
const ses=await readFile(new URL('../../../interpreter/vendor/ses.umd.min.js',import.meta.url),'utf8');
const server=http.createServer((req,res)=>{res.setHeader('Content-Type',req.url.endsWith('.js')?'text/javascript':'text/html');res.end(req.url==='/ses.js'?ses:req.url==='/original.js'?original:req.url==='/fallback.js'?fallback:`<!doctype html><body><script src="${req.url==='/fallback'?'/fallback.js':'/original.js'}"></script>`)});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({headless:true}),page=await browser.newPage();
await page.addInitScript(()=>{Object.defineProperty(navigator,'platform',{get:()=> 'Linux x86_64'});Object.defineProperty(navigator,'userAgentData',{get:()=>undefined})});
const cases=[{key:'ArrowDown'},{key:'ArrowDown',repeat:true},{key:'End'},{key:'Home'},{key:'PageDown'},{key:'PageUp'},{key:'ArrowDown',ctrlKey:true},{key:'ArrowDown',shiftKey:true},{key:'Escape'},{key:'ArrowDown',isComposing:true},{key:'End',repeat:true},{key:'z'},{key:'f'},{key:'ArrowUp',wrap:true}];
const results={environment:{chromium:browser.version(),platform:'Linux x86_64'},hashes,cases:[]};
try{
 await page.goto(`http://127.0.0.1:${server.address().port}/`);
 for(const spec of cases){await page.evaluate(w=>start(w),!!spec.wrap);const input={...await page.evaluate(()=>observe()),wrap:!!spec.wrap,event:{...spec,within:true}};const expected=await page.evaluate(s=>step(s),spec);results.cases.push({spec,input,expected});}
 await page.goto(`http://127.0.0.1:${server.address().port}/fallback`);
 for(const test of results.cases){await page.evaluate(w=>start(w),!!test.spec.wrap);assert.deepEqual(await page.evaluate(s=>step(s),test.spec),test.expected);}
 results.defaultBrowserMatched=cases.length;
 lockdown();
 for(const test of results.cases){
  const execute=input=>JSON.parse(new Compartment().evaluate(candidate+`\nJSON.stringify(Probe.run(${JSON.stringify(input)}))`));
  const actual=execute(test.input);
  assert.deepEqual({focused:actual.focused,selected:actual.selected,prevented:actual.prevented,stopped:actual.stopped},{focused:test.expected.focused,selected:test.expected.selected,prevented:test.expected.prevented,stopped:test.expected.stopped},JSON.stringify(test.spec));
  assert.ok(Object.values(actual.environment).every(v=>v==='undefined'));
  const outside=execute({...test.input,event:{...test.input.event,within:false}});assert.equal(outside.focused,test.input.before.focused);assert.equal(outside.prevented,false);assert.equal(outside.stopped,false);
  await page.evaluate(w=>start(w),!!test.spec.wrap);
  await page.evaluate(()=>passive());
  const applied=await page.evaluate(effects=>apply({effects,lease:window.lease()}),actual.effects);
  assert.equal(applied.active,test.expected.active);
  assert.equal(applied.scroll,test.expected.scroll);
  assert.deepEqual(await page.evaluate(d=>cancelDecision(d),actual),{prevented:actual.prevented,stopped:actual.stopped});
  test.actual=actual;test.applied=applied;test.matched=true;
 }
 const input=results.cases[0].input;
 assert.throws(()=>new Compartment().evaluate(candidate+`\nProbe.run(${JSON.stringify({...input,event:{key:'Tab'}})})`),/Unsupported/);
 assert.throws(()=>new Compartment().evaluate(candidate+`\nProbe.run(${JSON.stringify({...input,links:true})})`),/Unsupported/);
 await page.goto(`http://127.0.0.1:${server.address().port}/`);
 await page.evaluate(()=>start(false));
 const sequence=[];
 for(const key of ['ArrowDown','ArrowDown','End','PageUp','Home']){const input=await page.evaluate(()=>observe());const expected=await page.evaluate(key=>step({key}),key);sequence.push({key,input,expected});}
 await page.evaluate(()=>start(false));await page.evaluate(()=>passive());
 let previous={focused:'a',selected:['a']};
 for(const test of sequence){
  const layout=await page.evaluate(()=>passiveLayout());
  const input={platform:'Linux x86_64',before:previous,layout,event:{key:test.key,within:true}};
  const actual=JSON.parse(new Compartment().evaluate(candidate+`\nJSON.stringify(Probe.run(${JSON.stringify(input)}))`));
  assert.equal(actual.focused,test.expected.focused);assert.deepEqual(actual.selected,test.expected.selected);
  const applied=await page.evaluate(effects=>apply({effects,lease:window.lease()}),actual.effects);
  assert.equal(applied.active,test.expected.active);assert.equal(applied.scroll,test.expected.scroll);
  previous={focused:actual.focused,selected:actual.selected};test.actual=actual;test.applied=applied;
 }
 results.sequence=sequence;results.passiveEffectHost=true;
 const lease=await page.evaluate(()=>window.lease());await page.evaluate(()=>start(false));
 await assert.rejects(page.evaluate(lease=>apply({lease,effects:[{type:'focus',key:'c'}]}),lease),/Revoked/);
 await assert.rejects(page.evaluate(()=>apply({lease:window.lease(),effects:[{type:'focus',key:'outside'}]})),/Invalid effect/);
 await assert.rejects(page.evaluate(()=>apply({effects:[]})),/Revoked/);
 results.effectLeaseRevoked=true;results.invalidTargetRejected=true;results.synchronousCancellationMatched=cases.length;
 const syncSetup=async wrap=>{
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.evaluate(async wrap=>{await start(wrap);passive()},wrap);
  await page.addScriptTag({url:`http://127.0.0.1:${server.address().port}/ses.js`});
  await page.evaluate(({source,wrap})=>{lockdown();installSynchronous(source,wrap)},{source:candidate,wrap});
 };
 results.browserSynchronous=[];
 for(const test of results.cases){
  await syncSetup(!!test.spec.wrap);
  const actual=await page.evaluate(spec=>syncStep(spec),test.spec);
  const {computedInsideDispatch,environment,...outcome}=actual;
  assert.equal(computedInsideDispatch,true);assert.ok(Object.values(environment).every(v=>v==='undefined'));assert.deepEqual(outcome,test.expected);
  results.browserSynchronous.push({spec:test.spec,actual});
 }
 await syncSetup(false);results.browserSynchronousSequence=[];
 for(const test of sequence){const actual=await page.evaluate(key=>syncStep({key}),test.key);const {computedInsideDispatch,environment,...outcome}=actual;assert.equal(computedInsideDispatch,true);assert.deepEqual(outcome,test.expected);results.browserSynchronousSequence.push(actual);}
 await page.evaluate(()=>revokeSynchronous());
 await assert.rejects(page.evaluate(()=>syncStep({key:'ArrowDown'})),/Revoked effect lease/);
 results.browserSynchronousRevoked=true;
 results.passed=true;
}finally{await writeFile('keyboard/results.json',JSON.stringify(results,null,2)+'\n');await browser.close();await new Promise(r=>server.close(r));}
console.log(JSON.stringify({passed:results.passed,cases:results.cases.length,defaultBrowserMatched:results.defaultBrowserMatched}));
