import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { readFile } from 'node:fs/promises';
import { zagComboboxRows } from './combobox.js';
const source = await readFile(new URL('screen.html', import.meta.url), 'utf8');
test('invalid data fails before starting browser services', () => {
 const {document}=parseHTML(source);
 const row=document.querySelector('template').content.querySelector('article');
 const slot=zagComboboxRows().create(row,'job');
 assert.throws(()=>slot.admit({id:'j1',choice:'missing',options:[]}),/Invalid combobox choice/);
 assert.throws(()=>slot.admit({id:'j1',choice:'',options:[{value:'a',label:'A'},{value:'a',label:'B'}]}),/Invalid combobox choice/);
 assert.throws(()=>slot.admit({id:'j1',choice:'',options:[{value:'a',label:()=>document}]}),/Invalid combobox option/);
 assert.throws(()=>slot.admit({id:'j1',choice:'',options:Array.from({length:301},(_,i)=>({value:String(i),label:String(i)}))}),/Invalid combobox data/);
 assert.throws(()=>slot.admit({id:'j1',choice:'',options:[null]}),/Invalid combobox option/);
 for (const id of [undefined, null, '', 'x'.repeat(65), 1]) {
  assert.throws(()=>slot.admit({id,choice:'',options:[]}),/Invalid combobox data/);
 }
 assert.throws(()=>slot.admit(null),/Invalid combobox data/);
 assert.equal(row.querySelector('[data-scope]'),null);
 slot.dispose();
 assert.throws(()=>slot.admit({id:'j1',choice:'',options:[]}),/Disposed/);
});
test('incomplete static parts fail before creating a machine', () => {
 const {document}=parseHTML(source);
 const row=document.querySelector('template').content.querySelector('article');
 row.querySelector('input').remove();
 assert.throws(()=>zagComboboxRows().create(row,'job'),/Missing combobox part: input/);
});
