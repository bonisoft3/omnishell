import assert from 'node:assert/strict';
import { parseHTML, NodeFilter } from 'linkedom';
import { renderDocument } from '../../interpreter/document.js';
import { interpretScreen } from '../../interpreter/screen.js';
import { controlProperties } from '../../server/linkedom-controls.ts';
import '../../interpreter/vendor/ses.umd.min.js';
import { ProgramError } from '../../interpreter/fragment.js';
import { store } from '../solid-frontend/fixture.ts';

const bootstrap = parseHTML('<html><body></body></html>');
Object.assign(globalThis, { document: bootstrap.document, NodeFilter,
  HTMLElement: bootstrap.HTMLElement, customElements: bootstrap.customElements,
  Document: bootstrap.Document, CSSStyleSheet: bootstrap.CSSStyleSheet });
const { templateBoundary } = await import('./boundary.ts');
const { presentation } = await import('./adapter.ts');
const approval = JSON.parse(await Deno.readTextFile(new URL('./approval.json', import.meta.url)));
const boundary = await templateBoundary(await Deno.readTextFile(new URL('./view.jessie', import.meta.url)), approval);
const route = { path: '/', screen: 'players', nav: { label: 'Players' }, files: { html: 'players.html', css: 'players.css', handlers: [] } };
const tick = () => new Promise(resolve => setTimeout(resolve, 10));
const template = await Deno.readTextFile(new URL('./players.html', import.meta.url));

function serve() {
  globalThis.fetch = ((url: unknown) => {
    const path = String(url);
    if (path.endsWith('.html')) return Promise.resolve(new Response(template));
    if (path.endsWith('.css')) return Promise.resolve(new Response(''));
    throw new Error(`Unexpected fetch: ${path}`);
  }) as typeof fetch;
}
async function served(slots = presentation(boundary, true)) {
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
  assert(html.includes('<!--lit-part'));
  assert(!html.includes('unrelated author comment'));
  assert(!html.includes('Unregistered marker comment'));
  const { document, Event } = parseHTML(html);
  controlProperties(document);
  globalThis.document = document as unknown as Document;
  const mount = document.querySelector('.shell-screen[data-served]')!;
  const screen = mount.querySelector('.screen')!;
  const first = screen.querySelector('.player[data-id="p1"]')!;
  const second = screen.querySelector('.player[data-id="p2"]')!;
  const span = first.querySelector('[data-presentation-leaf] strong')!, text = [...span.childNodes].find(node => node.nodeType === 3);
  const goal = first.querySelector('.goal')!;
  const draft = first.querySelector('input')!;
  draft.value = 'unsent draft';
  assert.equal(span.textContent, 'BELLINGHAM');
  const cas = document.querySelector('meta[name="pronto-cas"]')!.getAttribute('content');
  const live = store(), slots = presentation(boundary, false);
  const handle = await interpretScreen(mount, 'https://players.test/', route, live, {}, {
    routes: [route], served: { screen, cas }, rowPresentation: slots,
  });
  try {
    assert.equal(first.querySelector('[data-presentation-leaf] strong'), span);
    assert.equal([...span.childNodes].find(node => node.nodeType === 3), text);
    assert.equal(first.querySelector('.goal'), goal);
    assert.equal(draft.value, 'unsent draft');
    assert.equal(slots.roots.size, 3);
    const nestedReads = live.reads.filter(r => r.table === 'goal').length;
    let release!: () => void;
    live.hold(new Promise<void>(resolve => { release = resolve; }));
    live.rows.player[0].name = 'Jude';
    const pending = live.wake('player');
    await tick();
    assert.equal(span.textContent, 'BELLINGHAM');
    live.rows.spotlight[0].name = 'Gabriel';
    await live.wake('spotlight');
    assert.equal(screen.querySelector('.spotlight strong')!.textContent, 'GABRIEL');
    assert.equal(span.textContent, 'BELLINGHAM');
    release(); await pending; live.hold(undefined); await handle.settle();
    assert.equal(span.textContent, 'JUDE');
    assert.equal([...span.childNodes].find(node => node.nodeType === 3), text);
    assert.equal(first.querySelector('.goal'), goal);
    assert.equal(live.reads.filter(r => r.table === 'goal').length, nestedReads);
    assert.equal(first.querySelector('input'), draft);
    assert.equal(draft.value, 'unsent draft');
    const beforeReorder = boundary.evaluations;
    live.rows.player[0].position = 3;
    await live.wake('player'); await handle.settle();
    assert.deepEqual([...screen.querySelectorAll('.player')], [second, first]);
    assert.equal(boundary.evaluations - beforeReorder, 2, 'unattributed parent wake reevaluates both player templates');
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
    assert.equal(second.querySelector('[data-presentation-leaf] strong')!.textContent, 'BUKAYO');
    assert.equal(screen.querySelector('.spotlight strong')!.textContent, 'GABRIEL');
    assert.equal(live.count('goal'), 1);
    let releaseLate!: () => void;
    live.hold(new Promise<void>(resolve => { releaseLate = resolve; }));
    live.rows.player[0].name = 'Should not publish';
    const late = live.wake('player');
    await tick();
    handle.stop();
    releaseLate(); await late;
    assert.equal(second.querySelector('[data-presentation-leaf] strong')!.textContent, 'BUKAYO');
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
  const slots = presentation(boundary, false, () => { throw new ProgramError('Deliberate presentation failure'); });
  await assert.rejects(interpretScreen(document.querySelector('main'), 'https://players.test/', route, live, {}, {
    routes: [route], rowPresentation: slots,
  }), /Deliberate presentation failure/);
  assert.equal(live.count(), 0);
  assert(slots.roots.size >= 1);
  assert.equal(slots.disposed.length, slots.roots.size);
  for (const root of slots.roots.values()) {
    assert.throws(() => root.admit({ name: 'Late', goals: 0 }), /Disposed/);
  }
});

Deno.test('failed SSR presentation cannot produce an admitted document', async () => {
  const slots = presentation(boundary, true, () => { throw new ProgramError('Deliberate SSR leaf failure'); });
  await assert.rejects(served(slots), /Deliberate SSR leaf failure/);
  assert(slots.roots.size >= 1);
  assert.equal(slots.disposed.length, slots.roots.size);
  for (const root of slots.roots.values()) {
    assert.throws(() => root.admit({ name: 'Late', goals: 0 }), /Disposed/);
  }
});

Deno.test('official hydration trusts carried data and does not certify it matches SSR', () => {
  const { document } = parseHTML('<article data-id="bad"><div data-presentation-leaf="lit"></div></article>');
  const row = document.querySelector('article')!;
  const ssr = presentation(boundary, true);
  ssr.create(row, 'player')!.admit({ name: 'Jude', goals: 2 });
  ssr.roots.get('player/bad').dispose();
  const target = row.firstElementChild!;
  const original = target.querySelector('strong');
  target.setAttribute('data-lit-snapshot', encodeURIComponent(JSON.stringify({ name: 'Jude', goals: 0 })));
  const client = presentation(boundary, false);
  const attachment = client.create(row, 'player')!;
  try {
    attachment.admit({ name: 'Jude', goals: 0 });
    assert.equal(target.querySelector('span')!.textContent, '4 goals');
    assert.equal(target.querySelectorAll('em').length, 0);
    assert.equal(target.querySelector('strong'), original);
  } finally { attachment.dispose(); }
});

Deno.test('official hydration rejects a wrong template digest without a custom recovery renderer', () => {
  const { document } = parseHTML('<article data-id="bad"><div data-presentation-leaf="lit"></div></article>');
  const row = document.querySelector('article')!;
  const ssr = presentation(boundary, true);
  ssr.create(row, 'player')!.admit({ name: 'Jude', goals: 2 });
  ssr.roots.get('player/bad').dispose();
  const target = row.firstElementChild!;
  const original = target.querySelector('strong');
  target.firstChild!.textContent = 'lit-part invalid-digest';
  const client = presentation(boundary, false);
  const attachment = client.create(row, 'player')!;
  try {
    assert.throws(() => attachment.admit({ name: 'Jude', goals: 2 }), /hydration|hydrate|mismatch/i);
    assert.equal(target.querySelector('strong'), original);
  } finally { attachment.dispose(); }
});
