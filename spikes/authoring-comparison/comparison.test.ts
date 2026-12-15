import assert from 'node:assert/strict';
import { parseHTML, NodeFilter } from 'linkedom';
import { renderDocument } from '../../interpreter/document.js';
import { interpretScreen } from '../../interpreter/screen.js';
import { controlProperties } from '../../server/linkedom-controls.ts';
import '../../interpreter/vendor/ses.umd.min.js';
import { store } from '../solid-frontend/fixture.ts';

const variant = Deno.args[0];
if (variant !== 'native' && variant !== 'lit') throw new Error('Choose native or lit');
const boot = parseHTML('<html><body></body></html>');
Object.assign(globalThis, { document: boot.document, NodeFilter,
  HTMLElement: boot.HTMLElement, customElements: boot.customElements,
  Document: boot.Document, CSSStyleSheet: boot.CSSStyleSheet });
const candidate = await import(`./${variant}/submission.ts`);
const { route, files } = candidate;
const diagnostics: Record<string, unknown> = { variant };
const tick = () => new Promise(resolve => setTimeout(resolve, 10));

function serve() {
  globalThis.fetch = ((url: unknown) => {
    const path = new URL(String(url), 'https://comparison.test/').pathname.slice(1);
    if (!Object.hasOwn(files, path)) throw new Error(`Unexpected request ${path}`);
    return Promise.resolve(new Response(files[path]));
  }) as typeof fetch;
}
function badgeVisible(row: any) {
  const badge = row.querySelector('.leader-badge');
  return Boolean(badge && !badge.closest('[hidden]') && badge.textContent.trim() === 'Leader');
}
function content(screen: any, id: string, name: string, goals: number) {
  const row = screen.querySelector(`.player[data-id="${id}"]`);
  assert(row, `missing row ${id}`);
  assert.equal(row.querySelector('.player-name')?.textContent.trim(), name.toUpperCase());
  assert.equal(row.querySelector('.goal-count')?.textContent.trim(), `${goals} ${goals === 1 ? 'goal' : 'goals'}`);
  assert.equal(badgeVisible(row), goals >= 2);
  assert.equal(row.querySelector('a.player-link')?.getAttribute('href'), `/jogador/${id}`);
  return row;
}

Deno.test(`${variant}: common SSR, adoption, update and lifecycle acceptance`, async () => {
  serve();
  controlProperties(boot.document);
  const backend = store();
  const result = await renderDocument({
    entry: '<!doctype html><html><head></head><body><main id="app"></main><script type="module" src="./boot.js"></script></body></html>',
    parse: (text: string) => parseHTML(text).document,
    cfg: { app: 'players', routes: [route], tables: ['player', 'goal', 'selection'] },
    appBase: new URL('https://comparison.test/'), route, store: backend, messages: {},
    rows: true, origin: 'https://comparison.test', here: '/',
    rowPresentation: await candidate.presentation(true),
  });
  try {
    const ssr = parseHTML(result.html).document;
    content(ssr, 'p1', 'Bellingham', 2);
    content(ssr, 'p2', 'Saka', 1);
    assert.equal(backend.writes.length, 0);
    assert(backend.reads.some(r => r.table === 'player' && r.filter.split('&').includes('limit=41')));
    assert(backend.reads.some(r => r.table === 'goal' && r.filter.includes('player_id=eq.p1') && r.filter.includes('game_id=eq.g1') && r.filter.split('&').includes('limit=40')));
    assert(backend.reads.every(r => ['player', 'goal', 'selection'].includes(r.table)));
    diagnostics.ssrReads = backend.reads;
  } finally { result.handle.stop(); }
  assert.equal(backend.count(), 0);

  const { document, Event } = parseHTML(result.html);
  controlProperties(document);
  globalThis.document = document as unknown as Document;
  const mount = document.querySelector('.shell-screen[data-served]')!;
  const screen = mount.querySelector('.screen')!;
  const first = content(screen, 'p1', 'Bellingham', 2);
  const second = content(screen, 'p2', 'Saka', 1);
  const initialName = first.querySelector('.player-name');
  const initialNameText = initialName.firstChild;
  const goal = first.querySelector('.goal');
  assert.equal(goal?.textContent.trim(), '12');
  const draft = first.querySelector('input.draft');
  assert(draft);
  draft.value = 'unsent draft';
  const cas = document.querySelector('meta[name="pronto-cas"]')!.getAttribute('content');
  const live = store();
  const handle = await interpretScreen(mount, 'https://comparison.test/', route, live, {}, {
    routes: [route], served: { screen, cas }, rowPresentation: await candidate.presentation(false),
  });
  let release: (() => void) | undefined;
  try {
    assert.equal(screen.querySelector('.player[data-id="p1"]'), first);
    assert.equal(first.querySelector('.goal'), goal);
    assert.equal(first.querySelector('input.draft'), draft);
    assert.equal(draft.value, 'unsent draft');
    diagnostics.adoptedNameElement = first.querySelector('.player-name') === initialName;
    diagnostics.adoptedNameText = first.querySelector('.player-name').firstChild === initialNameText;
    assert.equal(live.writes.length, 0);
    const nestedReads = live.reads.filter(r => r.table === 'goal').length;
    live.hold(new Promise<void>(resolve => { release = resolve; }));
    Object.assign(live.rows.player[0], { name: 'Jude', goals: 0 });
    const pending = live.wake('player');
    await tick();
    content(screen, 'p1', 'Bellingham', 2);
    release!(); release = undefined;
    await pending; live.hold(undefined); await handle.settle();
    content(screen, 'p1', 'Jude', 0);
    assert.equal(first.querySelector('.goal'), goal);
    assert.equal(live.reads.filter(r => r.table === 'goal').length, nestedReads);
    assert.equal(first.querySelector('input.draft'), draft);
    assert.equal(draft.value, 'unsent draft');
    diagnostics.updatedNameElement = first.querySelector('.player-name') === initialName;
    diagnostics.updatedNameText = first.querySelector('.player-name').firstChild === initialNameText;
    Object.assign(live.rows.player[0], { goals: 1, position: 3 });
    await live.wake('player'); await handle.settle();
    content(screen, 'p1', 'Jude', 1);
    assert.deepEqual([...screen.querySelectorAll('article.player')], [second, first]);
    first.querySelector('button.select-player').dispatchEvent(new Event('click', { bubbles: true }));
    await tick(); await handle.settle();
    assert.equal(live.writes.length, 1);
    assert.equal(live.rows.selection[0].state, 'on');
    live.rows.player.splice(0, 1);
    await live.wake('player'); await handle.settle();
    assert.equal(screen.querySelector('.player[data-id="p1"]'), null);
    assert.equal(live.count('goal'), 1);
    live.rows.player[0].name = '<img src=x onerror=alert(1)>';
    await live.wake('player'); await handle.settle();
    content(screen, 'p2', '<img src=x onerror=alert(1)>', 1);
    assert.equal(second.querySelectorAll('img,script').length, 0);
    diagnostics.browserReads = live.reads;
  } finally { release?.(); handle.stop(); }
  assert.equal(live.count(), 0);
  const stopped = screen.innerHTML;
  live.rows.player[0].name = 'After stop';
  await live.wake('player');
  assert.equal(screen.innerHTML, stopped);
  await Deno.writeTextFile(new URL(`./${variant}/acceptance-result.json`, import.meta.url), JSON.stringify(diagnostics, null, 2) + '\n');
});
