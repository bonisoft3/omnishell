import {cp,rm,readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../../../../..');
const source=resolve(here,'source');await rm(source,{recursive:true,force:true});
await cp(resolve(root,'apps/elsewhere-pronto-packaged'),source,{recursive:true});
const screenPath=resolve(source,'shell/screens/discover.html');
const originalScreen=await readFile(screenPath,'utf8');
const original=await readFile(resolve(source,'shell/hatches/interactions.js'),'utf8');
const candidateSource=await readFile(resolve(here,'candidate.js'),'utf8');
const candidate=(await build({entryPoints:[resolve(here,'candidate.js')],bundle:true,write:false,format:'esm',platform:'browser',alias:{'npm:tabster@8.8.1':'tabster'},absWorkingDir:here})).outputFiles[0].text;
const modes={roving:`import combo from './combobox-original.js';\nimport {attachRoving} from './candidate.js';\nexport default function(screen,context){const a=combo(screen,context),b=attachRoving(screen);return()=>{b();a()}}`,baseline:original,replacement:candidate,hybrid:`import original from './original.js';\nimport {attachFocus} from './candidate.js';\nexport default function(screen,context){const a=original(screen,context),b=attachFocus(screen);return()=>{b();a()}}`};
modes['roving-restored']=modes.roving.replace('attachRoving(screen)','attachRoving(screen,true)');
const requested=process.argv[2];
if(requested&&!Object.hasOwn(modes,requested))throw Error('Unknown mode '+requested);
for(const [mode,code]of Object.entries(modes)){
 if(requested&&requested!==mode)continue;
 let html=originalScreen;
 if(mode.startsWith('roving')){
  html=html.replace(/<button[^>]*id="amenities-option-\{id\}"[^>]*>/g,tag=>tag.replace('tabindex="-1"','tabindex="0"').replace(' data-active="{active}"',''));
  html=html.replace(/<div[^>]*id="amenities-list"[^>]*>/,tag=>tag.replace(' aria-activedescendant="{activeDom}"',''));
 }
 await writeFile(screenPath,html);
 await writeFile(resolve(source,'shell/hatches/combobox-original.js'),original.replaceAll('[data-component-kind]','[data-component-kind=combobox]'));
 await writeFile(resolve(source,'shell/hatches/implementation.js'),code);
 await writeFile(resolve(source,'shell/hatches/interactions.js'),`import implementation from './implementation.js';
export default function(screen,context){
 const local=new AbortController();let stopped=false;
 const dispose=implementation(screen,{...context,signal:local.signal});
 const stop=()=>{if(stopped)return;stopped=true;local.abort();dispose?.()};
 context.signal.addEventListener('abort',stop,{once:true});
 globalThis.__stopFocusProbe=stop;globalThis.__focusProbeScreen=screen;
 return stop;
}`);
 await writeFile(resolve(source,'shell/hatches/original.js'),original);
 await writeFile(resolve(source,'shell/hatches/candidate.js'),candidate);
 const result=spawnSync('deno',['run','-A','--config','plugins/pronto/bundle/deno.json','plugins/pronto/bundle/bundle.ts',source,'--omnishell',resolve(root,'plugins/omnishell'),'--mecha',resolve(root,'libraries/mecha'),'--out',resolve(here,'site',mode)],{cwd:root,stdio:'inherit'});
 if(result.error)throw result.error;if(result.status!==0)throw Error(`${mode} build exited ${result.status}`);
 await cp(resolve(source,'assets'),resolve(here,'site',mode,'assets'),{recursive:true});
}
await writeFile(resolve(here,'size-results.json'),JSON.stringify({baselineHostBytes:Buffer.byteLength(original),replacementHostBytes:Buffer.byteLength(candidateSource),candidateWithVendorBytes:Buffer.byteLength(candidate),note:'Host source only; replacement additionally bundles Tabster. Hybrid retains the original host and adds Tabster focus annotations.'},null,2)+'\n');
