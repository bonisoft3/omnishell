import assert from 'node:assert/strict';
import {test} from 'node:test';
import '../../../interpreter/vendor/ses.umd.min.js';
import {evaluateRole} from '../../../interpreter/jessie.js';
import {wrapFilter} from '../src/filter.js';

const item = {value: 'ana', label: 'Ana', keywords: ['designer'], disabled: false};

test('filter preserves boolean and score semantics', async () => {
  const filter = wrapFilter((item, query) => item.label.toLowerCase().startsWith(query) ? 2 : 0);
  assert.equal(filter(item, 'an'), 2);
  assert.equal(filter(item, 'zoe'), 0);
});

test('host-acquired callbacks receive no ambient authority', async () => {
  const filter = wrapFilter(await evaluateRole('() => typeof document === "undefined" && typeof fetch === "undefined"', 'callback'));
  assert.equal(filter(item, ''), true);
});

test('filter only receives frozen copied data', () => {
  const filter = wrapFilter(candidate => {
    assert.notEqual(candidate, item);
    assert.equal(Object.isFrozen(candidate), true);
    assert.equal(Object.isFrozen(candidate.keywords), true);
    return candidate.label === 'Ana';
  });
  assert.equal(filter(item, ''), true);
  assert.equal(Object.isFrozen(item), false);
  assert.equal(Object.isFrozen(item.keywords), false);
});

for (const result of [{}, Promise.resolve(true), Number.NaN, Infinity, 'yes']) {
  test(`filter rejects ${String(result)}`, () => {
    assert.throws(() => wrapFilter(() => result)(item, ''), /boolean or finite score/);
  });
}

test('filter rejects capability-shaped item fields', () => {
  const filter = wrapFilter(() => true);
  assert.throws(() => filter({...item, value: {}}, ''), /string-keyed/);
  assert.throws(() => filter({...item, keywords: [() => {}]}, ''), /string-keyed/);
});
