import assert from 'node:assert/strict';
import {test} from 'node:test';
import '../../../interpreter/vendor/ses.umd.min.js';
import {evaluateTemplate} from './descriptor.js';
lockdown();
const program = expression => `var Authored = {default: () => (${expression})};`;
test('ordinary JSX compiles to immutable approved data', () => {
  const value = evaluateTemplate();
  assert.equal(value.part, 'ComboBox');
  assert.equal(value.children[0].children[0], 'Country');
  assert.ok(Object.isFrozen(value.children));
  assert.ok(Object.isFrozen(value.props));
});
test('no ambient browser, network, or node capabilities', () => {
  for (const name of ['document', 'window', 'fetch', 'process', 'require']) {
    assert.equal(new Compartment().evaluate(`typeof ${name}`), 'undefined');
    assert.throws(() => evaluateTemplate(program(name)));
  }
});
test('refs, callbacks, HTML and structural forgery refused', () => {
  for (const expression of [
    `describe(Input, {ref: () => {}})`,
    `describe(Input, {onKeyDown: () => {}})`,
    `describe(Input, {dangerouslySetInnerHTML: {__html:'bad'}})`,
    `describe('script', {})`,
    `describe(ComboBox, {items:'options',selectedKey:'choice',onSelectionChange:'unauthorized'})`,
    `describe(Input, {})`,
    `({part:'ComboBox',props:{},children:[]})`,
    `({part:'Input',props:{},children:[],extra:'bad'})`,
  ]) assert.throws(() => evaluateTemplate(program(expression)));
});
test('safe local decisions do not require DOM authority', () => {
  const inner = new Compartment();
  const next = inner.evaluate(`(state, event) => Object.freeze({index: event === 'ArrowDown' ? Math.min(state.index + 1, state.count - 1) : state.index, count: state.count})`);
  assert.deepEqual({...next(harden({index:0,count:3}), 'ArrowDown')}, {index:1,count:3});
  assert.deepEqual({...next(harden({index:2,count:3}), 'ArrowDown')}, {index:2,count:3});
});
