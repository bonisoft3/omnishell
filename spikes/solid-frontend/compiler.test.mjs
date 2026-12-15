import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';
import { readFile } from 'node:fs/promises';
import { compile, generate } from './compile.mjs';

test('compiler components emit existing region, binding, bound and chart contracts', async () => {
  const html = await generate();
  const { document } = parseHTML(html);
  const players = document.querySelector('[data-live="player"]');
  const row = players.querySelector('template').content;
  assert.equal(players.dataset.filter, 'limit=41');
  assert.equal(row.querySelector('h2').dataset.text, '{name}');
  assert.equal(row.querySelector('[data-live="goal"]').dataset.filter,
    'player_id=eq.{id}&game_id=eq.{game_id}&limit=40');
  const chart = JSON.parse(row.querySelector('button').dataset.machine);
  assert.equal(chart.states.off.on.click, 'on');
  assert.equal(chart.field, 'state');
  assert.equal(document.querySelectorAll('script').length, 0);
  assert(!html.includes('solid-js'));
  const output = await readFile(new URL('./players.compiled.mjs', import.meta.url), 'utf8');
  assert(output.includes('createComponent'));
  assert(!output.includes('For('));
  assert.equal(await generate(), html);
});

test('runtime event callbacks and reactive imports fail generation', () => {
  assert.throws(() => compile('export default () => <button onClick={() => 1}/>'), /statecharts/);
  assert.throws(() => compile('import {createSignal} from "solid-js"; export default () => <div/>'), /Imports/);
});

test('unadapted universal render does not adopt an existing SSR row', async () => {
  const { render, createElement } = await import('./host.mjs');
  const { document } = parseHTML('<main><article data-id="p1">SSR</article></main>');
  const mount = document.querySelector('main');
  const original = mount.firstChild;
  const dispose = render(() => createElement('article', { 'data-id': 'p1' }), mount);
  try {
    assert.equal(mount.children.length, 2);
    assert.equal(mount.firstChild, original);
    assert.notEqual(mount.lastChild, original);
  } finally { dispose(); }
});
