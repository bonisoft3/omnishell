import {chromium,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
const browser=await chromium.launch();const results=[];
try{for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
 const page=await browser.newPage({viewport});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(process.argv[2]??'http://127.0.0.1:4217',{waitUntil:'networkidle'});
 const widget=page.locator('[data-widget=destination]'),input=widget.getByRole('combobox');
 await expect(input).toBeVisible();await input.fill('Crete');await input.press('Home');await input.press('Enter');
 const output=()=>page.evaluate(()=>__prontoStore.answer('search')[0]);
 await expect.poll(async()=>(await output()).destination).toBe('corte-oliva');
 await input.fill('Comporta');await widget.getByRole('option',{name:'Comporta',exact:true}).locator('strong').click();
 await expect.poll(async()=>(await output()).destination).toBe('casa-brisa');
 await expect(input).toBeFocused();
 const pool=page.locator('[data-widget=amenities]').getByRole('option',{name:'Pool',exact:true});
 await pool.locator('.option-mark').click();
 await expect.poll(async()=>(await output()).amenities).toContain('pool');
 await expect(pool).toHaveAttribute('aria-selected','true');
 await expect(pool.locator('strong')).toHaveText('Pool');
 expect(errors).toEqual([]);
 await page.locator('[data-widget=amenities]').screenshot({path:new URL(`./selection-${viewport.width}.png`,import.meta.url).pathname});
 results.push({viewport,keyboardCommit:true,nestedPointerCommit:true,derivedAria:true,errors});
 await page.close();
}}finally{await browser.close()}
await writeFile(new URL('./packaged-browser-results.json',import.meta.url),JSON.stringify(results,null,2)+'\n');
