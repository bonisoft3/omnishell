import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {interpretScreen} from '../interpreter/screen.js';

for (const nested of [false, true]) Deno.test(`cached ${nested ? 'nested' : 'root'} machine accepts its first resumed event before revalidation`, async () => {
  const {document, Event} = parseHTML('<html><head></head><body><main id="mount"></main></body></html>');
  const saved = {document: globalThis.document, fetch: globalThis.fetch};
  globalThis.document = document;
  const commits = value => ({on:{'change@commit':{effect:{op:'upsert',entity:'output',values:{id:'one',value}}}}});
  const machine = {field:'phase',initial:'ready',states:{
    ready:commits('stale'), changed:commits({type:'event',params:{field:'value'}}),
  }};
  const content = `<div data-live="state" data-filter="id=eq.one" data-phase="{phase}" data-machine='${JSON.stringify(machine)}'><input id="commit"></div>`;
  const html = `<section data-screen="example">${nested ? `<div data-live="parent" data-filter="id=eq.one">${content}</div>` : content}</section>`;
  globalThis.fetch = async url => new Response(String(url).endsWith('.css') ? '' : html);
  const rows = {state:[{id:'one',phase:'ready'}],parent:[{id:'one'}]};
  const writes = [];
  const deferred = Promise.withResolvers();
  let revalidating = false, active = true, handle;
  const store = {
    answer: table => rows[table] ?? [],
    query: async table => {if (revalidating) await deferred.promise; return rows[table] ?? [];},
    subscribe: () => () => {},
    upsertBy: async (table, row) => {writes.push({table,row});},
  };
  const fire = () => {const input=document.getElementById('commit'); input.value='null';input.dispatchEvent(new Event('change',{bubbles:true}));};
  try {
    handle = await interpretScreen(document.getElementById('mount'), 'http://localhost/', {screen:'example',files:{html:'example.html',css:'example.css',handlers:[]}}, store, {}, {mutationActive:()=>active});
    await handle.pause();
    fire();
    assert.equal(writes.length,0);
    rows.state = [{id:'one',phase:'changed'}];
    assert.equal(document.querySelector('[data-machine]').getAttribute('data-phase'),'ready');
    revalidating = true;
    let ready = false, refreshed = false;
    const resuming = handle.resume({onInteractionReady(){ready=true;fire();}}).then(()=>{refreshed=true;});
    assert.equal(ready,true);
    assert.equal(refreshed,false);
    assert.deepEqual(writes,[{table:'output',row:{id:'one',value:'null'}}]);
    deferred.resolve();
    await resuming;
    await handle.settle();
    assert.equal(writes.length,1);
    await handle.pause();
    active = false;
    await handle.resume({onInteractionReady:fire});
    assert.equal(writes.length,1);
    handle.stop();
    await handle.resume({onInteractionReady:fire});
    fire();
    assert.equal(writes.length,1);
  } finally {
    deferred.resolve();
    handle?.stop();
    globalThis.document=saved.document;
    globalThis.fetch=saved.fetch;
  }
});


for (const nested of [false, true]) for (const leave of ['pause', 'stop']) {
  Deno.test(`readiness ${leave} cannot resubscribe a ${nested ? 'nested' : 'root'} region`, async () => {
    const {document} = parseHTML('<html><head></head><body><main id="mount"></main></body></html>');
    const saved = {document: globalThis.document, fetch: globalThis.fetch};
    globalThis.document = document;
    const content = '<div data-live="row" data-filter="id=eq.one"><span data-text="{id}"></span></div>';
    const html = `<section data-screen="example">${nested ? `<div data-live="parent" data-filter="id=eq.one">${content}</div>` : content}</section>`;
    globalThis.fetch = async url => new Response(String(url).endsWith('.css') ? '' : html);
    let subscriptions = 0, reads = 0, handle;
    const store = {
      query: async () => { reads++; return [{id:'one'}]; },
      subscribe: () => { subscriptions++; return () => { subscriptions--; }; },
    };
    try {
      handle = await interpretScreen(document.getElementById('mount'), 'http://localhost/', {screen:'example',files:{html:'example.html',css:'example.css',handlers:[]}}, store);
      await handle.pause();
      const before = reads;
      assert.equal(subscriptions, 0);
      await handle.resume({onInteractionReady(){handle[leave]();}});
      assert.equal(subscriptions, 0);
      assert.equal(reads, before);
      if (leave === 'pause') {
        await handle.resume();
        assert.equal(subscriptions, nested ? 2 : 1);
      }
    } finally {
      handle?.stop();
      globalThis.document = saved.document;
      globalThis.fetch = saved.fetch;
    }
  });
}
