import assert from 'node:assert/strict';
import { parseHTML, NodeFilter } from 'linkedom';
import '../../../interpreter/vendor/ses.umd.min.js';
import { renderDocument } from '../../../interpreter/document.js';
import { interpretScreen } from '../../../interpreter/screen.js';
import { controlProperties } from '../../../server/linkedom-controls.ts';
import { store } from '../../solid-frontend/fixture.ts';
import { generateApproval } from '../../lit-frontend/approval.ts';
import { files, route, presentation } from './submission.ts';

const bootstrap = parseHTML('<html><body></body></html>');
Object.assign(globalThis, { document: bootstrap.document, NodeFilter,
  HTMLElement: bootstrap.HTMLElement, customElements: bootstrap.customElements,
  Document: bootstrap.Document, CSSStyleSheet: bootstrap.CSSStyleSheet });
globalThis.fetch = ((url: unknown) => {
  const file = new URL(String(url)).pathname.split('/').at(-1)!;
  assert(Object.hasOwn(files, file), `Unexpected fetch ${url}`);
  return Promise.resolve(new Response(files[file]));
}) as typeof fetch;

Deno.test('checked approval is generated from the submitted source', async () => {
  const source = await Deno.readTextFile(new URL('./view.jessie', import.meta.url));
  assert.deepEqual(JSON.parse(await Deno.readTextFile(new URL('./approval.json', import.meta.url))), await generateApproval(source));
});

Deno.test('submitted screen renders, adopts, updates and disposes through Omnishell', async () => {
  controlProperties(bootstrap.document);
  const backend = store(), ssr = await presentation(true);
  const served = await renderDocument({
    entry: '<!doctype html><html><head></head><body><main id="app"></main><script type="module" src="./boot.js"></script></body></html>',
    parse: (html: string) => parseHTML(html).document,
    cfg: { app: 'players', routes: [route], tables: ['player', 'goal', 'selection'] },
    appBase: new URL('https://players.test/'), route, store: backend, messages: {},
    rows: true, origin: 'https://players.test', here: '/', rowPresentation: ssr,
  });
  served.handle.stop();
  assert.equal(backend.count(), 0);
  assert.equal(backend.writes.length, 0);
  const { document, Event } = parseHTML(served.html);
  globalThis.document = document as unknown as Document;
  controlProperties(document);
  const mount = document.querySelector('.shell-screen[data-served]')!;
  const screen = mount.querySelector('.screen')!;
  const first = screen.querySelector('.player[data-id="p1"]')!;
  const second = screen.querySelector('.player[data-id="p2"]')!;
  const name = first.querySelector('.player-name')!;
  const goal = first.querySelector('.goal')!;
  const draft = first.querySelector('input')!;
  draft.value = 'unsent';
  assert.equal(name.textContent, 'BELLINGHAM');
  assert.equal(first.querySelector('.goal-count')!.textContent, '2 goals');
  assert.equal(second.querySelector('.goal-count')!.textContent, '1 goal');
  assert.equal(first.querySelector('.leader-badge')!.textContent, 'Leader');
  assert.equal(second.querySelector('.leader-badge'), null);
  assert.equal(first.querySelector('a')!.getAttribute('href'), '/jogador/p1');
  assert.equal(second.querySelector('a')!.getAttribute('href'), '/jogador/p2');
  assert.equal(goal.textContent, '12');
  const live = store(), slots = await presentation(false);
  const handle = await interpretScreen(mount, 'https://players.test/', route, live, {}, {
    routes: [route], served: { screen, cas: document.querySelector('meta[name="pronto-cas"]')!.getAttribute('content') },
    rowPresentation: slots,
  });
  try {
    assert.equal(first.querySelector('.player-name'), name);
    const reads = live.reads.filter(read => read.table === 'goal').length;
    let release!: () => void;
    live.hold(new Promise<void>(resolve => { release = resolve; }));
    live.rows.player[0].name = 'Jude';
    live.rows.player[0].goals = 0;
    const pending = live.wake('player');
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(name.textContent, 'BELLINGHAM');
    release(); await pending; live.hold(undefined); await handle.settle();
    assert.equal(name.textContent, 'JUDE');
    assert.equal(first.querySelector('.goal-count')!.textContent, '0 goals');
    assert.equal(first.querySelector('.leader-badge'), null);
    assert.equal(first.querySelector('.goal'), goal);
    assert.equal(first.querySelector('input'), draft);
    assert.equal(draft.value, 'unsent');
    assert.equal(live.reads.filter(read => read.table === 'goal').length, reads);
    assert.equal(live.writes.length, 0);
    live.rows.player[0].position = 3;
    await live.wake('player'); await handle.settle();
    assert.deepEqual([...screen.querySelectorAll('.player')], [second, first]);
    first.querySelector('button')!.dispatchEvent(new Event('click', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 10)); await handle.settle();
    assert.equal(live.rows.selection[0].state, 'on');
    assert.equal(live.writes.length, 1);
    live.rows.player.splice(0, 1);
    await live.wake('player'); await handle.settle();
    assert.deepEqual([...screen.querySelectorAll('.player')], [second]);
    assert(slots.disposed.includes('player/p1'));
  } finally { handle.stop(); }
  assert.equal(live.count(), 0);
  assert.equal(slots.disposed.length, 2);
});
