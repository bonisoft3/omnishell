import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { parseHTML } from 'linkedom';
import '../../interpreter/vendor/ses.umd.min.js';
import { evaluateCaged } from '../../interpreter/jessie.js';
const source = await readFile(new URL('./reactive.bundle.js', import.meta.url), 'utf8');
const initial = { title: 'Players', show: true, players: [{ id: 'p1', name: 'Jude', goals: 2 }] };

test('actual SES boundary exposes required capabilities instead of assuming generated code is Jessie', async () => {
  const { document } = parseHTML('');
  const bare = await evaluateCaged(source + ';SolidSpike;');
  assert.throws(() => bare.mount(document, initial, () => {}), /structuredClone/);
  const copyOnly = await evaluateCaged(source + ';SolidSpike;', { structuredClone });
  assert.throws(() => copyOnly.mount(document, initial, () => {}), /queueMicrotask/);
});

test('bundled unchanged compiler/runtime executes in actual SES with explicit capabilities', async () => {
  const { document, Event } = parseHTML('');
  const { api, ambient } = await evaluateCaged(
    source + ';({api:SolidSpike,ambient:[typeof document,typeof fetch,typeof process]});',
    { structuredClone, queueMicrotask },
  );
  assert.equal(JSON.stringify(ambient), '["undefined","undefined","undefined"]');
  let dispatched = 0;
  const host = api.mount(document, initial, () => { dispatched++; });
  const row = host.root.querySelector('li');
  try {
    host.admit({ ...initial, title: 'Updated' });
    assert.equal(host.root.querySelector('h2').textContent, 'Updated');
    assert.equal(host.root.querySelector('li'), row);
    host.root.querySelector('button').dispatchEvent(new Event('click'));
    assert.equal(dispatched, 1);
    const mutations = host.mutations;
    await Promise.resolve();
    assert.equal(host.mutations, mutations);
  } finally { host.stop(); }
  assert.throws(() => host.admit(initial), /Disposed/);
});

test('opaque host handles preserve DOM confinement inside the actual SES boundary', async () => {
  const { document, Event } = parseHTML('');
  const api = await evaluateCaged(source + ';SolidSpike;', { structuredClone, queueMicrotask });
  const host = api.mountEscape(document, initial);
  try {
    const mutations = host.mutations;
    assert.throws(() => host.root.firstChild.dispatchEvent(new Event('click')), /extensible|read only|Cannot add/);
    assert.equal(host.root.textContent, 'Before');
    assert.equal(host.mutations, mutations);
  } finally { host.stop(); }
});
