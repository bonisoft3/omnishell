import {build} from 'esbuild';
import {cp,rm,readFile,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {gzipSync} from 'node:zlib';
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../../../../..');
const candidate=(await build({entryPoints:[resolve(here,'host.jsx')],bundle:true,minify:true,write:false,format:'esm',platform:'browser',define:{'process.env.NODE_ENV':'"production"'}})).outputFiles[0].text;
const machine={"field": "phase", "initial": "closed", "states": {"closed": {"on": {"change@vendor-commit": {"guard": "vendor_valid", "effect": {"op": "upsert", "entity": "search", "values": {"id": "filters", "destination": {"type": "event", "params": {"field": "value"}}}}}}}}};
const escape=value=>value.replaceAll('&','&amp;').replaceAll("'",'&#39;').replaceAll('"','&quot;');
for(const mode of ['baseline','ariakit']){
 const source=resolve(here,'source',mode);await rm(source,{recursive:true,force:true});await cp(resolve(root,'apps/elsewhere-pronto-packaged'),source,{recursive:true});
 const configPath=resolve(source,'shell/shell.json'),config=JSON.parse(await readFile(configPath,'utf8'));
 const screenPath=resolve(source,'shell/screens/discover.html');let html=await readFile(screenPath,'utf8');
 if(mode==='ariakit'){
  html=html.replace(/<!-- interaction:destination:start -->[\s\S]*?<!-- interaction:destination:end -->/,`<section data-widget="destination"><div data-live="interaction_destination_state" data-filter="id=eq.filters" data-machine='${escape(JSON.stringify(machine))}'><template data-item><input hidden id="vendor-commit" /></template></div><div id="vendor-root"></div></section>`);
  await writeFile(resolve(source,'shell/hatches/vendor.js'),candidate);
  const originalPath=resolve(source,'shell/hatches/interactions.js');
  await writeFile(originalPath,(await readFile(originalPath,'utf8')).replaceAll('[data-component-kind]','[data-component-kind=multiselect]'));
  config.hostDom.vendor={src:'shell/hatches/vendor.js',note:'Experimental vetted Ariakit host; only declared selection commits leave the widget.'};
  config.routes[0].hatches.push('vendor');
  config.routes[0].files.handlers=config.routes[0].files.handlers.filter(path=>!path.includes('interaction_destination_'));
  config.routes[0].files.handlers.push('shell/handlers/vendor_valid.js');
  await writeFile(resolve(source,'shell/handlers/vendor_valid.js'),`({context,event})=>{const row=context.items[0];return event.value!==row.choiceKey&&(event.value===''||row.all.some(item=>item.id===event.value&&!item.disabled));}`);
  const cssPath=resolve(source,'shell/screens/discover.css');
  await writeFile(cssPath,(await readFile(cssPath,'utf8'))+`\n.vendor-input{display:flex;gap:8px;align-items:center}.vendor-input input{min-width:0;flex:1;padding:16px;border:1px solid #bbb;border-radius:8px}.vendor-input button{padding:12px}.vendor-popup{z-index:20;background:white;border:1px solid #bbb;border-radius:8px;padding:8px;box-shadow:0 8px 24px #0002}.vendor-option{padding:12px;border-radius:4px;cursor:pointer}.vendor-option[data-active-item]{background:#d9ef88}.vendor-option[aria-disabled=true]{opacity:.45}#vendor-root>label{font-weight:600;display:block;margin-bottom:8px}\n`);
 }
 html=html.replace('</header>','<a id="probe-leave" data-route="probe">Leave</a></header>');await writeFile(screenPath,html);
 config.routes.push({path:'/probe',screen:'probe',ssr:'spa',states:['populated'],files:{html:'shell/screens/probe.html',css:'shell/screens/probe.css',handlers:[],adapters:[],shared:[]}});
 await writeFile(resolve(source,'shell/screens/probe.html'),'<section class="screen" data-screen="probe"><button id="outside">Outside</button><a data-route="discover" id="return">Return</a></section>');await writeFile(resolve(source,'shell/screens/probe.css'),'');
 await writeFile(configPath,JSON.stringify(config));
 const result=spawnSync('deno',['run','-A','--config','plugins/pronto/bundle/deno.json','plugins/pronto/bundle/bundle.ts',source,'--omnishell',resolve(root,'plugins/omnishell'),'--mecha',resolve(root,'libraries/mecha'),'--out',resolve(here,'site',mode)],{cwd:root,stdio:'inherit'});
 if(result.error)throw result.error;if(result.status!==0)throw Error(`build exited ${result.status}`);
 await cp(resolve(source,'assets'),resolve(here,'site',mode,'assets'),{recursive:true});
}
await writeFile(resolve(here,'size-results.json'),JSON.stringify({hostSourceBytes:(await readFile(resolve(here,'host.jsx'))).length,vendorBundleBytes:Buffer.byteLength(candidate),vendorGzipBytes:gzipSync(candidate).length,removedHandlerModules:14,note:'React and Ariakit included; shared native multiselect remains. No production tree-shaking or runtime performance claim.'},null,2)+'\n');
