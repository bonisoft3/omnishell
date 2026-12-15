import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { renderDocument } from '../../interpreter/document.js';
import { interpretScreen } from '../../interpreter/screen.js';
import { controlProperties } from '../../server/linkedom-controls.ts';
import '../../interpreter/vendor/ses.umd.min.js';
import { projectScreen } from '../../read-markup.ts';
import { machineWrites } from '../../interpreter/lint.ts';
import { ensureSes } from '../../interpreter/jessie.js';
await ensureSes();

import { store } from './fixture.ts';
const route = { path: '/', screen: 'players', nav: { label: 'Players' }, files: { html: 'players.html', css: 'players.css', handlers: [] } };
const tick = () => new Promise(r => setTimeout(r, 10));

Deno.test('compiled JSX uses Omnishell SSR adoption, read settlement, keyed updates, charts and disposal', async () => {
  const template = await Deno.readTextFile(new URL('./players.html', import.meta.url));
  globalThis.fetch = ((url: unknown) => {
    const path = String(url);
    if (path.endsWith('.html')) return Promise.resolve(new Response(template));
    if (path.endsWith('.css')) return Promise.resolve(new Response(''));
    throw new Error(`Unexpected fetch: ${path}`);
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
  const heading = first.querySelector('h2')!;
  const headingText = heading.firstChild;
  const goal = first.querySelector('.goal[data-id="goal1"]')!;
  assert(first && goal);
  const cas = document.querySelector('meta[name="pronto-cas"]')!.getAttribute('content');
  const live = store();
  const handle = await interpretScreen(mount, 'https://players.test/', route, live, {}, {
    routes: [route], served: { screen, cas },
  });
  try {
    assert.equal(screen.querySelector('.player[data-id="p1"]'), first);
    assert.equal(first.querySelector('h2'), heading);
    assert.equal(heading.firstChild, headingText);
    assert.equal(first.querySelector('.goal'), goal);
    assert.equal(screen.querySelectorAll('.player').length, 2);
    assert(live.reads.some(r => r.table === 'goal' && r.filter.includes('player_id=eq.p1')));
    let release!: () => void;
    live.hold(new Promise<void>(resolve => { release = resolve; }));
    live.rows.player[0].name = 'Jude';
    const refreshing = live.wake('player');
    await tick();
    assert.equal(heading.textContent, 'Bellingham');
    release();
    await refreshing;
    live.hold(undefined);
    await handle.settle();
    assert.equal(heading.textContent, 'Jude');
    assert.equal(screen.querySelector('.player[data-id="p1"]'), first);
    assert.equal(first.querySelector('.goal'), goal);
    first.querySelector('button')!.dispatchEvent(new Event('click', { bubbles: true }));
    await tick();
    await handle.settle();
    assert.equal(live.rows.selection[0].state, 'on');
    assert.equal(live.writes.length, 1);
    live.rows.player.splice(0, 1);
    await live.wake('player');
    await handle.settle();
    await new Promise(resolve => setTimeout(resolve, 400));
    assert.equal(screen.querySelectorAll('.player').length, 1);
    assert.equal(screen.querySelector('.player[data-id="p2"]')?.querySelector('h2')?.textContent, 'Saka');
  } finally { handle.stop(); }
  assert.equal(live.count(), 0);
});

Deno.test('existing metadata projection sees bounded nested reads and explicit chart outputs', async () => {
  const html = await Deno.readTextFile(new URL('./players.html', import.meta.url));
  const projection = projectScreen(html);
  assert.deepEqual(projection.reads.map(r => r.table), ['player', 'goal', 'selection']);
  assert.equal(projection.reads[0].limit, 41);
  assert.equal(projection.reads[1].limit, 40);
  assert.equal(projection.reads[1].nested, true);
  assert.deepEqual(projection.reads[1].lists, [0]);
  assert.equal(projection.machines[0].table, 'selection');
  assert(machineWrites(JSON.parse(projection.machines[0].machine))
    .some(write => write.col === 'state' && write.value === 'on'));
});
