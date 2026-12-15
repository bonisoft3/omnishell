import {mkdtemp,copyFile,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
const dir=await mkdtemp(join(tmpdir(),'native-contract-'));
try {await copyFile('native/contract.cue',join(dir,'contract.cue'));const data=execFileSync(process.env.CUE_BIN??'cue',['export','contract.cue','-e','program'],{cwd:dir});await writeFile('native/program.json',data)}finally{await rm(dir,{recursive:true})}
const {build}=await import('esbuild');
const built=await build({entryPoints:['native/transforms.js'],bundle:true,write:false,format:'iife',globalName:'Pure'});
await writeFile('native/transform-source.js',`export default ${JSON.stringify(built.outputFiles[0].text+'\nPure')};\n`);
await build({entryPoints:['native/browser.jsx'],bundle:true,outfile:'native/browser.bundle.js',format:'esm',platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
