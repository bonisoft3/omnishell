import 'ses';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
lockdown();
const candidate=new Compartment().evaluate(JSON.parse(await readFile('navigation-source.json','utf8')));
const native=new Compartment().evaluate(await readFile('source/baseline/shell/handlers/interaction_destination_move.js','utf8'));
let checked=0;const failures=[];
for(let count=0;count<=4;count++)for(let mask=0;mask<2**count;mask++){
 const options=Array.from({length:count},(_,i)=>({id:String(i),label:`Item ${i}`,disabled:!!(mask&(1<<i))}));
 for(const source of ['all','enabled'])for(const active of ['',...options.map(x=>x.id),'missing'])for(const params of [{edge:'first'},{edge:'last'},{direction:1},{direction:-1}]){
  const context={items:[{active,all:options,enabled:options.filter(item=>!item.disabled)}]},arg={...params,source};
  const expected=native(harden({context}),harden(arg));
  const actual=candidate(harden({context}),harden(arg));
  checked++;
  if(actual!==expected)failures.push({options,active,params,expected,actual});
 }
}
await writeFile('navigation-results.json',JSON.stringify({checked,failures},null,2)+'\n');
assert.equal(failures.length,0,JSON.stringify(failures.slice(0,3)));
console.log(`${checked} navigation comparisons pass`);
