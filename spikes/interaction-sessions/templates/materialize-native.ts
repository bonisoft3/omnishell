import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import {parseFragment} from "npm:parse5@7.3.0";
import {materializeInteractions} from "../../../../pronto/interaction-components.ts";
const app=new URL('./source/',import.meta.url);
const html=new URL('shell/screens/discover.html',app);
const before=await Deno.readTextFile(html);
function contracts(markup:string){
 const result:unknown[]=[];
 const visit=(node:any)=>{
  const chart=node.attrs?.find((entry:any)=>entry.name==='data-machine');
  if(chart)result.push(JSON.parse(chart.value));
  for(const child of node.content?.childNodes??node.childNodes??[])visit(child);
 };visit(parseFragment(markup));return result;
}
await Deno.mkdir(new URL('shell/templates/',app),{recursive:true});
await Deno.copyFile(new URL('./native-option.html',import.meta.url),new URL('shell/templates/option.html',app));
await Deno.writeTextFile(new URL('template-decoration.cue',app),'package elsewhere_pronto_packaged\ncode: surface: interactions: {destination: templates: option: src: "shell/templates/option.html", amenities: templates: option: src: "shell/templates/option.html"}\n');
await materializeInteractions(fileURLToPath(app));
const after=await Deno.readTextFile(html);
assert.deepEqual(contracts(after),contracts(before));
await materializeInteractions(fileURLToPath(app));
assert.equal(await Deno.readTextFile(html),after);
assert(after.includes('class="option-copy"'));
assert(!after.includes('<slot'));
const template=new URL('shell/templates/option.html',app);
const outside=await Deno.makeTempFile();
try{
 await Deno.writeTextFile(outside,'<slot name="label"></slot>');
 await Deno.remove(template);
 await Deno.symlink(outside,template);
 await assert.rejects(materializeInteractions(fileURLToPath(app)),/must stay inside the app/);
}finally{
 await Deno.remove(template);
 await Deno.copyFile(new URL('./native-option.html',import.meta.url),template);
 await Deno.remove(outside);
}
await materializeInteractions(fileURLToPath(app));
assert.equal(await Deno.readTextFile(html),after);
const guide=await Deno.readTextFile(new URL('../../../../pronto/docs/interaction-components.md',import.meta.url));
const selectionExample=guide.split('## Read the committed selection')[1]?.match(/```html\n([\s\S]*?)```/)?.[1];
assert.ok(selectionExample,'The component guide must provide the executable selection example');
const screen=await Deno.readTextFile(html);
await Deno.writeTextFile(html,screen.replace('<header',selectionExample+'<header'));
const css=new URL('shell/screens/discover.css',app);
await Deno.writeTextFile(css,await Deno.readTextFile(css)+'\n[role=option] .option-mark{float:right;font-size:1.4em}[role=option] .option-copy{display:flex;flex-direction:column;gap:.25rem}[role=option] small{font-size:.68rem;letter-spacing:.04em;opacity:.65}\n');
await Deno.writeTextFile(new URL('./native-generation-results.json',import.meta.url),JSON.stringify({generator:'materializeInteractions',machinesPreserved:contracts(after).length,idempotent:true,externalSymlinkRefused:true,runtimeAdditions:0},null,2)+'\n');
