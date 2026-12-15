import { build } from 'esbuild';
import { cp, rm, writeFile, readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../../../../..');
const bundled=await build({entryPoints:[resolve(here,'navigation.js')],bundle:true,format:'iife',globalName:'Navigation',write:false,minify:true,platform:'browser',define:{'process.env.NODE_ENV':'"production"'}});
const expression=`(()=>{${bundled.outputFiles[0].text};return Navigation.move;})()`;
await writeFile(resolve(here,'navigation-source.json'),JSON.stringify(expression));
for(const mode of ['baseline','ariakit']) {
 const source=resolve(here,'source',mode);
 await rm(source,{recursive:true,force:true});
 await cp(resolve(root,'apps/elsewhere-pronto-packaged'),source,{recursive:true});
 if(mode==='ariakit')await writeFile(resolve(source,'shell/handlers/interaction_destination_move.js'),expression);
 const configPath=resolve(source,'shell/shell.json');
 const config=JSON.parse(await readFile(configPath,'utf8'));
 config.routes.push({path:'/probe',screen:'probe',ssr:'spa',states:['populated'],files:{html:'shell/screens/probe.html',css:'shell/screens/probe.css',handlers:[],adapters:[],shared:[]}});
 await writeFile(configPath,JSON.stringify(config));
 await writeFile(resolve(source,'shell/screens/probe.html'),'<section class="screen" data-screen="probe"><button id="outside">Outside</button></section>');
 await writeFile(resolve(source,'shell/screens/probe.css'),'');
 const screenPath=resolve(source,'shell/screens/discover.html');
 await writeFile(screenPath,(await readFile(screenPath,'utf8')).replace('</header>','<a id="probe-leave" data-route="probe">Leave</a></header>'));
 const result=spawnSync('deno',['run','-A','--config','plugins/pronto/bundle/deno.json','plugins/pronto/bundle/bundle.ts',source,'--omnishell',resolve(root,'plugins/omnishell'),'--mecha',resolve(root,'libraries/mecha'),'--out',resolve(here,'site',mode)],{cwd:root,stdio:'inherit'});
 if(result.error)throw result.error;if(result.status!==0)throw Error(`build exited ${result.status}`);
 await cp(resolve(source,'assets'),resolve(here,'site',mode,'assets'),{recursive:true});
}
await writeFile(resolve(here,'size-results.json'),JSON.stringify({adapterBytes:(await readFile(resolve(here,'navigation.js'))).length,bundledExpressionBytes:Buffer.byteLength(expression),note:'Navigation only; existing host and chart retained. Full component model not adopted.'},null,2)+'\n');
