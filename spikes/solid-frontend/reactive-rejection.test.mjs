import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';
import { LocalSignal } from './reactive.compiled.mjs';
import { mountReactive } from './reactive-host.mjs';
test('an autonomous Solid signal cannot mutate through the host outside admission', () => {
  const { document, Event } = parseHTML('');
  const host = mountReactive(LocalSignal, {}, () => {}, document);
  try {
    assert.throws(() => host.root.firstChild.dispatchEvent(new Event('click')), /outside an admitted/);
    assert.equal(host.root.textContent, '0');
  } finally { host.stop(); }
});

