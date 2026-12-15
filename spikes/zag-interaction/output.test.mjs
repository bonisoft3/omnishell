import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { presentationOutputs } from '../../interpreter/presentation-outputs.js';
import { outputManifest } from './fixture.js';
import { admittedSelection } from './combobox.js';

function mounted() {
  const { document } = parseHTML('<article><div data-presentation-leaf="zag-combobox" data-on-zag-select="commit-choice"></div></article>');
  const row = document.querySelector('article'), host = row.firstElementChild;
  const boundary = presentationOutputs(outputManifest);
  const seat = boundary.mount(row, 'j1'), delivered = [];
  assert.equal(boundary.bind(host, 'zag-select', 'commit-choice', event => delivered.push(event)), true);
  return { boundary, seat, delivered, host };
}

test('ordinary rows coexist with a component producer without claiming generic handlers', () => {
  const { boundary, seat, delivered } = mounted();
  const { document } = parseHTML('<article><button data-on-click="ordinary">Ordinary row</button></article>');
  const row = document.querySelector('article');
  assert.equal(boundary.mount(row, 'ordinary'), undefined);
  assert.equal(boundary.bind(row.firstElementChild, 'click', 'ordinary', () => {}), false);
  seat.emit('zag-select', { value: 'atlas' });
  assert.equal(delivered[0].id, 'j1');
  row.innerHTML = '<div data-presentation-leaf="zag-combobox"></div><div data-presentation-leaf="zag-combobox"></div>';
  assert.throws(() => boundary.mount(row, 'multiple'), /one host per row/);
});

for (const detached of [false, true]) test(`nested producer ownership survives parent mounting (${detached ? 'detached' : 'attached'})`, () => {
  const { document } = parseHTML('<main data-live="parent"><article id="parent"><section data-live="child"><article id="child"><div data-presentation-leaf="zag-combobox" data-on-zag-select="commit-choice"></div></article></section></article></main>');
  const parent = document.querySelector('#parent'), child = document.querySelector('#child');
  if (detached) parent.remove();
  const boundary = presentationOutputs(outputManifest), delivered = [];
  const childSeat = boundary.mount(child, 'child');
  boundary.bind(child.firstElementChild, 'zag-select', 'commit-choice', event => delivered.push(event));
  assert.equal(boundary.mount(parent, 'parent'), undefined);
  const ownHost = child.firstElementChild.cloneNode(true);
  parent.prepend(ownHost);
  const parentSeat = boundary.mount(parent, 'parent');
  boundary.bind(ownHost, 'zag-select', 'commit-choice', event => delivered.push(event));
  childSeat.emit('zag-select', { value: 'atlas' });
  parentSeat.emit('zag-select', { value: 'boreal' });
  assert.deepEqual(delivered.map(event => event.id), ['child', 'parent']);
  parentSeat.revoke();
  childSeat.emit('zag-select', { value: 'cirrus' });
  assert.equal(delivered.at(-1).id, 'child');
  parent.prepend(ownHost.cloneNode(true));
  assert.throws(() => boundary.mount(parent, 'parent'), /one host per row/);
});

test('the row root can itself be the owned producer host', () => {
  const { document } = parseHTML('<main data-live="job"><article data-presentation-leaf="zag-combobox" data-on-zag-select="commit-choice"></article></main>');
  const row = document.querySelector('article'), boundary = presentationOutputs(outputManifest), delivered = [];
  const seat = boundary.mount(row, 'root');
  boundary.bind(row, 'zag-select', 'commit-choice', event => delivered.push(event));
  seat.emit('zag-select', { value: 'atlas' });
  assert.equal(delivered[0].id, 'root');
});

test('output admission rebuilds data and owns row identity', () => {
  const { seat, delivered } = mounted();
  const detail = { value: 'atlas' };
  seat.emit('zag-select', detail);
  detail.value = 'boreal';
  assert.deepEqual(delivered, [{ type: 'zag-select', id: 'j1', detail: { value: 'atlas' } }]);
  assert.equal(Object.isFrozen(delivered[0].detail), true);
  assert.notEqual(delivered[0].detail, detail);
});

test('output admission refuses undeclared names and payload capabilities before delivery', () => {
  const { seat, delivered } = mounted();
  let reads = 0;
  const accessor = Object.defineProperty({}, 'value', { enumerable: true, get() { reads++; return 'atlas'; } });
  for (const detail of [null, {}, { value: 3 }, { value: 'x'.repeat(65) },
    { value: 'atlas', id: 'j2' }, { value: 'atlas', extra: () => {} }, { value: () => {} }, accessor]) {
    assert.throws(() => seat.emit('zag-select', detail));
  }
  for (const name of ['unknown', 'input', 'change', 'click']) {
    assert.throws(() => seat.emit(name, { value: 'atlas' }), /undeclared/);
  }
  assert.equal(reads, 0);
  assert.deepEqual(delivered, []);
});

test('a retired instance cannot emit and cannot revoke its replacement', () => {
  const { boundary, seat, delivered, host } = mounted();
  const replacement = boundary.mount(host.parentElement, 'j2');
  boundary.bind(host, 'zag-select', 'commit-choice', event => delivered.push(event));
  assert.throws(() => seat.emit('zag-select', { value: 'atlas' }), /retired/);
  seat.revoke();
  assert.throws(() => seat.emit('zag-select', { value: 'atlas' }), /retired/);
  replacement.emit('zag-select', { value: 'boreal' });
  assert.equal(delivered[0].id, 'j2');
  replacement.revoke();
  assert.throws(() => replacement.emit('zag-select', { value: 'atlas' }), /retired/);
});

test('consumer binding cannot change the declared output route', () => {
  const { boundary, host } = mounted();
  assert.throws(() => boundary.bind(host, 'zag-select', 'other-handler', () => {}), /undeclared/);
  assert.throws(() => boundary.bind(host, 'other-output', 'commit-choice', () => {}), /undeclared/);
});

test('adapter rejects invalid and disabled domain choices before emitting', () => {
  const catalogue = [{ value: 'atlas', disabled: false }, { value: 'boreal', disabled: true }];
  for (const value of [[], ['missing'], ['boreal'], ['atlas', 'boreal'], [7], null]) {
    assert.throws(() => admittedSelection(value, catalogue), /invalid selection/);
  }
  assert.equal(admittedSelection(['atlas'], catalogue), 'atlas');
});
