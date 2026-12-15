import http from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,expect} from '@playwright/test';
const results=[];
if(process.argv[2]&&!['baseline','ariakit'].includes(process.argv[2]))throw Error('Invalid mode');
const browser=await chromium.launch();
const cases=[
 ['keyboard-selection',async(p,w,i)=>{await i.fill('Crete');await i.press('ArrowDown');await i.press('Enter');await expect.poll(()=>p.evaluate(()=>__prontoStore.answer('search')[0].destination)).toBe('corte-oliva');await expect(i).toBeFocused()}],
 ['pointer-selection',async(p,w,i)=>{await i.fill('Comporta');await w.getByRole('option',{name:'Comporta',exact:true}).click();await expect.poll(()=>p.evaluate(()=>__prontoStore.answer('search')[0].destination)).toBe('casa-brisa');await expect(i).toBeFocused()}],
 ['disabled-option',async(p,w,i)=>{await p.evaluate(()=>__prontoStore.patch('places',[{key:'casa-brisa',changes:{disabled:true}}]));await i.fill('Comporta');const option=w.getByRole('option',{name:'Comporta',exact:true});await expect(option).toHaveAttribute('aria-disabled','true');await i.press('ArrowDown');await i.press('Enter');expect(await p.evaluate(()=>__prontoStore.answer('search')[0].destination)).toBe('')}],
 ['active-removal',async(p,w,i)=>{await i.fill('Crete');await i.press('ArrowDown');await expect(i).toHaveAttribute('aria-activedescendant',/.+/);await p.evaluate(()=>__prontoStore.drop('places',['corte-oliva']));await expect(w.getByRole('option',{name:'Crete',exact:true})).toHaveCount(0);await i.press('Enter');expect(await p.evaluate(()=>__prontoStore.answer('search')[0].destination)).toBe('');await i.fill('Comporta');await i.press('ArrowDown');await i.press('Enter');await expect.poll(()=>p.evaluate(()=>__prontoStore.answer('search')[0].destination)).toBe('casa-brisa')}],
 ['external-reset',async(p,w,i)=>{await i.fill('Crete');await i.press('ArrowDown');await i.press('Enter');await expect.poll(()=>p.evaluate(()=>__prontoStore.answer('search')[0].destination)).toBe('corte-oliva');await p.evaluate(()=>__prontoStore.patch('search',[{key:'filters',changes:{destination:''}}]));await i.fill('Comporta');await i.press('ArrowDown');await i.press('Enter');await expect.poll(()=>p.evaluate(()=>__prontoStore.answer('search')[0].destination)).toBe('casa-brisa')}],
 ['composition-no-commit',async(p,w,i)=>{await i.fill('Crete');await i.press('ArrowDown');await i.dispatchEvent('compositionstart');await i.dispatchEvent('keydown',{key:'Enter',code:'Enter',isComposing:true,keyCode:229});expect(await p.evaluate(()=>__prontoStore.answer('search')[0].destination)).toBe('');await i.dispatchEvent('compositionend');await i.press('Escape');await expect(i).toHaveAttribute('aria-expanded','false')}],
 ['cursor-preserved',async(p,w,i)=>{await i.fill('Cre');await i.evaluate(e=>{globalThis.retained=e;e.setSelectionRange(1,2)});await p.evaluate(()=>__prontoStore.patch('places',[{key:'casa-brisa',changes:{label:'Comporta updated'}}]));await expect(i).toHaveValue('Cre');expect(await i.evaluate(e=>[e===retained,e.selectionStart,e.selectionEnd])).toEqual([true,1,2])}],
 ['disposal-remount',async(p,w,i)=>{await i.fill('Crete');await i.evaluate(el=>globalThis.oldInput=el);await p.locator('#probe-leave').click();await expect(p.locator('#outside')).toBeVisible();await p.locator('#outside').focus();
 const observation=await p.evaluate(async()=>{const before=__prontoStore.answer('search')[0].destination;oldInput.value='detached';oldInput.dispatchEvent(new Event('input',{bubbles:true}));oldInput.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));await __prontoStore.patch('places',[{key:'casa-brisa',changes:{label:'Comporta updated'}}]);return {before,after:__prontoStore.answer('search')[0].destination}});
 expect(observation.after).toBe(observation.before);await p.waitForTimeout(100);expect(await p.evaluate(()=>oldInput.value)).toBe('detached');await expect(p.locator('#outside')).toBeFocused();await p.locator('#return').click();await expect(i).toBeVisible();await i.fill('Crete');await i.press('ArrowDown');await i.press('Enter');await expect.poll(()=>p.evaluate(()=>__prontoStore.answer('search')[0].destination)).toBe('corte-oliva')}],
 ['outside-dismissal',async(p,w,i)=>{await i.fill('Crete');await expect(i).toHaveAttribute('aria-expanded','true');await p.locator('h1').click();await expect(i).toHaveAttribute('aria-expanded','false');expect(await p.evaluate(()=>__prontoStore.answer('search')[0].destination)).toBe('')}],
 ['declared-write-only',async(p,w,i)=>{await i.fill('Crete');expect(await p.evaluate(()=>__prontoStore.answer('search')[0].destination)).toBe('');await i.press('ArrowDown');expect(await p.evaluate(()=>__prontoStore.answer('search')[0].destination)).toBe('');await i.press('Escape');expect(await p.evaluate(()=>__prontoStore.answer('search')[0].destination)).toBe('')}]
];
try {
 for(const mode of (process.argv[2] ? [process.argv[2]] : ['baseline','ariakit'])) {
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
   try{await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle'});const w=page.locator('[data-widget=destination]'),i=w.getByRole('combobox');await run(page,w,i);expect(errors).toEqual([]);result.passed=true;if(name==='keyboard-selection'){await i.fill('Comporta');await expect(w.getByRole('option',{name:'Comporta',exact:true})).toBeVisible();await w.evaluate(e=>e.scrollIntoView({block:'center'}));const a=await w.boundingBox(),b=await w.getByRole('option',{name:'Comporta',exact:true}).boundingBox();await page.screenshot({path:`${mode}.png`,clip:{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.max(a.x+a.width,b.x+b.width)-Math.min(a.x,b.x),height:Math.max(a.y+a.height,b.y+b.height)-Math.min(a.y,b.y)}});}}
   catch(e){result.error=String(e);result.pageErrors=errors;}
   results.push(result);console.log(mode,name,result.passed);await page.close();
  }}finally{await new Promise(r=>server.close(r));}
 }
}finally{await browser.close();await writeFile(process.argv[2] ? `${process.argv[2]}-results.json` : 'browser-results.json',JSON.stringify(results,null,2)+'\n');}
if(results.some(r=>!r.passed))process.exitCode=1;
