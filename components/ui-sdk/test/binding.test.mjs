import assert from 'node:assert/strict';
import {test} from 'node:test';
import {bindValue, mountInteraction, orderedSelection} from '../../interaction-adapter.js';

function fixture(initial = '') {
  const target = new EventTarget();
  const controller = new AbortController();
  const state = {value: initial, allowed: true, writes: [], commits: [], stops: 0};
  const dispose = bindValue({
    sources: [[target, 'valuechange']],
    read: () => state.value,
    write: value => state.writes.push(value),
    subscribe: callback => { state.admit = callback; return () => state.stops++; },
    decode: event => event.detail.value,
    accepts: () => state.allowed,
    commit: value => state.commits.push(value),
    signal: controller.signal,
  });
  const change = value => {
    const event = new Event('valuechange', {cancelable: true});
    event.detail = {value};
    target.dispatchEvent(event);
    return event;
  };
  return {state, target, controller, dispose, change};
}

for (const value of [false, 0, '', ['a', 'b'], {x: 1, y: 2}]) {
  test(`data admission preserves ${JSON.stringify(value)} without echo`, async () => {
    const subject = fixture(value);
    subject.state.admit();
    assert.deepEqual(subject.state.writes, [value]);
    subject.change(value);
    await Promise.resolve();
    assert.deepEqual(subject.state.commits, [value]);
    subject.dispose();
  });
}

test('later cancellation prevents the declared write', async () => {
  const subject = fixture();
  subject.target.addEventListener('valuechange', event => event.preventDefault());
  subject.change('a');
  await Promise.resolve();
  assert.deepEqual(subject.state.commits, []);
  subject.dispose();
});

test('abort cancels pending commits and stops admission once', async () => {
  const subject = fixture();
  subject.change('a');
  subject.controller.abort();
  subject.dispose();
  subject.state.value = 'b';
  subject.state.admit();
  await Promise.resolve();
  assert.deepEqual(subject.state.commits, []);
  assert.deepEqual(subject.state.writes, ['']);
  assert.equal(subject.state.stops, 1);
});


test('coalesced authority notifications restore a value from before the accepted commit', async () => {
  const subject = fixture(false);
  subject.change(true);
  await Promise.resolve();
  assert.deepEqual(subject.state.commits, [true]);
  subject.state.value = true;
  subject.state.value = false;
  subject.state.admit();
  assert.deepEqual(subject.state.writes, [false, false]);
  subject.state.admit();
  assert.deepEqual(subject.state.writes, [false, false]);
  assert.deepEqual(subject.state.commits, [true]);
  subject.dispose();
});


test('accepted commits deduplicate their delayed row acknowledgment', async () => {
  const subject = fixture(45);
  subject.change(50);
  await Promise.resolve();
  subject.state.value = 50;
  subject.state.admit();
  assert.deepEqual(subject.state.writes, [45]);
  assert.deepEqual(subject.state.commits, [50]);
  subject.state.value = 55;
  subject.state.admit();
  assert.deepEqual(subject.state.writes, [45, 55]);
  subject.dispose();
});

test('an external value admitted before a queued user commit wins', async () => {
  const subject = fixture('first');
  subject.change('stale');
  subject.state.value = 'restored';
  subject.state.admit();
  await Promise.resolve();
  assert.deepEqual(subject.state.commits, []);
  subject.change('fresh');
  await Promise.resolve();
  assert.deepEqual(subject.state.commits, ['fresh']);
  subject.dispose();
});

test('vendor events emitted synchronously during restoration stay silent', async () => {
  const controller = new AbortController();
  const input = new EventTarget();
  const commits = [];
  const stop = bindValue({
    signal: controller.signal, sources: [[input, 'change']], subscribe: () => () => {},
    read: () => 'row', write: () => input.dispatchEvent(new Event('change')),
    decode: () => 'echo', accepts: () => true, commit: value => commits.push(value),
  });
  await Promise.resolve();
  assert.deepEqual(commits, []);
  stop();
});

test('mount cleanup rolls back partial acquisition and releases a manually stopped scope', () => {
  const root = {id: 'choice'};
  const screen = {querySelectorAll: () => [root]};
  const lifetime = new AbortController();
  const order = [];
  const start = ({root: found, signal, onDispose}) => {
    assert.equal(found, root);
    onDispose(() => order.push('first'));
    onDispose(() => {assert.equal(signal.aborted, true); order.push('second');});
  };
  assert.throws(() => mountInteraction(screen, lifetime.signal, 'choice', scope => {
    start(scope);
    throw Error('failed to subscribe');
  }), /failed to subscribe/);
  const stop = mountInteraction(screen, lifetime.signal, 'choice', start);
  stop();
  lifetime.abort();
  assert.deepEqual(order, ['second', 'first', 'second', 'first']);
});

test('multiple selections restore enabled keys in document order', () => {
  const options = [{id: 'design'}, {id: 'eng'}];
  const restore = value => orderedSelection(value, options, option => option.id);
  assert.deepEqual(restore('[]'), []);
  assert.deepEqual(restore('["eng"]'), [options[1]]);
  assert.deepEqual(restore('["design","eng"]'), options);
  for (const value of ['["eng","design"]', '["eng","eng"]', '["unknown"]', 'null', '', '["eng", "design"]']) {
    assert.throws(() => restore(value));
  }
});
