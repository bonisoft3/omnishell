import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseHTML} from 'linkedom';
import {rowOf, validateSlot} from '../src/slot.js';

function template(markup) {
  const {document} = parseHTML(`<template>${markup}</template>`);
  return document.querySelector('template');
}

test('slot accepts declared token fields', () => {
  const slot = template('<ui-token-input-token data-kind="{kind}"><strong data-text="{label}"></strong><small data-text="{badge}"></small><ui-token-input-token-remove aria-label="Remove {label}"></ui-token-input-token-remove></ui-token-input-token>');
  assert.doesNotThrow(() => validateSlot(slot));
});

for (const markup of [
  '<span></span>',
  '<ui-token-input-token><script></script></ui-token-input-token>',
  '<ui-token-input-token onclick="run()"></ui-token-input-token>',
  '<ui-token-input-token data-text="{unknown}"></ui-token-input-token>',
  '<ui-token-input-token data-text="{label}"><span></span></ui-token-input-token>',
]) {
  test(`slot rejects ${markup}`, () => assert.throws(() => validateSlot(template(markup))));
}

test('slot maps token badges into strings', () => {
  const row = rowOf({id: 'ana', type: 'person', label: 'Ana', data: {badge: 'Designer'}});
  assert.deepEqual(row, {id: 'ana', kind: 'person', label: 'Ana', badge: 'Designer'});
  assert.equal(Object.isFrozen(row), true);
  assert.throws(() => rowOf({id: 'ana', type: 'person', label: 'Ana', data: {badge: {}}}), /strings/);
});
