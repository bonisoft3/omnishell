import {chromium} from '../../../components/ui-sdk/node_modules/@playwright/test/index.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const targets={native:{port:4311,panel:'panel-2'},sdk:{port:4312,panel:'panel-1'},react:{port:4313,panel:'panel-3'}};
const requested=process.argv.slice(2);const browser=await chromium.launch({headless:true});
try{
 for(const [arm,target] of Object.entries(targets).filter(([arm])=>!requested.length||requested.includes(arm))){
  const evidence={arm,at:new Date().toISOString(),views:[]};
  for(const [name,viewport] of [['desktop',{width:1440,height:1000}],['mobile',{width:390,height:844}]]){
   const context=await browser.newContext({viewport});const page=await context.newPage();const errors=[];
   page.on('pageerror',e=>errors.push({type:'pageerror',message:e.message}));page.on('console',m=>{if(m.type()==='error')errors.push({type:'console',message:m.text()})});
   await page.goto(`http://127.0.0.1:${target.port}`,{waitUntil:'networkidle',timeout:60000});
   await page.locator('h1').first().waitFor({state:'visible',timeout:30000});
   if(await page.evaluate(()=>('__prontoLive' in globalThis)))await page.waitForFunction(()=>__prontoLive===true,{},{timeout:30000});
   await page.evaluate(()=>document.fonts.ready);
   await mkdir(resolve(here,'evidence'),{recursive:true});
   await page.screenshot({path:resolve(here,`evidence/${target.panel}-${name}.png`),fullPage:true});
   await page.screenshot({path:resolve(here,`evidence/${target.panel}-${name}-viewport.png`)});
   await writeFile(resolve(here,`evidence/${arm}-${name}.aria.txt`),await page.locator('body').ariaSnapshot());
   evidence.views.push({name,viewport,errors,metrics:await page.evaluate(()=>({scrollWidth:document.documentElement.scrollWidth,viewport:innerWidth,buttons:document.querySelectorAll('button').length,title:document.title}))});
   await context.close();
  }
  await writeFile(resolve(here,`evidence/${arm}-capture.json`),JSON.stringify(evidence,null,2)+'\n');
 }
}finally{await browser.close()}
