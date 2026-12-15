import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { renderDocument } from '../../../interpreter/document.js';
import { interpretScreen } from '../../../interpreter/screen.js';
import { controlProperties } from '../../../server/linkedom-controls.ts';
import '../../../interpreter/vendor/ses.umd.min.js';
import { ensureSes } from '../../../interpreter/jessie.js';
import { projectScreen } from '../../../read-markup.ts';
import { store } from '../../solid-frontend/fixture.ts';
import { files, route } from './submission.ts';
await ensureSes();
const tick = () => new Promise(resolve => setTimeout(resolve, 10));

Deno.test('native presentation survives interpreter lifecycle', async () => {
  globalThis.fetch = ((url: unknown) => {
    const name = new URL(String(url)).pathname.split('/').pop()!;
    if (!(name in files)) throw new Error(`Unexpected fetch: ${url}`);
    return Promise.resolve(new Response(files[name]));
  }) as typeof fetch;
  controlProperties(parseHTML('').document);
  const ssr = store();
  const { html, handle: rendered } = await renderDocument({
    entry: '<!doctype html><html><head></head><body><main id="app"></main><script type="module" src="./boot.js"></script></body></html>',
    parse: (text: string) => parseHTML(text).document,
    cfg: { app: 'players', routes: [route], tables: ['player', 'goal', 'selection'] },
    appBase: new URL('https://players.test/'), route, store: ssr, messages: {},
    rows: true, origin: 'https://players.test', here: '/',
  });
  rendered.stop();
  assert.equal(ssr.count(), 0);
  const { document, Event } = parseHTML(html);
  globalThis.document = document as unknown as Document;
  const mount = document.querySelector('.shell-screen[data-served]')!;
  const screen = mount.querySelector('.screen')!;
  const first = screen.querySelector('.player[data-id="p1"]')!;
  const heading = first.querySelector('.player-name')!;
  const goal = first.querySelector('.goal')!;
  const draft = first.querySelector('.draft')!;
  assert.equal(heading.textContent, 'BELLINGHAM');
  assert.equal(first.querySelector('.goal-count')!.textContent, '2 goals');
  assert.equal(first.querySelector('.leader-badge')!.textContent, 'Leader');
  assert.equal(first.querySelector('.player-link')!.getAttribute('href'), '/jogador/p1');
  assert.equal(goal.textContent, '12');
  const second = screen.querySelector('.player[data-id="p2"]')!;
  assert.equal(second.querySelector('.goal-count')!.textContent, '1 goal');
  assert.equal(second.querySelector('.leader-badge'), null);
  const cas = document.querySelector('meta[name="pronto-cas"]')!.getAttribute('content');
  const live = store();
  const handle = await interpretScreen(mount, 'https://players.test/', route, live, {}, {
    routes: [route], served: { screen, cas },
  });
  try {
    assert.equal(screen.querySelector('.player[data-id="p1"]'), first);
    assert.equal(first.querySelector('.player-name'), heading);
    assert.equal(first.querySelector('.goal'), goal);
    draft.value = 'Keep my draft';
    draft.dispatchEvent(new Event('input', { bubbles: true }));
    const goalReads = live.reads.filter(r => r.table === 'goal').length;
    let release!: () => void;
    live.hold(new Promise<void>(resolve => { release = resolve; }));
    live.rows.player[0].name = 'Jude';
    const refresh = live.wake('player');
    await tick();
    assert.equal(heading.textContent, 'BELLINGHAM');
    release();
    await refresh;
    live.hold(undefined);
    await handle.settle();
    assert.equal(heading.textContent, 'JUDE');
    assert.equal(live.reads.filter(r => r.table === 'goal').length, goalReads);
    assert.equal(first.querySelector('.goal'), goal);
    assert.equal(first.querySelector('.draft'), draft);
    assert.equal(draft.value, 'Keep my draft');
    live.rows.player[0].goals = 0;
    live.rows.player[0].position = 3;
    await live.wake('player');
    await handle.settle();
    assert.equal(screen.querySelector('.player'), second);
    assert.equal(first.querySelector('.goal-count')!.textContent, '0 goals');
    assert.equal(first.querySelector('.leader-badge'), null);
    first.querySelector('.select-player')!.dispatchEvent(new Event('click', { bubbles: true }));
    await tick();
    await handle.settle();
    assert.equal(live.rows.selection[0].state, 'on');
    assert.equal(live.writes.length, 1);
    first.querySelector('.select-player')!.dispatchEvent(new Event('click', { bubbles: true }));
    await tick();
    await handle.settle();
    assert.equal(live.rows.selection[0].state, 'off');
    assert.equal(live.writes.length, 2);
    live.rows.player.splice(0, 1);
    await live.wake('player');
    await handle.settle();
    assert.equal(screen.querySelectorAll('.player').length, 1);
  } finally { handle.stop(); }
  assert.equal(live.count(), 0);
});

Deno.test('native reads retain bounds and parent scope', () => {
  const projection = projectScreen(files['players.html']);
  assert.deepEqual(projection.reads.map(r => r.table), ['player', 'goal', 'selection']);
  assert.equal(projection.reads[0].limit, 41);
  assert.equal(projection.reads[1].limit, 40);
  assert.equal(projection.reads[1].nested, true);
  assert.equal(projection.machines[0].table, 'selection');
});
