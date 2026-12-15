import assert from 'node:assert/strict';
import { parseHTML, NodeFilter } from 'linkedom';
const boot = parseHTML('<html><body></body></html>');
Object.assign(globalThis, { document: boot.document, NodeFilter,
  HTMLElement: boot.HTMLElement, customElements: boot.customElements,
  Document: boot.Document, CSSStyleSheet: boot.CSSStyleSheet });
const { evaluateRole } = await import('../../interpreter/jessie.js');
const { templateBoundary: loadBoundary } = await import('./boundary.ts');
const { generateApproval } = await import('./approval.ts');
const templateBoundary = async (source: string) => loadBoundary(source, await generateApproval(source));
const { render } = await import('@lit-labs/ssr');
const { collectResultSync } = await import('@lit-labs/ssr/lib/render-result.js');
const source = await Deno.readTextFile(new URL('./view.jessie', import.meta.url));
const row = { name: 'Jude', goals: 2 };

Deno.test('existing Jessie scan, role evaluation and actual fuel instrumentation accept the template', async () => {
  assert.equal(typeof await evaluateRole(source, 'renderer'), 'function');
  const boundary = await templateBoundary(source);
  const result = boundary.evaluate(row);
  assert.equal(boundary.fuel, 1);
  assert(collectResultSync(render(result)).includes('JUDE'));
  const looping = await templateBoundary('({row, html}) => { while (true) {} }');
  assert.throws(() => looping.evaluate(row), /fuel/i);
  await assert.rejects(templateBoundary('while (true) {} ; ({row, html}) => html`<em>Leader</em>`'), /fuel/i);
  await assert.rejects(templateBoundary('({row, html}) => document.body'), /Jessie facts/);
  await assert.rejects(templateBoundary(source.replace('row.name.toUpperCase()', 'fetch("/secret")')), /Jessie facts/);
});

Deno.test('only bounded primitives and opaque approved templates cross to trusted Lit', async () => {
  for (const expression of [
    '(() => {})', '({nodeType: 1})',
    '({_$litDirective$: () => {}, values: []})',
    '({_$litType$: 1, strings: ["<script>"], values: []})',
    'Promise.resolve("later")',
  ]) {
    const boundary = await templateBoundary(source.replace('row.name.toUpperCase()', expression));
    assert.throws(() => boundary.evaluate(row), /bounded primitives/);
  }
  const forged = await templateBoundary('({row, html}) => ({_$litType$: 1, strings: ["<script>"], values: []})');
  assert.throws(() => forged.evaluate(row), /opaque result/);
  const opaque = await templateBoundary('({row, html}) => { const token = html`<em>Leader</em>`; if (Object.keys(token).length || Object.getPrototypeOf(token) !== null || !Object.isFrozen(token)) throw Error("authority leaked"); return token; }');
  assert(collectResultSync(render(opaque.evaluate(row))).includes('<em>Leader</em>'));
});

Deno.test('unapproved property, event, ref and executable template forms fail before Lit sees them', async () => {
  for (const template of [
    'html`<div .innerHTML=${row.name}></div>`',
    'html`<button @click=${() => {}}>Go</button>`',
    'html`<div ${() => {}}></div>`',
    'html`<script>${row.name}</script>`',
    'html`<img src=${row.name}>`',
  ]) {
    await assert.rejects(templateBoundary(`({row, html}) => ${template}`));
  }
});

Deno.test('row data is frozen and hostile strings remain escaped text', async () => {
  const mutating = await templateBoundary(source.replace('row.name.toUpperCase()', '(row.name = "changed")'));
  assert.throws(() => mutating.evaluate(row), /read only|readonly|Cannot assign/);
  const boundary = await templateBoundary(source);
  const rendered = collectResultSync(render(boundary.evaluate({ name: '<img src=x onerror=alert(1)>', goals: 2 })));
  assert(!rendered.includes('<img'));
  assert(rendered.includes('&lt;IMG'));
  assert.throws(() => boundary.evaluate({ name: 'x'.repeat(1025), goals: 1 }), /Invalid declared/);
});
