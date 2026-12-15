import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';
import View, { Prose, Escape } from './reactive.compiled.mjs';
import { mountReactive, descriptions } from './reactive-host.mjs';
import { renderInto } from '../../interpreter/render.js';
import { Statechart } from '../../interpreter/statechart.js';
const initial = () => ({ title: 'Players', show: true, players: [
  { id: 'p1', name: 'Jude', goals: 2 }, { id: 'p2', name: 'Saka', goals: 1 },
] });
const setup = (view = View, dispatch = () => {}) => {
  const { document, Event } = parseHTML('<html><body></body></html>');
  return { document, Event, host: mountReactive(view, initial(), dispatch, document) };
};

test('ordinary expressions update only when a snapshot is admitted; keyed rows and nested slots survive', async () => {
  const { host } = setup();
  try {
    const row = host.root.querySelector('[data-id="p1"]');
    const slot = row.querySelector('[data-live="goal"]');
    const next = initial();
    next.title = 'Updated'; next.show = false;
    next.players[0].name = 'Bellingham'; next.players[0].goals = 3;
    next.players.reverse();
    const before = host.mutations;
    await Promise.resolve();
    assert.equal(host.mutations, before);
    assert.equal(host.root.querySelector('h2').textContent, 'Players');
    host.admit(next);
    assert.equal(host.root.querySelector('h2').textContent, 'Updated');
    assert.equal(host.root.querySelector('.total').textContent, '4 goals');
    assert.equal(host.root.querySelector('.notice'), null);
    assert.equal(host.root.querySelector('[data-id="p1"]'), row);
    assert.equal(row.querySelector('[data-live="goal"]'), slot);
    assert.equal(slot.dataset.filter, 'player_id=eq.p1&limit=40');
    assert.equal(row.querySelector('span').textContent, 'Bellingham');
    assert.deepEqual([...host.root.querySelectorAll('li')].map(n => n.dataset.id), ['p2', 'p1']);
    next.players[0].name = 'not published';
    await Promise.resolve();
    assert.equal(host.root.querySelector('li span').textContent, 'Saka');
  } finally { host.stop(); }
  assert.throws(() => host.admit(initial()), /Disposed/);
});

test('one click dispatches one existing statechart event; disposed listeners cannot dispatch', () => {
  const step = Statechart({ initial: 'off', states: {
    off: { final: false, on: { toggle: { target: 'on' } } }, on: { final: false, on: { toggle: { target: 'off' } } },
  } }, { guard: () => true, reduce: (row, arrow) => ({ ...row, phase: arrow.target ?? row.phase }) });
  let row = { phase: 'off' }, calls = 0;
  const { host, Event } = setup(View, event => { calls++; row = step(row, { kind: event.type }); });
  const button = host.root.querySelector('button');
  button.dispatchEvent(new Event('click'));
  assert.equal(calls, 1); assert.equal(row.phase, 'on');
  host.stop();
  button.dispatchEvent(new Event('click'));
  assert.equal(calls, 1);
});

test('existing Omnishell body renderer refuses interactive/nested-region output', () => {
  const { host, document } = setup();
  try {
    const target = document.createElement('div');
    assert.throws(() => renderInto(() => descriptions(host.root), 'snapshot', target, new Map()), /tag|renderer/);
    assert.throws(() => renderInto(() => [{ tag: 'div', attrs: { 'data-live': 'goal' } }], 'snapshot', target, new Map()), /data-live/);
  } finally { host.stop(); }
});

test('allowed prose through existing renderer replaces SSR elements and changed subtrees', () => {
  const { host, document } = setup(Prose);
  const target = document.createElement('div');
  target.innerHTML = '<div><h2>Players</h2></div>';
  const ssrHeading = target.querySelector('h2');
  const body = () => descriptions(host.root);
  try {
    renderInto(body, 'one', target, new Map());
    assert.equal(target.querySelector('h2').textContent, 'Players');
    assert.notEqual(target.querySelector('h2'), ssrHeading);
    const first = target.querySelector('h2');
    host.admit({ ...initial(), title: 'Updated' });
    renderInto(body, 'two', target, new Map());
    assert.notEqual(target.querySelector('h2'), first);
    assert.equal(target.querySelector('h2').textContent, 'Updated');
  } finally { host.stop(); }
});

test('opaque presentation handles prevent direct DOM mutation by application callbacks', () => {
  const { host, Event } = setup(Escape);
  try {
    const before = host.mutations;
    assert.throws(() => host.root.firstChild.dispatchEvent(new Event('click')), /extensible|read only|Cannot add/);
    assert.equal(host.mutations, before);
    assert.equal(host.root.textContent, 'Before');
  } finally { host.stop(); }
});

test('a query completing after disposal cannot publish its snapshot', async () => {
  const { host } = setup();
  let resolve;
  const query = new Promise(done => { resolve = done; });
  const completion = query.then(snapshot => host.admit(snapshot));
  host.stop();
  const before = host.mutations;
  resolve({ ...initial(), title: 'Late' });
  await assert.rejects(completion, /Disposed/);
  assert.equal(host.mutations, before);
  assert.equal(host.root.childNodes.length, 0);
});
