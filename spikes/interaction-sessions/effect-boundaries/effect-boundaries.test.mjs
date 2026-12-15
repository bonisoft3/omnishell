import assert from 'node:assert/strict';
import test from 'node:test';
import { assertDefaultFocusTarget, assertModalPresentationPolicy, assertNoOptionListStructuralMutation, assertStructuralPolicy, probe } from './probe.mjs';

test('current ui-sdk adapter boundaries and document effects', { timeout: 30_000 }, async () => {
  await probe();
});

test('boundary policy rejects an arbitrary document insertion, option-list mutation, inert target, and focus target', () => {
  assert.throws(() => assertStructuralPolicy({
    name: 'injected negative',
    records: [{ type: 'childList', scope: 'document', target: 'body', added: ['div#outside'], removed: [] }],
  }), /unexpected structural mutation/);
  assert.throws(() => assertStructuralPolicy({
    name: 'injected live-region mutation',
    records: [{ type: 'childList', scope: 'host-live:people', target: 'ui-combobox-list#reviewer-picker-list', added: ['ui-combobox-item'], removed: [] }],
  }), /unexpected structural mutation/);
  assert.throws(() => assertNoOptionListStructuralMutation({
    name: 'injected option-list mutation',
    records: [{ type: 'childList', optionList: 'reviewer-picker-list', added: ['ui-combobox-item'], removed: [] }],
  }), /option-list structure changed/);
  assert.throws(() => assertModalPresentationPolicy({
    name: 'dialog open',
    modalInertTargets: ['html>body>main#app'],
    records: [{ type: 'attributes', scope: 'document', target: 'div#outside', targetKey: 'html>body>div#outside', attribute: 'inert', added: [], removed: [] }],
  }), /unexpected external presentation write/);
  assert.throws(() => assertDefaultFocusTarget('outside', 'reviewer-dialog-trigger'), /Unexpected restored focus/);
});
