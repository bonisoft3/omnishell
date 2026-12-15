import {strict as assert} from 'node:assert';
import {interactionCases} from './interaction-cases.js';

Deno.test('interaction traces come from emitted option order, enabled rows and output binding', () => {
 const base={state:{table:'ui',id:'the'},options:{table:'options'},output:{table:'bound',id:'choice',field:'value',writes:'count'},optionPrefix:'item-'};
 const options=[{id:'b',label:'Beta',order:2,groupOrder:0,disabled:false,owner:'the'},{id:'a',label:'A',order:1,groupOrder:0,disabled:true,owner:'the'},{id:'c',label:'C',order:3,groupOrder:1,disabled:false,owner:'the'}];
 options.push({id:'foreign',label:'Foreign',order:0,groupOrder:0,disabled:false,owner:'other'});
 const config={interactions:{destination:{...base,kind:'combobox'}},seed:{options,bound:[{id:'choice',value:'b',count:0}]}};
 const cases=interactionCases(config);
 assert.deepEqual(cases.map(c=>c.name),['destination:b:remove-before-commit','destination:b:disable-before-commit','destination:c:remove-before-commit','destination:c:disable-before-commit']);
 assert(cases.every(c=>c.expected==='b'&&c.initialWrites===0));
 const ranges=interactionCases({...config,interactions:{amenities:{...base,kind:'multiselect'}}});
 assert.deepEqual(ranges.map(c=>[c.target.id,c.arrows,c.rangeKey,c.expected]),[['b',0,'ArrowDown',['b']],['c',1,'ArrowUp',['c']]]);
});

Deno.test('an empty author declaration cannot report generated conformance',()=>{
 assert.throws(()=>interactionCases({}),/No seeded/);
});
