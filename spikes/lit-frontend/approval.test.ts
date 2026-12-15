import assert from 'node:assert/strict';
import { generateApproval } from './approval.ts';
import { parseHTML, NodeFilter } from 'linkedom';
const boot = parseHTML('<html><body></body></html>');
Object.assign(globalThis, { document: boot.document, NodeFilter,
  HTMLElement: boot.HTMLElement, customElements: boot.customElements,
  Document: boot.Document, CSSStyleSheet: boot.CSSStyleSheet });
const { templateBoundary } = await import('./boundary.ts');
const source = await Deno.readTextFile(new URL('./view.jessie', import.meta.url));
const row = { name: 'Jude', goals: 2 };

Deno.test('single authored source deterministically generates the checked approval artifact', async () => {
  const generated = await generateApproval(source);
  assert.deepEqual(generated, await generateApproval(source));
  assert.deepEqual(generated, JSON.parse(await Deno.readTextFile(new URL('./approval.json', import.meta.url))));
  assert.equal(generated.templates.length, 2);
  assert.deepEqual(generated.templates.find(template => template.nested.length === 3)!.nested, [false, false, true]);
  await assert.rejects(templateBoundary(source + '\n', generated), /does not match/);
});

Deno.test('executable structure and all non-text interpolation contexts fail build approval', async () => {
  for (const literal of [
    '<script>${row.name}</script>', '<style>${row.name}</style>',
    '<img src="javascript:alert(1)">', '<div style="color:red">x</div>',
    '<div onclick="alert(1)">x</div>', '<div data-live="goal">x</div>',
    '<div .innerHTML=${row.name}></div>', '<button @click=${row.name}>x</button>',
    '<div ${row.name}></div>', '<div class="${row.name}">x</div>',
    '<${row.name}>x</${row.name}>', '<div ${row.name}="x"></div>',
    '<!--${row.name}-->', '<div><!--static--></div>', '<textarea>${row.name}</textarea>',
    '<table>${row.name}</table>', '<div class="a" class="b">x</div>',
    '<div><span></div>', '<p><div>${row.name}</div></p>',
    '<div title="unterminated>${row.name}</div>', '<div>&amp${row.name};</div>',
    '<svg><text>${row.name}</text></svg>',
  ]) {
    await assert.rejects(generateApproval('({row,html}) => html`' + literal + '`'), undefined, literal);
  }
});

Deno.test('policy normalization cannot certify the original literal', async () => {
  for (const literal of [
    '<a href="javascript:alert(1)">x</a>',
    '<a href="/" target="_blank">x</a>',
  ]) {
    await assert.rejects(generateApproval('({html}) => html`' + literal + '`'), /policy changes/);
  }
  const accepted = await generateApproval('({html}) => html`<a href="/" target="_blank" rel="noopener noreferrer">x</a>`');
  assert.equal(accepted.templates.length, 1);
});

Deno.test('runtime literal manipulation and context-invalid nested templates remain refused', async () => {
  const forged = '({html}) => { const allowed = html`<em>Leader</em>`; const parts = ["<script>bad</script>"]; Object.defineProperty(parts,"raw",{value:parts}); return html(Object.freeze(parts)); }';
  const boundary = await templateBoundary(forged, await generateApproval(forged));
  assert.throws(() => boundary.evaluate(row), /build-approved/);
  const misplaced = '({html}) => html`<span>${html`<div>block</div>`}</span>`';
  const constrained = await templateBoundary(misplaced, await generateApproval(misplaced));
  assert.throws(() => constrained.evaluate(row), /div-only ancestry/);
  await assert.rejects(generateApproval('({html}) => html.raw`<div>x</div>`'), /approved html tag/);
});

Deno.test('invalid cooked escapes and placeholder-marker collisions are refused', async () => {
  await assert.rejects(generateApproval("({html}) => html`\\u{INVALID}`"), /Invalid template escape/);
  await assert.rejects(generateApproval('({html}) => html`<span>__OMNISHELL_LIT_SLOT_0__</span>`'), /Reserved interpolation/);
});
