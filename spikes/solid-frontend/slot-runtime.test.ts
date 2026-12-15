import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { renderDocument } from '../../interpreter/document.js';
import { interpretScreen } from '../../interpreter/screen.js';
import { controlProperties } from '../../server/linkedom-controls.ts';
import '../../interpreter/vendor/ses.umd.min.js';
import { evaluateCaged } from '../../interpreter/jessie.js';
import { ProgramError } from '../../interpreter/fragment.js';
import { store } from './fixture.ts';

const bundle = await Deno.readTextFile(new URL('./reactive.bundle.js', import.meta.url));
const api = await evaluateCaged(bundle + ';SolidSpike;', { structuredClone, queueMicrotask });
const route = { path: '/', screen: 'players', nav: { label: 'Players' }, files: { html: 'players.html', css: 'players.css', handlers: [] } };
const tick = () => new Promise(resolve => setTimeout(resolve, 10));
const template = (await Deno.readTextFile(new URL('./players.html', import.meta.url)))
  .replace('data-order="id.asc" data-live="player"', 'data-order="position.asc" data-live="player"')
  .replace('<h2 data-text="{name}"></h2>', '<h2 data-text="{name}"></h2><div class="solid-leaf"><span></span></div><input class="draft">')
  .replace('</section>', '<div data-live="spotlight"><template data-item><article class="spotlight"><div class="solid-leaf"><span></span></div></article></template></div></section>');

function presentation(fail?: () => void) {
  const roots = new Map<string, any>();
  const disposed: string[] = [];
  return {
    roots, disposed,
    create(row: any, table: string) {
      if (table !== 'player' && table !== 'spotlight') return;
      const target = row.querySelector('.solid-leaf');
      if (!target) throw new ProgramError('Missing declared Solid leaf');
      const id = `${table}/${row.dataset.id}`;
      let host: any;
      return {
        admit(snapshot: unknown) {
          if (host) host.admit(snapshot);
          else { host = api.mountLeaf(target, snapshot); roots.set(id, host); }
          fail?.();
        },
        dispose() { host?.stop(); disposed.push(id); },
      };
    },
  };
}
function serve() {
  globalThis.fetch = ((url: unknown) => {
    const path = String(url);
    if (path.endsWith('.html')) return Promise.resolve(new Response(template));
    if (path.endsWith('.css')) return Promise.resolve(new Response(''));
    throw new Error(`Unexpected fetch: ${path}`);
  }) as typeof fetch;
}
async function served(slots = presentation()) {
  serve();
  controlProperties(parseHTML('').document);
  const backend = store();
  const { html, handle } = await renderDocument({
    entry: '<!doctype html><html><head></head><body><main id="app"></main><script type="module" src="./boot.js"></script></body></html>',
    parse: (text: string) => parseHTML(text).document,
    cfg: { app: 'players', routes: [route], tables: ['player', 'spotlight', 'goal', 'selection'] },
    appBase: new URL('https://players.test/'), route, store: backend, messages: {},
    rows: true, origin: 'https://players.test', here: '/', rowPresentation: slots,
  });
  assert.equal(slots.roots.size, 3);
  handle.stop();
  assert.equal(slots.disposed.length, 3);
  assert.equal(backend.count(), 0);
  return html;
}

Deno.test('actual interpreter owns three row leaves through SSR, independent admission, reordering, nested reads and disposal', async () => {
  const html = await served();
  const { document, Event } = parseHTML(html);
  controlProperties(document);
  globalThis.document = document as unknown as Document;
  const mount = document.querySelector('.shell-screen[data-served]')!;
  const screen = mount.querySelector('.screen')!;
  const first = screen.querySelector('.player[data-id="p1"]')!;
  const second = screen.querySelector('.player[data-id="p2"]')!;
  const span = first.querySelector('.solid-leaf span')!, text = span.firstChild;
  const goal = first.querySelector('.goal')!;
  const draft = first.querySelector('input')!;
  draft.value = 'unsent draft';
  assert.equal(span.textContent, 'BELLINGHAM · 4');
  const cas = document.querySelector('meta[name="pronto-cas"]')!.getAttribute('content');
  const live = store(), slots = presentation();
  const handle = await interpretScreen(mount, 'https://players.test/', route, live, {}, {
    routes: [route], served: { screen, cas }, rowPresentation: slots,
  });
  try {
    assert.equal(first.querySelector('.solid-leaf span'), span);
    assert.equal(span.firstChild, text);
    assert.equal(first.querySelector('.goal'), goal);
    assert.equal(draft.value, 'unsent draft');
    assert.equal(slots.roots.size, 3);
    const nestedReads = live.reads.filter(r => r.table === 'goal').length;
    let release!: () => void;
    live.hold(new Promise<void>(resolve => { release = resolve; }));
    live.rows.player[0].name = 'Jude';
    const pending = live.wake('player');
    await tick();
    assert.equal(span.textContent, 'BELLINGHAM · 4');
    live.rows.spotlight[0].name = 'Gabriel';
    await live.wake('spotlight');
    assert.equal(screen.querySelector('.spotlight span')!.textContent, 'GABRIEL · 2');
    assert.equal(span.textContent, 'BELLINGHAM · 4');
    release(); await pending; live.hold(undefined); await handle.settle();
    assert.equal(span.textContent, 'JUDE · 4');
    assert.equal(span.firstChild, text);
    assert.equal(first.querySelector('.goal'), goal);
    assert.equal(live.reads.filter(r => r.table === 'goal').length, nestedReads);
    assert.equal(first.querySelector('input'), draft);
    assert.equal(draft.value, 'unsent draft');
    live.rows.player[0].position = 3;
    await live.wake('player'); await handle.settle();
    assert.deepEqual([...screen.querySelectorAll('.player')], [second, first]);
    first.querySelector('button')!.dispatchEvent(new Event('click', { bubbles: true }));
    await tick(); await handle.settle();
    assert.equal(live.rows.selection[0].state, 'on');
    assert.equal(live.writes.length, 1);
    const oldRoot = slots.roots.get('player/p1');
    live.rows.player.splice(0, 1);
    await live.wake('player'); await handle.settle();
    assert(slots.disposed.includes('player/p1'));
    assert.throws(() => oldRoot.admit({ name: 'Late', goals: 99 }), /Disposed/);
    live.rows.player[0].name = 'Bukayo';
    await live.wake('player'); await handle.settle();
    assert.equal(second.querySelector('.solid-leaf span')!.textContent, 'BUKAYO · 2');
    assert.equal(screen.querySelector('.spotlight span')!.textContent, 'GABRIEL · 2');
    assert.equal(live.count('goal'), 1);
    let releaseLate!: () => void;
    live.hold(new Promise<void>(resolve => { releaseLate = resolve; }));
    live.rows.player[0].name = 'Should not publish';
    const late = live.wake('player');
    await tick();
    handle.stop();
    releaseLate(); await late;
    assert.equal(second.querySelector('.solid-leaf span')!.textContent, 'BUKAYO · 2');
    assert.equal(slots.roots.size, 3);
  } finally { handle.stop(); }
  assert.equal(live.count(), 0);
  assert.equal(slots.disposed.length, 3);
});

Deno.test('failed row presentation initialization rejects the actual mount and disposes attached roots', async () => {
  serve();
  const { document } = parseHTML('<html><body><main></main></body></html>');
  globalThis.document = document as unknown as Document;
  const live = store();
  const slots = presentation(() => { throw new ProgramError('Deliberate presentation failure'); });
  await assert.rejects(interpretScreen(document.querySelector('main'), 'https://players.test/', route, live, {}, {
    routes: [route], rowPresentation: slots,
  }), /Deliberate presentation failure/);
  assert.equal(live.count(), 0);
  assert(slots.roots.size >= 1);
  assert.equal(slots.disposed.length, slots.roots.size);
  for (const root of slots.roots.values()) {
    assert(root.root.firstChild, 'Omnishell owns retained DOM after disposal');
    assert.throws(() => root.admit({ name: 'Late', goals: 0 }), /Disposed/);
  }
});

Deno.test('failed SSR presentation cannot produce an admitted document', async () => {
  const slots = presentation(() => { throw new ProgramError('Deliberate SSR leaf failure'); });
  await assert.rejects(served(slots), /Deliberate SSR leaf failure/);
  assert(slots.roots.size >= 1);
  assert.equal(slots.disposed.length, slots.roots.size);
  for (const root of slots.roots.values()) {
    assert.throws(() => root.admit({ name: 'Late', goals: 0 }), /Disposed/);
  }
});
