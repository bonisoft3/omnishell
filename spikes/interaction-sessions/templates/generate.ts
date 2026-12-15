import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {parseHTML, NodeFilter} from 'linkedom';
import {parseFragment, serialize} from 'npm:parse5@7.3.0';
const boot=parseHTML('<html><body></body></html>');
Object.assign(globalThis,{document:boot.document,NodeFilter,HTMLElement:boot.HTMLElement,customElements:boot.customElements,Document:boot.Document,CSSStyleSheet:boot.CSSStyleSheet});
const {templateBoundary}=await import('../../lit-frontend/boundary.ts');
const {generateApproval}=await import('../../lit-frontend/approval.ts');
const {render}=await import('@lit-labs/ssr');
const {collectResultSync}=await import('@lit-labs/ssr/lib/render-result.js');
const marker='__OptionLabelBinding__';
const children=(node:any)=>node.content?.childNodes??node.childNodes??[];
function walk(node:any,visit:(node:any)=>void){visit(node);for(const child of children(node))walk(child,visit)}
const attr=(node:any,name:string)=>node.attrs?.find((entry:any)=>entry.name===name)?.value;

export async function compileSlot(source:string){
 const boundary=await templateBoundary(source,await generateApproval(source));
 const fragment=parseFragment(collectResultSync(render(boundary.evaluate({name:marker,goals:0}))));
 let bindings=0;
 walk(fragment,node=>{
  if(node.tagName&&!['span','strong','small','em'].includes(node.tagName))throw Error('Option decoration must remain noninteractive phrasing');
  if(node.attrs?.some((a:any)=>a.value.includes(marker)))throw Error('Binding must occupy a child text position');
  if(node.childNodes)node.childNodes=node.childNodes.flatMap((child:any)=>{
   if(child.nodeName==='#comment')return [];
   if(child.nodeName==='#text'&&child.value.includes(marker)){
    if(child.value!==marker)throw Error('Binding must occupy a whole child text position');
    bindings++;
    const span=parseFragment('<span data-text="{label}"></span>').childNodes[0];span.parentNode=node;return [span];
   }
   return [child];
  });
 });
 if(bindings!==1)throw Error('Option label binding must occur exactly once and stay unchanged');
 return serialize(fragment);
}
export function decorate(markup:string,slot:string){
 const document=parseFragment(markup);let options=0;
 const contracts:any[]=[];
 walk(document,node=>{if(attr(node,'data-machine'))contracts.push(attr(node,'data-machine'))});
 walk(document,node=>{
  if(attr(node,'role')!=='option')return;
  if(attr(node,'data-text')!=='{label}')throw Error('Unknown option label contract');
  const protectedAttrs=node.attrs.filter((a:any)=>a.name!=='data-text');
  node.attrs=protectedAttrs;
  node.childNodes=parseFragment(slot).childNodes;for(const child of node.childNodes)child.parentNode=node;
  options++;
 });
 if(!options)throw Error('No packaged option slots');
 const output=serialize(document), after:any[]=[];
 walk(parseFragment(output),node=>{if(attr(node,'data-machine'))after.push(attr(node,'data-machine'))});
 assert.deepEqual(after,contracts);
 return {output,options,machines:contracts.length};
}
if(import.meta.main){
 const source=await Deno.readTextFile(new URL('./option.jessie',import.meta.url));
 const slot=await compileSlot(source);
 for(const invalid of [
  source.replace('${bindings.name}','${bindings.name.toUpperCase()}'),
  source.replace('<strong>${bindings.name}</strong>','<a href="/">${bindings.name}</a>'),
  source.replace('${bindings.name}','constant'),
 ])await assert.rejects(compileSlot(invalid));
 const input=await Deno.readTextFile(new URL('../../../../../apps/elsewhere-pronto-packaged/shell/screens/discover.html',import.meta.url));
 const result=decorate(input,slot);
 const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
 const config=await Deno.readTextFile(new URL('./source/shell/shell.json',import.meta.url));
 await Deno.writeTextFile(new URL('./source/shell/screens/discover.html',import.meta.url),result.output);
 const stylesheet=new URL('./source/shell/screens/discover.css',import.meta.url);
 await Deno.writeTextFile(stylesheet,await Deno.readTextFile(stylesheet)+'\n[role=option] .option-mark{float:right;font-size:1.4em}[role=option] .option-copy{display:flex;flex-direction:column;gap:.25rem}[role=option] small{font-size:.68rem;letter-spacing:.04em;opacity:.65}\n');
 await Deno.writeTextFile(new URL('./generation-results.json',import.meta.url),JSON.stringify({sha256:{template:digest(source),inputMarkup:digest(input),outputMarkup:digest(result.output),config:digest(config)},options:result.options,machinesUnchanged:result.machines,negativeCases:3,runtimeAdditions:0,slot},null,2)+'\n');
}
