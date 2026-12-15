import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
const bundle=await readFile('combobox/browser.bundle.js');
const server=http.createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/browser.js'?'text/javascript':'text/html');res.end(req.url==='/browser.js'?bundle:'<!doctype html><html><head><style>body{font:16px system-ui;padding:20px}.react-aria-Popover{background:white;border:1px solid} [role=option]{min-height:40px}</style></head><body><main></main><script type="module" src="/browser.js"></script></body></html>')});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({headless:true}),page=await browser.newPage();
await page.addInitScript(()=>{Object.defineProperty(navigator,'platform',{get:()=> 'Linux x86_64'});Object.defineProperty(navigator,'userAgentData',{get:()=>undefined})});
page.setDefaultTimeout(10000);
const errors=[];page.on('pageerror',e=>errors.push(e.message));
const results={cases:{},errors};
try{
 await page.goto(`http://127.0.0.1:${server.address().port}/`);await page.waitForFunction(()=>window.ready);
 await assert.rejects(page.evaluate(()=>checkBinding('invokeBinding')),/cannot run during authoring/);
 await assert.rejects(page.evaluate(()=>checkBinding('replaceBinding')),/Only declared selection binding/);
 for(const name of ['Country','Assignee','Timezone'])for(const mode of ['reference','candidate']){
  await page.evaluate(({name,mode})=>start(name,mode),{name,mode});
  const items=await page.evaluate(()=>probe.items),input=page.getByRole('combobox');
  await input.fill(items[2].label.slice(0,3));assert.deepEqual(await page.evaluate(()=>probe.writes),[]);
  await input.press('ArrowDown');const highlighted=await input.getAttribute('aria-activedescendant');assert.ok(highlighted);await expect(page.locator(`[id="${highlighted}"]`)).toHaveText(items[2].label);assert.deepEqual(await page.evaluate(()=>probe.writes),[]);
  await input.press('Enter');await expect(input).toHaveValue(items[2].label);
  assert.deepEqual(await page.evaluate(()=>probe.writes),[items[2].id]);
  await input.fill('not found');await input.press('Escape');await expect(input).toHaveValue(items[2].label);assert.equal(await page.evaluate(()=>probe.writes.length),1);
  await page.evaluate(id=>probe.admit(id),items[0].id);await expect(input).toHaveValue(items[0].label);assert.equal(await page.evaluate(()=>probe.writes.length),1);
  await input.fill('');await expect(input).toHaveAttribute('aria-expanded','true');assert.deepEqual(await page.evaluate(()=>probe.writes),[items[2].id,null]);
  const disabled=page.getByRole('option',{name:items[1].label});await expect(disabled).toHaveAttribute('aria-disabled','true');
  const before=await page.evaluate(()=>probe.writes.length);await disabled.dispatchEvent('click');assert.equal(await page.evaluate(()=>probe.writes.length),before);
  await input.focus();await input.press('ArrowDown');await input.press('ArrowDown');const skipped=await input.getAttribute('aria-activedescendant');await expect(page.locator(`[id="${skipped}"]`)).toHaveText(items[2].label);await input.press('Enter');
  assert.notEqual(await input.inputValue(),items[1].label);
  await page.getByRole('button').click();await page.getByRole('option',{name:items[0].label}).click();await expect(input).toHaveValue(items[0].label);
  const focused=await input.evaluate(node=>document.activeElement===node);assert.equal(focused,true);
  results.cases[`${name}/${mode}`]={writes:await page.evaluate(()=>probe.writes),value:await input.inputValue(),focused,descriptor:await page.evaluate(()=>probe.tree)};
  if(mode==='candidate')assert.ok(Object.values(await page.evaluate(()=>probe.state.authority)).every(v=>v==='undefined'));
  await page.evaluate(()=>{window.oldProbe=probe;probe.dispose()});await expect(page.getByRole('combobox')).toHaveCount(0);
  await assert.rejects(page.evaluate(()=>oldProbe.admit('late')),/Disposed/);
  if(mode==='candidate'){const before=await page.evaluate(()=>oldProbe.writes);await page.evaluate(()=>{detachedInput.value='late';detachedInput.dispatchEvent(new Event('input',{bubbles:true}));detachedInput.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))});assert.deepEqual(await page.evaluate(()=>oldProbe.writes),before);}
  const descriptor=results.cases[`${name}/${mode}`].descriptor;
  await assert.rejects(page.evaluate(tree=>checkDescriptor({...tree,part:'Popover'}),descriptor),/Invalid descriptor fields/);
  await assert.rejects(page.evaluate(tree=>checkDescriptor({...tree,props:{...tree.props,disabledKeys:['outside']}}),descriptor),/Invalid item identity/);
  await assert.rejects(page.evaluate(tree=>checkDescriptor({...tree,props:{...tree.props,onClick:'not-supported'}}),descriptor),/Invalid descriptor fields/);
  await assert.rejects(page.evaluate(tree=>checkDescriptor({...tree,props:{...tree.props,disabledKeys:'not-an-array'}}),descriptor),/Invalid item identity/);
  await assert.rejects(page.evaluate(tree=>checkDescriptor({...tree,props:{...tree.props,onChange:()=>{}}}),descriptor),/Invalid selection binding/);
  await assert.rejects(page.evaluate(tree=>checkDescriptor({...tree,props:{...tree.props,ref:{current:null}}}),descriptor),/Invalid descriptor fields/);
 }
 assert.deepEqual(results.cases['Country/reference'].writes,results.cases['Country/candidate'].writes);
 assert.deepEqual(results.cases['Assignee/reference'].writes,results.cases['Assignee/candidate'].writes);
 assert.deepEqual(results.cases['Timezone/reference'].writes,results.cases['Timezone/candidate'].writes);
 assert.deepEqual(errors,[]);results.passed=true;
}finally{results.finalDom=await page.locator('body').innerText();await writeFile('combobox/results.json',JSON.stringify(results,null,2)+'\n');await browser.close();await new Promise(r=>server.close(r));}
console.log(JSON.stringify({passed:results.passed,cases:Object.keys(results.cases)}));
