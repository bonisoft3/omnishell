import {cp,rm} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const directory=dirname(fileURLToPath(import.meta.url));
const root=resolve(directory,'../../../../..');
const source=resolve(directory,'source'),site=resolve(directory,'site');
for(const path of [source,site])await rm(path,{recursive:true,force:true});
await cp(resolve(root,'apps/elsewhere-pronto-packaged'),source,{recursive:true});
function run(args){const result=spawnSync('deno',args,{cwd:root,stdio:'inherit'});if(result.error)throw result.error;if(result.status!==0)throw Error(`deno exited ${result.status}`)}
run(['run','-A','--config','plugins/omnishell/spikes/lit-frontend/deno.json','--conditions=browser','--no-check',resolve(directory,process.argv.includes('--native')?'materialize-native.ts':'generate.ts')]);
run(['run','-A','--config','plugins/pronto/bundle/deno.json','plugins/pronto/bundle/bundle.ts',source,'--omnishell',resolve(root,'plugins/omnishell'),'--mecha',resolve(root,'libraries/mecha'),'--out',site]);
await cp(resolve(source,'assets'),resolve(site,'assets'),{recursive:true});
