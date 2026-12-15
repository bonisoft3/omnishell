import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {createStore} from './store.js';
const store=await createStore();let notifications=0;
const check=()=>{const row=store.answer('ui')[0];assert.equal(row.candidateDraft,row.draft);const filtered=row.all.filter(option=>option.label.toLowerCase().includes(row.draft.toLowerCase()));assert.deepEqual(row.candidates.map(option=>option.id),filtered.map(option=>option.id));assert.deepEqual(row.enabled.map(option=>option.id),filtered.filter(option=>!option.disabled).map(option=>option.id));notifications++};
const unsubscribe=store.subscribe('ui',check);
for(const draft of ['','e','Nu','missing','%','']){await store.write('ui',[{key:'the',row:{draft}}]);check()}
await store.changeOption('item-3',{disabled:true});await store.removeOption('item-0');
const final=store.answer('ui')[0];assert.equal(final.enabled.some(option=>option.id==='item-3'),false);assert.equal(final.all.some(option=>option.id==='item-0'),false);
assert.equal(store.writes.length,0);unsubscribe();await store.dispose();
await writeFile('published/store-results.json',JSON.stringify({passed:true,checks:notifications,contract:'Every subscribed UI publication and every returned local write has matching draft/candidates/enabled facts; no custom wake.'},null,2)+'\n');
