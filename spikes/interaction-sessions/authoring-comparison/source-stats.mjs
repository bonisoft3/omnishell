import {readdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,dirname,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const ignored=new Set(['node_modules','dist','.git','.cache','test-results','playwright-report']);
async function files(dir){const out=[];for(const e of await readdir(dir,{withFileTypes:true})){if(ignored.has(e.name))continue;const p=resolve(dir,e.name);if(e.isDirectory())out.push(...await files(p));else out.push(p)}return out}
const result={};
for(const arm of ['native','sdk','react']){
 const all=await files(resolve(here,arm));const rows=[];
 for(const path of all){const extension=extname(path);if(!['.js','.mjs','.jsx','.ts','.tsx','.css','.html','.json','.py'].includes(extension)||path.endsWith('package-lock.json')||path.endsWith('pnpm-lock.yaml'))continue;const source=await readFile(path,'utf8');rows.push({path:path.slice(resolve(here,arm).length+1),bytes:Buffer.byteLength(source),lines:source.split('\n').length,extension})}
 result[arm]={files:rows,totalBytes:rows.reduce((n,r)=>n+r.bytes,0),note:'Includes author build/config/generation code; generated inputs may duplicate source. Not a complexity or safety score.'};
}
await writeFile(resolve(here,'evidence/source-stats.json'),JSON.stringify(result,null,2)+'\n');
