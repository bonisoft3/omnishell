import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {chromium,expect} from '@playwright/test';

const bundle=await build({
  stdin:{contents:`import './src/temporal-codecs.js';import '@ui-sdk/web/date-input';import '@ui-sdk/web/time-input';import {mountControl,parseControlValue} from './src/controls.js';import {temporalProfiles} from './src/temporal-profiles.js';import {hostDomScreen} from '../../interpreter/host-dom.js';import {morphScreen} from '../../interpreter/screen.js';import {parseMarkup} from '../../interpreter/markup.js';window.temporal={mountControl,parseControlValue,temporalProfiles,hostDomScreen,morphScreen,parseMarkup};`,resolveDir:new URL('..',import.meta.url).pathname},
  bundle:true,format:'esm',platform:'browser',write:false,target:'es2022',minify:true,

});
const app=bundle.outputFiles[0].text;
const markup='<section id="screen" class="screen" data-screen="temporal"><p id="label">Appointment</p><ui-date-input id="date" data-ui-sdk-style></ui-date-input><input hidden id="interaction-date-commit"><ui-time-input id="time" data-ui-sdk-style></ui-time-input><input hidden id="interaction-time-commit"><button id="outside">Outside</button></section>';
const html=`<!doctype html>${markup}<script type="module">import '/app.js';const rows={date:{id:'date',value:'null'},time:{id:'time',value:'null'}};const listeners=new Set();const commits=[];const store={answer:()=>Object.values(rows),subscribe:(_table,callback)=>{listeners.add(callback);return()=>listeners.delete(callback)}};const specs={date:{family:'date-input',name:'date',element:'date',binding:{table:'state',key:'date',field:'value'},static:{locale:'en-US','hour-cycle':24,granularity:'day','reference-date':'2024-02-29'}},time:{family:'time-input',name:'time',element:'time',binding:{table:'state',key:'time',field:'value'},static:{locale:'en-US','hour-cycle':24,granularity:'minute'}}};const declarations=Object.fromEntries(Object.entries(specs).map(([name,spec])=>{const p=temporal.temporalProfiles[spec.family];return [name,{src:'shell/hatches/'+name+'.js',note:'Reviewed temporal fixture',dom:{profile:'ui-sdk/control-'+spec.family+'-v1',opaque:p.dom.opaque.map(target=>({root:name,...target})),effects:{...Object.fromEntries(['presentation','focus','selection','scroll'].map(key=>[key,p.dom[key].map(target=>({root:name,...target}))])),document:p.dom.document}}}]}));const modules=Object.fromEntries(Object.entries(specs).map(([name,spec])=>['shell/hatches/'+name+'.js',{default:(screen,env)=>temporal.mountControl(screen,env,spec)}]));const screen=document.getElementById('screen');const host=await temporal.hostDomScreen({hatches:['date','time']},location.href,declarations,{hostDomModules:modules});host.prepare(screen,{authored:false});for(const name of ['date','time'])document.getElementById('interaction-'+name+'-commit').addEventListener('change',event=>{rows[name].value=event.target.value;commits.push({name,value:JSON.parse(event.target.value)});for(const callback of listeners)callback();});host.start(screen,{store});window.probe={host,screen,store,rows,specs,commits,listeners,patch(name,value){rows[name].value=JSON.stringify(value);for(const callback of listeners)callback();}};</script>`;
async function fixture(run){
 const server=createServer((request,response)=>{response.writeHead(200,{'content-type':request.url==='/app.js'?'text/javascript':'text/html'});response.end(request.url==='/app.js'?app:html)});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const browser=await chromium.launch({headless:true});
 try{const page=await browser.newPage();page.setDefaultTimeout(5000);const errors=[];page.on('pageerror',error=>errors.push(error.message));await page.goto(`http://127.0.0.1:${server.address().port}`);await page.waitForFunction(()=>document.querySelectorAll('[data-package-ready]').length===2);await run(page);assert.deepEqual(errors,[]);}finally{await browser.close();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
}
const segment=(page,name,key)=>page.locator(`#${name} [segment="${key}"] input`);
async function row(page,name,value){await expect.poll(()=>page.evaluate(name=>JSON.parse(probe.rows[name].value),name)).toEqual(value);}

test('date input types and navigates generated segments, emits partial null, and admits rows without echo',async()=>fixture(async page=>{
 await segment(page,'date','month').focus();await page.keyboard.type('02292024');await row(page,'date','2024-02-29');
 await segment(page,'date','day').focus();await page.keyboard.press('ArrowUp');await row(page,'date','2024-02-01');
 await page.keyboard.press('Delete');await row(page,'date',null);assert.equal(await page.evaluate(()=>probe.commits.at(-1).value),null);
 const before=await page.evaluate(()=>probe.commits.length);await page.evaluate(()=>probe.patch('date','2000-02-29'));await expect(segment(page,'date','year')).toHaveValue('2000');assert.equal(await page.evaluate(()=>probe.commits.length),before);
 await segment(page,'date','day').focus();await page.keyboard.press('ArrowRight');await expect(segment(page,'date','year')).toBeFocused();
}));

test('empty date stepping uses the declared reference rather than the wall clock',async()=>fixture(async page=>{
 await page.clock.install({time:new Date('2099-12-31T12:00:00Z')});
 for(const key of ['year','month','day']){await segment(page,'date',key).focus();await page.keyboard.press('ArrowUp');}
 await row(page,'date','2024-02-29');
}));

test('empty date segments use the current reference and clamp the day to the edited month', async () => fixture(async page => {
  await page.locator('#date').evaluate(root => root.setAttribute('reference-date', '2031-01-31'));
  await segment(page, 'date', 'year').press('ArrowUp');
  await segment(page, 'date', 'month').press('ArrowUp');
  await segment(page, 'date', 'month').press('ArrowUp');
  await segment(page, 'date', 'day').press('ArrowUp');
  await row(page, 'date', '2031-02-28');
}));

test('time input supports typed segments, complete commits, and external admission',async()=>fixture(async page=>{
 await segment(page,'time','hour').focus();await page.keyboard.type('2359');await row(page,'time','23:59');
 await segment(page,'time','minute').focus();await page.keyboard.press('ArrowUp');await row(page,'time','23:00');
 await page.evaluate(()=>probe.patch('time','00:00'));await expect(segment(page,'time','hour')).toHaveValue('00');
 await segment(page,'time','minute').focus();await page.keyboard.press('Backspace');await row(page,'time',null);
}));

for(const name of ['date','time'])test(`${name} abort clears partial editing and reconnects with exactly one session`,async()=>fixture(async page=>{
 const key=name==='date'?'month':'hour';await segment(page,name,key).focus();await page.keyboard.type('1');
 assert.equal(await page.evaluate(name=>probe.rows[name].value,name),'null');
 await page.evaluate(()=>probe.host.stop());await expect(segment(page,name,key)).toHaveValue('');assert.equal(await page.evaluate(()=>probe.listeners.size),0);
 await page.evaluate(()=>probe.host.start(probe.screen,{store:probe.store}));await segment(page,name,key).focus();await page.keyboard.type(name==='date'?'02292024':'1230');await row(page,name,name==='date'?'2024-02-29':'12:30');
 assert.equal(await page.evaluate(name=>probe.commits.filter(commit=>commit.name===name).length,name),1);
}));

for(const name of ['date','time'])test(`${name} morph retains generated segment identity and active editing`,async()=>fixture(async page=>{
 const value=name==='date'?'2024-02-29':'12:30';await page.evaluate(({name,value})=>probe.patch(name,value),{name,value});const key=name==='date'?'year':'minute';await segment(page,name,key).focus();
 const result=await page.evaluate(async({name,markup})=>{const root=document.getElementById(name),held=[...root.querySelectorAll('*')],focused=document.activeElement;const target=temporal.parseMarkup(document,markup.replace('Appointment','Updated appointment')).firstElementChild;probe.host.prepare(target);await temporal.morphScreen(probe.screen,target);return {same:held.every((node,index)=>node===root.querySelectorAll('*')[index]),focus:document.activeElement===focused,label:document.getElementById('label').textContent,value:root.value};},{name,markup});
 assert.deepEqual(result,{same:true,focus:true,label:'Updated appointment',value});await page.keyboard.press('ArrowUp');await row(page,name,name==='date'?'2025-02-28':'12:31');
}));

for(const [locale,cycle,dateOrder]of [['en-US',12,['month','day','year']],['pt-BR',24,['day','month','year']],['ja-JP',24,['year','month','day']]])test(`${locale} segment order and ${cycle}-hour clock stay explicit`,async()=>fixture(async page=>{
 await page.evaluate(({locale,cycle})=>{probe.host.stop();for(const spec of Object.values(probe.specs)){spec.static.locale=locale;spec.static['hour-cycle']=cycle;}probe.rows.date.value='"2024-02-29"';probe.rows.time.value='"23:59"';probe.host.start(probe.screen,{store:probe.store});},{locale,cycle});
 assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('#date [segment]')].filter(node=>node.querySelector('input')).map(node=>node.getAttribute('segment'))),dateOrder);
 await expect(segment(page,'time','hour')).toHaveValue(cycle===12?'11':'23');
 if(cycle===12){await segment(page,'time','dayPeriod').focus();await page.keyboard.type('a');await row(page,'time','11:59');}else assert.equal(await segment(page,'time','dayPeriod').count(),0);
}));

test('invalid external temporal rows fail loudly before altering the shown value',async()=>fixture(async page=>{
 const result=await page.evaluate(()=>{probe.patch('date','2024-02-29');let error;try{probe.patch('date','2023-02-29');}catch(failure){error=failure.message;}return{error,value:document.getElementById('date').value};});assert.match(result.error,/codec|structure/);assert.equal(result.value,'2024-02-29');
}));

for(const [name,granularity,value,edited]of [['date','minute','2024-02-29T23:59','2024-02-29T23:00'],['date','second','2024-02-29T23:59:59','2024-02-29T23:59:00'],['time','second','23:59:59','23:59:00']])test(`${name} ${granularity} precision survives reconnect and exposes editable time segments`,async()=>fixture(async page=>{
 await page.evaluate(({name,granularity,value})=>{probe.host.stop();probe.specs[name].static.granularity=granularity;probe.rows[name].value=JSON.stringify(value);const root=document.getElementById(name),parent=root.parentNode,next=root.nextSibling;root.remove();parent.insertBefore(root,next);probe.host.start(probe.screen,{store:probe.store});},{name,granularity,value});
 const key=granularity==='second'?'second':'minute';await segment(page,name,key).focus();await page.keyboard.press('ArrowUp');await row(page,name,edited);
 assert.equal(await page.evaluate(name=>probe.commits.filter(commit=>commit.name===name).length,name),1);
}));

for(const flag of ['disabled','read-only'])test(`${flag} temporal input refuses keyboard editing`,async()=>fixture(async page=>{
 await page.evaluate(flag=>{probe.host.stop();for(const [name,spec]of Object.entries(probe.specs)){spec.static[flag]=true;probe.rows[name].value=JSON.stringify(name==='date'?'2024-02-29':'12:30');}probe.host.start(probe.screen,{store:probe.store});},flag);
 for(const [name,key]of [['date','day'],['time','minute']]){await segment(page,name,key).focus();await page.keyboard.press('ArrowUp');}
 assert.deepEqual(await page.evaluate(()=>Object.values(probe.rows).map(row=>JSON.parse(row.value))),['2024-02-29','12:30']);assert.equal(await page.evaluate(()=>probe.commits.length),0);
}));

test('bound-violating user edits are canceled while partial null remains admissible',async()=>fixture(async page=>{
 await page.evaluate(()=>{probe.host.stop();probe.specs.date.static.min='2024-02-29';probe.rows.date.value='"2024-02-29"';probe.host.start(probe.screen,{store:probe.store});});
 await segment(page,'date','day').focus();await page.keyboard.press('ArrowDown');await row(page,'date','2024-02-29');await expect(segment(page,'date','day')).toHaveValue('29');assert.equal(await page.evaluate(()=>probe.commits.length),0);
 await page.keyboard.press('Delete');await row(page,'date',null);assert.equal(await page.evaluate(()=>probe.commits.length),1);
}));

for(const [name,value,key]of [['date','2025-02-28','year'],['time','23:59','minute']])test(`${name} complete row survives disconnect and clears to null after remount`,async()=>fixture(async page=>{
 await page.evaluate(({name,value})=>{probe.patch(name,value);probe.host.stop();const screen=probe.screen,parent=screen.parentNode,next=screen.nextSibling;screen.remove();parent.insertBefore(screen,next);probe.host.start(screen,{store:probe.store});},{name,value});
 await expect(segment(page,name,key)).toHaveValue(name==='date'?'2025':'59');await segment(page,name,key).focus();await page.keyboard.press('Backspace');await row(page,name,null);
 assert.deepEqual(await page.evaluate(name=>probe.commits.filter(commit=>commit.name===name),name),[{name,value:null}]);
}));
