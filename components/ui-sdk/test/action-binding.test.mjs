import assert from 'node:assert/strict';
import {test} from 'node:test';
import {bindAction} from '../../action-binding.js';

function fixture() {
  const source = new EventTarget();
  const owner = new AbortController();
  const calls = [];
  const dispose = bindAction({
    source, event: 'action', signal: owner.signal,
    decode: event => event.detail,
    actions: new Map([['save', () => calls.push('save')]]),
  });
  const fire = (key = 'save') => source.dispatchEvent(new CustomEvent('action', {detail: key, cancelable: true}));
  return {source, owner, calls, dispose, fire};
}

test('only declared actions dispatch, once per occurrence', async () => {
  const {calls, fire} = fixture();
  fire();
  fire('constructor');
  fire();
  await Promise.resolve();
  assert.deepEqual(calls, ['save', 'save']);
});

test('a later listener can cancel a queued action', async () => {
  const {source, calls, fire} = fixture();
  source.addEventListener('action', event => event.preventDefault());
  fire();
  await Promise.resolve();
  assert.deepEqual(calls, []);
});

for (const end of ['abort', 'dispose']) {
  test(end + ' drops pending and subsequent actions', async () => {
    const {owner, dispose, calls, fire} = fixture();
    fire();
    if (end === 'abort') owner.abort();
    else dispose();
    fire();
    await Promise.resolve();
    assert.deepEqual(calls, []);
  });
}
