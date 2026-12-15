import assert from 'node:assert/strict';
import { parseHTML, NodeFilter } from 'linkedom';
import { renderDocument } from '../../interpreter/document.js';
import { interpretScreen } from '../../interpreter/screen.js';
import { controlProperties } from '../../server/linkedom-controls.ts';
import { store } from '../solid-frontend/fixture.ts';
const boot = parseHTML('<html><body></body></html>');
Object.assign(globalThis, { document: boot.document, NodeFilter,
  HTMLElement: boot.HTMLElement, customElements: boot.customElements,
  Document: boot.Document, CSSStyleSheet: boot.CSSStyleSheet });
const { templateBoundary } = await import('./boundary.ts');
const { generateApproval } = await import('./approval.ts');
const { presentation } = await import('./adapter.ts');
const source = await Deno.readTextFile(new URL('./attributes-view.jessie',import.meta.url));
const policy = { attributes: ['class', 'title'] };
const load = async (text = source) => templateBoundary(text, await generateApproval(text, policy));

Deno.test('attribute extension is opt-in and refuses effect/property/URL/ref contexts', async () => {
  await assert.rejects(generateApproval(source));
  for (const attribute of ['onclick', '@click', '.innerHTML', 'href', 'src', 'style', 'data-live', 'role', 'aria-pressed']) {
    await assert.rejects(generateApproval('({row,html}) => html`<button '+attribute+'="${row.name}">x</button>`', policy));
    await assert.rejects(generateApproval(source, {attributes:[attribute]}));
  }
  for (const text of [
    source.replace("${row.goals > 1 ? 'selected' : 'idle'}", 'prefix-${row.goals > 1}'),
    source.replace("${row.goals > 1 ? 'selected' : 'idle'}", '${row.goals}${row.goals}'),
    '({row,html}) => html`<button ${row.name}="value">x</button>`',
  ]) await assert.rejects(generateApproval(text, policy));
  for (const value of ['({})', '(() => {})', 'html`<span>x</span>`', 'true']) {
    const boundary = await load(source.replace("row.goals > 1 ? 'selected' : 'idle'", value));
    assert.throws(() => boundary.evaluate({name:'Ada',goals:2}), /scalar contract/);
  }
});

Deno.test('counterexample: LinkeDOM attribute hydration misaligns parts while outer machine still works', async () => {
  const boundary = await load();
  const template = await Deno.readTextFile(new URL('./players.html', import.meta.url));
  const route = {path:'/',screen:'players',nav:{label:'Players'},files:{html:'players.html',css:'players.css',handlers:[]}};
  globalThis.fetch = ((url: unknown) => {
    if (String(url).endsWith('.html')) return Promise.resolve(new Response(template));
    if (String(url).endsWith('.css')) return Promise.resolve(new Response(''));
    throw new Error(`Unexpected fetch ${url}`);
  }) as typeof fetch;
  controlProperties(parseHTML('').document);
  const backend = store(), serverSlots = presentation(boundary,true);
  const served = await renderDocument({
    entry:'<!doctype html><html><head></head><body><main id="app"></main><script type="module" src="boot.js"></script></body></html>',
    parse:(html:string)=>parseHTML(html).document,
    cfg:{app:'players',routes:[route],tables:['player','spotlight','goal','selection']},
    appBase:new URL('https://players.test/'),route,store:backend,messages:{},rows:true,
    origin:'https://players.test',here:'/',rowPresentation:serverSlots,
  });
  served.handle.stop();
  const {document,Event}=parseHTML(served.html);controlProperties(document);
  globalThis.document=document as unknown as Document;
  const mount=document.querySelector('.shell-screen[data-served]')!;
  const screen=mount.querySelector('.screen')!;
  const row=screen.querySelector('.player[data-id="p1"]')!;
  const button=row.querySelector('[data-presentation-leaf] span')!;
  assert.equal(button.getAttribute('class'),'selected');
  const live=store(), slots=presentation(boundary,false);
  const handle=await interpretScreen(mount,'https://players.test/',route,live,{}, {
    routes:[route],served:{screen,cas:document.querySelector('meta[name="pronto-cas"]')!.getAttribute('content')},rowPresentation:slots,
  });
  try {
    assert.equal(row.querySelector('[data-presentation-leaf] span'),button);
    live.rows.player[0].goals=0;
    live.rows.player[0].name='" onclick="attack <script>bad</script>';
    await live.wake('player');await handle.settle();
    assert.equal(button.getAttribute('class'),'selected');
    assert.equal(button.textContent,'idle');
    assert.equal(button.getAttribute('title'),'Bellingham');
    assert.equal(button.hasAttribute('onclick'),false);
    assert.equal(button.querySelector('script'),null);
    assert.equal('pressed' in live.rows.player[0],false);
    assert.equal(live.writes.length,0);
    row.querySelector('[data-machine]')!.dispatchEvent(new Event('click',{bubbles:true}));
    await new Promise(resolve=>setTimeout(resolve,20));await handle.settle();
    assert.equal(live.rows.selection[0].state,'on');
    assert.equal(live.writes.length,1);
    assert.equal(row.querySelector('[data-presentation-leaf] span'),button);
  } finally {handle.stop()}
  assert.equal(live.count(),0);
  assert.throws(()=>slots.roots.get('player/p1').admit({name:'Late',goals:2}),/Disposed/);
});

Deno.test('counterexample also occurs in direct Lit plus LinkeDOM without Omnishell or SES boundary', async () => {
  const {html,render}=await import('lit-html');
  const target=document.createElement('div');
  const view=(value:string)=>html`<span class="${value}">text</span>`;
  render(view('first'),target);render(view('next'),target);
  assert.notEqual(target.firstElementChild!.getAttribute('class'),'next');
  assert.match(target.firstElementChild!.getAttribute('class$lit$')!,/^lit\$/);
});
