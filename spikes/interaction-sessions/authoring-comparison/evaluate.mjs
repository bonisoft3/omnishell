import {chromium,expect} from '../../../components/ui-sdk/node_modules/@playwright/test/index.mjs';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const events=JSON.parse(await readFile(resolve(here,'events.json')));
const drivers={
 native:{port:4311,cards:'article.event-card',search:'#event-search',reset:'#clear-filters',empty:'.empty-state',saved:'#view-saved',save:id=>`#save-${id}`,detail:id=>`#detail-${id}`,dialogSave:id=>`#dialog-save-${id}`,city:async p=>{await p.locator('#city-trigger').click();await p.locator('#city-search').fill('Berlin');await p.locator('#city-search').press('ArrowDown');await p.keyboard.press('Enter')}},
 sdk:{port:4312,cards:'article.event-card:not([data-exit])',search:'input[type=search]',reset:'button.reset',empty:'.empty-state',saved:'.saved-nav',save:id=>`article[data-event="${id}"]:not([data-exit]) button.save-icon`,detail:id=>`article[data-event="${id}"]:not([data-exit]) button.artist-link`,dialogSave:id=>`article[data-event="${id}"]:not([data-exit]) button.dialog-save`,city:async p=>{const input=p.getByRole('combobox',{name:'Choose a city'});await input.fill('Berlin');await input.press('ArrowDown');await input.press('Enter')}},
 react:{port:4313,cards:'article.event-card',heading:'.card-title',search:'input[aria-label="Search artists or events"]',reset:'button.clear-filters',empty:'.empty-state',saved:'.main-nav button:nth-child(2)',save:id=>`article[data-event-id="${id}"] button.save-button`,detail:id=>`article[data-event-id="${id}"] button.card-title`,dialogSave:()=>'.event-dialog button.dialog-save',city:async p=>{await p.locator('button.city-trigger').click();const input=p.getByRole('combobox',{name:'Search cities'});await input.fill('Berlin');await input.press('ArrowDown');await input.press('Enter')}},

};
const all=events.map(e=>e.artist).sort();
const names=async(p,d)=>(await p.locator(d.cards).filter({visible:true}).locator(d.heading??'h3').allTextContents()).map(s=>s.trim()).sort();
async function matches(p,d,expected){await expect.poll(()=>names(p,d)).toEqual([...expected].sort())}
const tests=[
 ['initial-events',async(p,d)=>matches(p,d,all)],
 ['search-empty-reset',async(p,d)=>{await p.locator(d.search).fill('Nina');await matches(p,d,['Nina Sol']);await p.locator(d.search).fill('zz-no-music');await matches(p,d,[]);await expect(p.locator(d.empty)).toBeVisible();await p.locator(d.reset).click();await expect(p.locator(d.search)).toHaveValue('');await matches(p,d,all)}],
 ['keyboard-city',async(p,d)=>{await d.city(p);await matches(p,d,events.filter(e=>e.city==='Berlin').map(e=>e.artist))}],
 ['genre-union-clear',async(p,d)=>{await p.getByRole('button',{name:'Jazz',exact:true}).click();await p.getByRole('button',{name:'Global',exact:true}).click();await matches(p,d,events.filter(e=>['Jazz','Global'].includes(e.genre)).map(e=>e.artist));await p.locator(d.reset).click();await matches(p,d,all)}],
 ['saved-count-and-view',async(p,d)=>{await p.locator(d.save('midnight-orbit')).click();await expect(p.locator(d.saved)).toContainText('1');await p.locator(d.saved).click();await matches(p,d,['Midnight Orbit']);await p.locator(d.save('midnight-orbit')).click();await matches(p,d,[]);await expect(p.locator(d.saved)).toContainText('0');await expect(p.locator(d.empty)).toBeVisible()}],
 ['dialog-save-escape-focus',async(p,d,arm)=>{const trigger=p.locator(d.detail('nina-sol'));await trigger.evaluate(el=>globalThis.__testInvoker=el);await trigger.click();const dialog=p.getByRole('dialog');await expect(dialog).toBeVisible();for(const text of ['Nina Sol','Miradouro Social','19 Jun','19:00','22'])await expect(dialog).toContainText(text);await p.screenshot({path:resolve(here,`evidence/${{native:'panel-2',sdk:'panel-1',react:'panel-3'}[arm]}-dialog.png`)});await p.locator(d.dialogSave('nina-sol')).click();await p.keyboard.press('Escape');await expect(dialog).toBeHidden();await expect.poll(()=>p.evaluate(()=>document.activeElement===__testInvoker)).toBe(true);await expect(p.locator(d.saved)).toContainText('1');await p.locator(d.saved).click();await matches(p,d,['Nina Sol'])}],
 ['mobile-controls',async(p,d)=>{expect(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await d.city(p);await matches(p,d,events.filter(e=>e.city==='Berlin').map(e=>e.artist));await p.getByRole('button',{name:'Jazz',exact:true}).click();await matches(p,d,['Blue Room Collective']);await p.locator(d.detail('blue-room')).click();await expect(p.getByRole('dialog')).toBeVisible();await p.locator(d.dialogSave('blue-room')).click();await p.keyboard.press('Escape');await expect(p.getByRole('dialog')).toBeHidden();await expect(p.locator(d.saved)).toContainText('1');expect(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)}],
];
const browser=await chromium.launch({headless:true});
try{
 for(const [arm,d] of Object.entries(drivers).filter(([arm])=>!process.argv[2]||process.argv[2]===arm)){
  const results=[];
  for(const [name,run] of tests){
   const context=await browser.newContext({viewport:name==='mobile-controls'?{width:390,height:844}:{width:1440,height:1000}});const p=await context.newPage();p.setDefaultTimeout(6000);const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});const result={name,passed:false};
   try{await p.goto(`http://127.0.0.1:${d.port}`,{waitUntil:'networkidle',timeout:60000});await p.locator('h1').first().waitFor();if(await p.evaluate(()=>('__prontoLive' in globalThis)))await p.waitForFunction(()=>__prontoLive===true);await run(p,d,arm);expect(errors).toEqual([]);result.passed=true}catch(e){result.error=String(e);result.errors=errors;await writeFile(resolve(here,`evidence/${arm}-${name}-failure.aria.txt`),await p.locator('body').ariaSnapshot())}
   results.push(result);console.log(arm,name,result.passed,result.error??'');await context.close();
  }
  await writeFile(resolve(here,`evidence/${arm}-independent-results.json`),JSON.stringify(results,null,2)+'\n');
 }
}finally{await browser.close()}
