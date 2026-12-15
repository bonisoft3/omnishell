import http from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,expect} from '@playwright/test';
const results=[];
const browser=await chromium.launch();
const cases=[
 ['keyboard-selection',async(p,w,i)=>{await i.fill('Crete');await i.press('Home');await i.press('Enter');await expect.poll(()=>p.evaluate(()=>__prontoStore.answer('search')[0].destination)).toBe('corte-oliva');await expect(i).toBeFocused()}],
 ['pointer-selection',async(p,w,i)=>{await i.fill('Comporta');await w.getByRole('option',{name:'Comporta',exact:true}).click();await expect.poll(()=>p.evaluate(()=>__prontoStore.answer('search')[0].destination)).toBe('casa-brisa');await expect(i).toBeFocused()}],
 ['disabled-navigation',async(p,w,i)=>{await p.evaluate(()=>__prontoStore.patch('places',[{key:'casa-brisa',changes:{disabled:true}}]));await i.fill('');await i.press('ArrowDown');await expect(i).not.toHaveAttribute('aria-activedescendant','destination-option-casa-brisa');await i.press('Enter');expect(await p.evaluate(()=>__prontoStore.answer('search')[0].destination)).not.toBe('casa-brisa')}],
 ['active-removal',async(p,w,i)=>{await i.fill('Crete');await i.press('Home');await expect(i).toHaveAttribute('aria-activedescendant','destination-option-corte-oliva');await p.evaluate(()=>__prontoStore.drop('places',['corte-oliva']));await expect(i).toHaveAttribute('aria-activedescendant','');await i.fill('Comporta');await i.press('ArrowDown');await i.press('Enter');await expect.poll(()=>p.evaluate(()=>__prontoStore.answer('search')[0].destination)).toBe('casa-brisa')}],
 ['external-reset',async(p,w,i)=>{await i.fill('Crete');await i.press('Home');await i.press('Enter');await p.evaluate(()=>__prontoStore.patch('search',[{key:'filters',changes:{destination:''}}]));await i.fill('Comporta');await i.press('End');await i.press('Enter');await expect.poll(()=>p.evaluate(()=>__prontoStore.answer('search')[0].destination)).toBe('casa-brisa')}],
 ['composition-escape',async(p,w,i)=>{await i.fill('Crete');await i.dispatchEvent('compositionstart');await expect(i).toHaveAttribute('aria-expanded','false');await i.press('Enter');expect(await p.evaluate(()=>__prontoStore.answer('search')[0].destination)).toBe('');await i.dispatchEvent('compositionend');await expect(i).toHaveAttribute('aria-expanded','true');await i.press('Escape');await expect(i).toHaveAttribute('aria-expanded','false')}],
 ['cursor-preserved',async(p,w,i)=>{await i.fill('Cre');await i.evaluate(e=>{globalThis.retained=e;e.setSelectionRange(1,2)});await p.evaluate(()=>__prontoStore.patch('places',[{key:'casa-brisa',changes:{label:'Comporta updated'}}]));await expect(i).toHaveValue('Cre');expect(await i.evaluate(e=>[e===retained,e.selectionStart,e.selectionEnd])).toEqual([true,1,2])}],
 ['disposal',async(p,w,i)=>{await i.fill('Crete');await i.evaluate(el=>globalThis.oldInput=el);await p.locator('#probe-leave').click();await expect(p.locator('#outside')).toBeVisible();await p.locator('#outside').focus();
 const observation=await p.evaluate(async()=>{const before=__prontoStore.answer('search')[0].destination;oldInput.value='detached';oldInput.dispatchEvent(new Event('input',{bubbles:true}));oldInput.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));await __prontoStore.patch('interaction_destination_state',[{key:'filters',changes:{draft:'post-disposal'}}]);return {before,after:__prontoStore.answer('search')[0].destination}});
 expect(observation.after).toBe(observation.before);await p.waitForTimeout(100);expect(await p.evaluate(()=>oldInput.value)).toBe('detached');await expect(p.locator('#outside')).toBeFocused()}]
];
try {
 for(const mode of ['baseline','ariakit']) {
  const root=resolve('site',mode);
  const server=http.createServer(async(req,res)=>{
   const pathname=new URL(req.url,'http://localhost').pathname;
   const path=resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
   if(!path.startsWith(root+'/')){res.writeHead(403);res.end();return;}
   try{const body=await readFile(path);res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp'})[extname(path)]??'application/octet-stream');res.end(body)}
   catch(e){if(e.code!=='ENOENT')throw e;res.writeHead(404);res.end()}
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try{for(const [name,run]of cases){
   const page=await browser.newPage();page.setDefaultTimeout(8000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
   const result={mode,name,passed:false};
   try{await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle'});const w=page.locator('[data-widget=destination]'),i=w.getByRole('combobox');await run(page,w,i);expect(errors).toEqual([]);result.passed=true;if(name==='keyboard-selection'){await i.fill('Comporta');await expect(w.getByRole('option',{name:'Comporta',exact:true})).toBeVisible();await w.scrollIntoViewIfNeeded();const a=await w.boundingBox(),b=await w.getByRole('option',{name:'Comporta',exact:true}).boundingBox();await page.screenshot({path:`${mode}.png`,clip:{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.max(a.x+a.width,b.x+b.width)-Math.min(a.x,b.x),height:Math.max(a.y+a.height,b.y+b.height)-Math.min(a.y,b.y)}});}}
   catch(e){result.error=String(e);result.pageErrors=errors;}
   results.push(result);console.log(mode,name,result.passed);await page.close();
  }}finally{await new Promise(r=>server.close(r));}
 }
}finally{await browser.close();await writeFile('browser-results.json',JSON.stringify(results,null,2)+'\n');}
if(results.some(r=>!r.passed))process.exitCode=1;
