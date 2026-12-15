import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
const {startServer}=await import('./server.mjs');
const server=await startServer();
const browser=await chromium.launch({headless:true});
const page=await browser.newPage();
const errors=[]; page.on('pageerror',error=>errors.push(error.message));
const results={environment:{node:process.version,chromium:browser.version(),react:'19.3.1',reactStately:'3.51.0'},checks:{}};
try {
 await page.goto(server.url);
 await page.waitForFunction(()=>window.spike,undefined,{timeout:10000});
 const input=page.locator('[data-id=j1] input'); await expect(input).toBeVisible();
 results.checks.authority=await page.evaluate(()=>spike.controllers.get('j1').inspect().authority);
 assert.ok(Object.values(results.checks.authority).every(value=>value==='undefined'));
 await input.fill('Cir');
 await input.evaluate(node=>{window.retained=node;node.setSelectionRange(1,2);});
 await page.evaluate(()=>spike.update('j1',{options:spike.store.rows[0].options.map(item=>({...item,label:item.value==='cirrus'?'Cirrus updated':item.label}))}));
 results.checks.draft=await input.evaluate(node=>({same:node===retained,value:node.value,caret:[node.selectionStart,node.selectionEnd],writes:spike.store.writes.length}));
 assert.deepEqual(results.checks.draft,{same:true,value:'Cir',caret:[1,2],writes:0});
 await page.evaluate(()=>spike.controllers.get('j1').act('highlight','cirrus'));
 assert.equal(await page.evaluate(()=>spike.store.writes.length),0);
 await page.evaluate(()=>spike.controllers.get('j1').act('commit'));
 await expect(page.locator('[data-id=j1] .choice')).toHaveText('cirrus');
 results.checks.selection=await page.evaluate(()=>({choice:spike.store.rows[0].choice,writes:spike.store.writes.length}));
 assert.deepEqual(results.checks.selection,{choice:'cirrus',writes:1});
 await page.evaluate(()=>spike.update('j1',{choice:'boreal'}));
 await expect(input).toHaveValue('Boreal');
 assert.equal(await page.evaluate(()=>spike.store.writes.length),1);
 results.checks.external=true;
 await page.evaluate(()=>spike.update('j1',{options:spike.store.rows[0].options.map(item=>({...item,disabled:item.value==='atlas'}))}));
 await page.evaluate(()=>spike.controllers.get('j1').act('select','atlas'));
 assert.equal(await page.evaluate(()=>spike.store.writes.length),1);
 results.checks.disabled=true;
 results.checks.dispose=await page.evaluate(async()=>{
   const owner=spike.controllers.get('j1'); window.disposedOwner=owner;
   await spike.remove('j1');
   const before=owner.inspect().publications;
   let message;try{owner.act('input','late');}catch(error){message=error.message;}
   retained.value='late';retained.dispatchEvent(new Event('input',{bubbles:true}));
   return {stopped:owner.inspect().stopped,unchanged:owner.inspect().publications===before,message,writes:spike.store.writes.length};
 });
 assert.deepEqual(results.checks.dispose,{stopped:true,unchanged:true,message:'Disposed Stately owner',writes:1});
 assert.deepEqual(errors,[]); results.passed=true;
} finally {await writeFile(new URL('./results.json',import.meta.url),JSON.stringify({...results,errors},null,2)+'\n');await page.close();await browser.close();await server.close();}
console.log(JSON.stringify(results,null,2));
