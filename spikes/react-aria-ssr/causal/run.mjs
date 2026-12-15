import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
import {build} from 'esbuild';
import {chromium,expect} from '@playwright/test';
import {lifecycleCandidate} from './lifecycle-patch.mjs';
const patched=process.argv.includes('--patched');
const noEnd=process.argv.includes('--no-end');
const stable=process.argv.includes('--stable');
const candidate=lifecycleCandidate();
function instrument(path,source){
 const emit=fields=>`globalThis.__causalTrace?.push({${fields}});`;
 if(path.endsWith('/useComboBox.mjs'))source=source.replace('                state.commit();',emit(`kind:'enter',open:state.isOpen,focused:state.isFocused,key:state.selectionManager.focusedKey,selected:state.selectedKey,value:state.inputValue,collection:[...state.collection.getKeys()]`)+ '\n                state.commit();');
 if(path.endsWith('/useComboBoxState.mjs'))source=source.replace('        if (inputValue !== lastValue) {','        if (inputValue !== lastValue) {'+emit(`kind:'input-effect-clear',inputValue,lastValue,key:selectionManager.focusedKey`));
 if(path.endsWith('/useMultipleSelectionState.mjs'))source=source.replace("        setFocusedKey (k, childFocusStrategy = 'first') {", "        setFocusedKey (k, childFocusStrategy = 'first') {"+emit(`kind:'setFocusedKey',before:focusedKeyRef.current,after:k,stack:new Error().stack`));
 return source;
}
const instrumentation={name:'causal-instrumentation',setup(builder){
 if(patched)candidate.plugin.setup({onLoad(options,callback){builder.onLoad(options,async args=>{const result=await callback(args);return {...result,contents:instrument(args.path,result.contents)};});}});
 builder.onLoad({filter:/\/dist\/private\/(combobox|selection)\/(useComboBox|useComboBoxState|useMultipleSelectionState)\.mjs$/},async({path})=>({contents:instrument(path,await readFile(path,'utf8')),loader:'js',resolveDir:dirname(path)}));
 if(stable)builder.onLoad({filter:/\/component\.jsx$/},async({path})=>({contents:(await readFile(path,'utf8')).replace("export function Country", "const filter=(text,query)=>text.toLowerCase().includes(query.toLowerCase());\nexport function Country").replace('defaultFilter={(text,query) => text.toLowerCase().includes(query.toLowerCase())}','defaultFilter={filter}'),loader:'jsx',resolveDir:dirname(path)}));
}};
const revision=createHash('sha256').update(JSON.stringify({patched,stable,noEnd})).update((await Promise.all(['../react-aria-interaction/admission.js','component.jsx','adapter.jsx','ssr.jsx','package-lock.json','causal/run.mjs',...(patched?['causal/lifecycle-patch.mjs']:[])].map(p=>readFile(p)))).join('\n')).digest('hex');
const settings={bundle:true,format:'esm',target:'es2022',write:false,define:{__COUNTRY_REVISION__:JSON.stringify(revision),'process.env.NODE_ENV':'"production"'}};
const full=await build({...settings,platform:'browser',entryPoints:['browser.js'],plugins:[instrumentation]});await writeFile('browser.bundle.js',full.outputFiles[0].contents);
const ssr=await build({...settings,platform:'node',packages:'external',entryPoints:['ssr.jsx']});await writeFile('ssr.bundle.mjs',ssr.outputFiles[0].contents);
const {startServer}=await import('../server.mjs');const server=await startServer(),browser=await chromium.launch();
const results={patched,stable,noEnd,applied:candidate.applied,cases:{}};
try{for(const early of [true,false]){
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(server.url);await page.waitForFunction(()=>window.beginHydration);const input=page.locator('[data-id=j1] input');
 if(early)await input.fill('Cir');await page.evaluate(()=>{window.__causalTrace=[];document.addEventListener('scroll',e=>__causalTrace.push({kind:'scroll',target:e.target.nodeName,scrollY,active:document.activeElement?.id}),true);beginHydration();});await page.waitForFunction(()=>window.spike);
 if(early){if(!noEnd)await input.press('End');await input.press('r');}else await input.fill('Cirr');
 await expect(page.getByRole('option')).toHaveCount(1);await input.press('ArrowDown');
 const before=await input.evaluate(n=>({value:n.value,highlight:n.getAttribute('aria-activedescendant')}));await input.press('Enter');
 const outcome=await page.evaluate(()=>({choice:spike.store.rows[0].choice,writes:spike.store.writes,trace:__causalTrace}));
 results.cases[early?'early':'ordinary']={before,...outcome,errors};await page.close();
}}finally{await browser.close();await server.close();await writeFile(`causal/${patched?'patched':'baseline'}${stable?'-stable':''}${noEnd?'-no-end':''}.json`,JSON.stringify(results,null,2)+'\n');console.log(JSON.stringify(results,null,2));}
