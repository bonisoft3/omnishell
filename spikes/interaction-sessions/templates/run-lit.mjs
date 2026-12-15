import http from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
const root=new URL('../../lit-frontend/',import.meta.url);
const files={};
for(const file of ['attributes-page.html','attributes.bundle.js','attributes-fixture.json'])files['/'+file]=await readFile(new URL(file,root));
files['/']=files['/attributes-page.html'];
files['/vendor/ses.umd.min.js']=await readFile(new URL('../../../interpreter/vendor/ses.umd.min.js',import.meta.url));
const server=http.createServer((req,res)=>{const name=new URL(req.url,'http://localhost').pathname;if(!(name in files)){res.writeHead(404);res.end(name);return}res.setHeader('Content-Type',name.endsWith('.js')?'text/javascript':name.endsWith('.json')?'application/json':'text/html');res.end(files[name])});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch(),page=await browser.newPage();
const errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
 await page.goto(`http://127.0.0.1:${server.address().port}`);
 await page.waitForFunction(()=>globalThis.probe);
 await expect(page.locator('main > span')).toHaveClass('idle');
 await expect(page.locator('main > span')).toHaveAttribute('title','Ada');
 await expect(page.locator('main > span')).toHaveText('Ada');
 expect(await page.evaluate(()=>probe.same)).toBe(true);
 const hostile='" onclick="attack <script>bad</script>';
 await page.evaluate(name=>probe.admit(name),hostile);
 await expect(page.locator('main > span')).toHaveAttribute('title',hostile);
 await expect(page.locator('main > span')).toHaveText(hostile);
 await expect(page.locator('main [onclick], main script')).toHaveCount(0);
 expect(errors).toEqual([]);
 await writeFile(new URL('./lit-browser-results.json',import.meta.url),JSON.stringify({passed:true,browser:browser.version(),nodePreserved:true,derivedClassUpdated:true,hostileValueEscaped:true,scope:'SES approved template and official Lit SSR hydration; isolated leaf, not whole Omnishell browser integration',errors},null,2)+'\n');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
