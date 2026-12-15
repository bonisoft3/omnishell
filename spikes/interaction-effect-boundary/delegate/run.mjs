import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
import {patchedSource} from './patch.mjs';
import '../../../interpreter/vendor/ses.umd.min.js';
const settings={bundle:true,write:false,platform:'browser',format:'iife',globalName:'Probe',define:{'process.env.NODE_ENV':'"production"'}};
const patches=[];
const plugins=[{name:'layout-boundary',setup(build){build.onLoad({filter:/react-aria\/dist\/private\/selection\/ListKeyboardDelegate\.mjs$/},async args=>{const patch=await patchedSource(args.path);patches.push(patch.hash);return {contents:patch.source,loader:'js'};});}}];
const candidate=await build({...settings,entryPoints:['delegate/candidate.js'],plugins});
assert.equal(patches.length,1);
const original=await build({...settings,entryPoints:['delegate/candidate.js']});
const client=await build({...settings,entryPoints:['delegate/browser.js']});
const browserPatched=await build({...settings,entryPoints:['delegate/browser.js'],plugins});
const server=http.createServer((req,res)=>{res.setHeader('Content-Type',req.url.endsWith('.js')?'text/javascript':'text/html');res.end(req.url==='/bundle.js'?client.outputFiles[0].text:req.url==='/patched.js'?browserPatched.outputFiles[0].text:`<!doctype html><html><body><script src="${req.url==='/patched.html'?'/patched.js':'/bundle.js'}"></script></body></html>`);});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({headless:true}),page=await browser.newPage();
const cases=[{name:'vertical'},{name:'vertical-scrolled',scrollTop:55},{name:'reverse',reverse:true},{name:'reverse-scrolled',reverse:true,scrollTop:-55},{name:'grid',grid:true},{name:'horizontal',horizontal:true},{name:'horizontal-rtl',horizontal:true,rtl:true},{name:'no-overflow',height:400},{name:'overflow-visible',overflow:'visible'},{name:'missing-current',missing:'c'},{name:'disabled-selection-only',selectionOnly:true}];
const results={environment:{node:process.version,chromium:browser.version()},source:patches[0],cases:{}};
try {
 await page.goto(`http://127.0.0.1:${server.address().port}/`);
 const snapshots=[];
 for(const spec of cases)snapshots.push({name:spec.name,...await page.evaluate(spec=>capture(spec),spec)});
 await page.goto(`http://127.0.0.1:${server.address().port}/patched.html`);
 for(let index=0;index<cases.length;index++){const actual=await page.evaluate(spec=>capture(spec),cases[index]);assert.deepEqual(actual.decisions,snapshots[index].decisions,`default browser ${cases[index].name}`);}
 results.defaultBrowserMatched=cases.length;
 const collator=new Intl.Collator('en',{usage:'search',sensitivity:'base'});
 lockdown();
 const endowments={compare:harden((a,b)=>collator.compare(a,b))};
 for(const {name,snapshot,decisions} of snapshots){
  const program=`\nJSON.stringify(Probe.run(${JSON.stringify(snapshot)}))`;
  const actual=JSON.parse(new Compartment(endowments).evaluate(candidate.outputFiles[0].text+program));
  assert.ok(Object.values(actual.environment).every(value=>value==='undefined'));
  assert.deepEqual(actual.decisions,decisions,name);
  results.cases[name]={snapshot,decisions,matched:true};
 }
 assert.throws(()=>new Compartment(endowments).evaluate(original.outputFiles[0].text+`\nProbe.run(${JSON.stringify(snapshots[0].snapshot)})`),error=>{results.originalRefusal={name:error.name,message:error.message};return /escape/.test(error.message);});
 results.passed=true;
} finally {await writeFile('delegate/results.json',JSON.stringify(results,null,2)+'\n');await page.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
console.log(JSON.stringify({passed:results.passed,cases:Object.keys(results.cases),originalRefusal:results.originalRefusal},null,2));
