import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {chromium, expect} from '@playwright/test';
import {repeatedOverlays} from '../src/native-controls.js';
import {overlayProfiles} from '../src/overlay-profiles.js';

const bundle = await build({
  stdin: {
    contents: `
      ${repeatedOverlays.map(name => `import '@ui-sdk/web/${name}';`).join('\n')}
      import '@ui-sdk/web/combobox';
      import {mountPackage as mountControl} from './src/control-package.js';
      import {mountPackage as mountCombobox} from './src/runtime.js';
      import {interpretScreen} from '../../interpreter/screen.js';
      window.terminal = {mountControl, mountCombobox, interpretScreen};
    `,
    resolveDir: new URL('..', import.meta.url).pathname,
  },
  bundle: true, format: 'esm', platform: 'browser', target: 'es2022', write: false, minify: true,
});

const content = name => `<ui-${name}-content hidden>
  <ui-${name}-title>Edit expense</ui-${name}-title>
  <form data-action="update" data-entity="expense"><input name="title" data-value="{title}"><button type="submit">Save</button></form>
  <ui-${name}-close><button type="button" class="close">Close</button></ui-${name}-close>
</ui-${name}-content>`;
const overlay = name => `<ui-${name} data-sdk-repeated="${name}" data-bind-open="{editing}" data-on-openchange="note">
  <ui-${name}-trigger><button type="button" class="trigger">Edit</button></ui-${name}-trigger>
  ${name === 'popover' ? '' : `<ui-${name}-backdrop hidden></ui-${name}-backdrop>`}
  ${name === 'drawer' ? `<ui-drawer-viewport hidden>${content(name)}</ui-drawer-viewport>` : content(name)}
</ui-${name}>`;
const combobox = `<form data-action="update" data-entity="expense">
  <ui-combobox data-sdk-repeated="combobox" data-bind-open="{editing}" data-on-openchange="note" name="kind" data-value="{kind}">
    <ui-combobox-input><input class="trigger" aria-label="Kind"></ui-combobox-input>
    <ui-combobox-content hidden><ui-combobox-list><ui-combobox-item value="fuel" label="Fuel">Fuel</ui-combobox-item></ui-combobox-list></ui-combobox-content>
  </ui-combobox></form>`;
const slot = `<div data-live="expense_ui" data-filter="id=eq.{id}" data-empty-row='{"id":"{id}","editing":false}'>${overlay('popover').replace(' data-on-openchange="note"', '').replace(/<form.*<\/form>/, '')}</div>`;
const slots = {slot, bare: slot.replace(/data-empty-row='[^']*'/, 'data-empty=""'), moving: slot.replaceAll('{id}', '{ui_id}')};
const screenOf = name => slots[name] ? `<section class="screen" data-screen="expenses"><div data-live="expense"><template data-item><article>${slots[name]}</article></template></div></section>` : `<section class="screen" data-screen="expenses"><div data-live="expense"><template data-item><article>
  <span class="seen" data-text="{seen}"></span>${name === 'combobox' ? combobox : overlay(name)}
</article></template></div></section>`;

const domOf = kind => {
  const name = slots[kind] ? 'popover' : kind;
  if (name === 'combobox') return undefined;
  const {dom} = overlayProfiles[name];
  const at = targets => targets.map(target => ({repeated: name, ...target}));
  return {profile: `ui-sdk/control-${name}-v1`, opaque: at(dom.opaque), effects: {
    presentation: at(dom.presentation), focus: at(dom.focus), selection: [], scroll: [], output: [], document: dom.document,
  }};
};

const html = (name, rows) => `<!doctype html><html><body><button id="outside">Outside</button><div id="mount"></div><script type="module">
import '/app.js';
const rows = ${JSON.stringify(rows)};
const ui = [];
const subs = new Set(), patches = [];
let refuse = false;
// A held write lands in its table, or is refused, once released.
let held, release;
// One late wake per burst, as the terminal's store sends them.
let waking;
const wake = () => { waking ??= setTimeout(() => { waking = undefined; for (const [entity, fn] of subs) fn({entity}); }, 20); };
const store = {
  async query(table, _order, opts) { return this.answer(table, null, opts).map(row => ({...row})); },
  async write(table, list) {
    for (const {key, row, absent} of list) {
      const at = ui.find(row => row.id === key);
      if (at) Object.assign(at, row); else ui.push({...absent, ...row, id: key});
    }
    wake();
  },
  subscribe(table, fn) { const entry = [table, fn]; subs.add(entry); return () => subs.delete(entry); },
  answer(table, _order, {filter} = {}) { return table === 'expense' ? rows : ui.filter(row => filter === 'id=eq.' + row.id); },
  async patch(entity, list) {
    const refused = refuse;
    if (refused) await held;
    if (refused) throw Object.assign(new Error('refused'), {name: 'NonRetriableError'});
    patches.push(...list);
    for (const {key, changes} of list) Object.assign((entity === 'expense' ? rows : ui).find(row => row.id === key), changes);
    wake();
    await held;
  },
};
const dom = ${JSON.stringify(domOf(name)) ?? 'undefined'};
const spec = {version: 1, name: 'editor', repeated: '${slots[name] ? 'popover' : name}'};
const mount = '${name}' === 'combobox'
  ? (screen, env) => terminal.mountCombobox(screen, env, {...spec, kind: 'sdk-combobox'})
  : (screen, env) => terminal.mountControl(screen, env, {...spec, kind: 'sdk-control', control: spec.repeated, local: true, config: {}});
const handle = await terminal.interpretScreen(document.getElementById('mount'), location.origin + '/',
  {screen: 'expenses', files: {html: 'screen.html', css: 'screen.css', handlers: ['shell/handlers/note.js']}, hatches: ['editor']},
  store, {}, {
    hostDom: {editor: {kind: 'host-dom', note: 'Row editor', src: 'shell/hatches/editor.js', ...(dom ? {dom} : {})}},
    hostDomModules: {'shell/hatches/editor.js': {default: mount}},
    cfg: {routes: [], schema: {expense: {fields: []}, expense_ui: {fields: []}}},
  });
window.probe = {handle, rows, ui, patches, wake, set(id, changes) { Object.assign(rows.find(row => row.id === id), changes); wake(); }, refuse(value) { refuse = value; }, hold() { held = new Promise(resolve => { release = () => { held = undefined; resolve(); }; }); }, release() { release(); }};
</script></body></html>`;

const ses = await readFile(new URL('../../../interpreter/vendor/ses.umd.min.js', import.meta.url), 'utf8');
const note = `({context, event}) => ({updates: [{op: 'patch', id: event.id, row: {seen: String(event.detail.value)}}]})`;

async function onScreen(name, rows, check) {
  const files = {
    '/app.js': ['text/javascript', bundle.outputFiles[0].text],
    '/vendor/ses.umd.min.js': ['text/javascript', ses],
    '/shell/handlers/note.js': ['text/javascript', note],
    '/screen.css': ['text/css', ''],
    '/screen.html': ['text/html', screenOf(name)],
  };
  const server = createServer((request, response) => {
    const [type, body] = files[request.url] ?? ['text/html', html(name, rows)];
    response.writeHead(200, {'content-type': type});
    response.end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage({reducedMotion: 'reduce'});
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(() => window.probe);
    await check(page, id => page.locator(`article[data-id="${id}"]`));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

const row = (id, editing = false) => ({id, title: `Expense ${id}`, kind: '', seen: '', editing});

for (const name of [...repeatedOverlays, 'combobox']) {
  const panel = article => article.locator(`ui-${name}-content`);
  const editing = (page, id) => page.evaluate(id => probe.rows.find(row => row.id === id).editing, id);

  test(`${name}: a row's field follows the reader and the reader's screen follows the field`, () => onScreen(name, [row('r1'), row('r2')], async (page, at) => {
    await expect(panel(at('r1'))).toBeHidden();
    await at('r1').locator('.trigger').click();
    await expect(panel(at('r1'))).toBeVisible();
    await expect.poll(() => editing(page, 'r1')).toBe(true);
    await expect(at('r1').locator('.seen')).toHaveText('true');
    await expect(panel(at('r2'))).toBeHidden();

    await page.keyboard.press('Escape');
    await expect(panel(at('r1'))).toBeHidden();
    await expect.poll(() => editing(page, 'r1')).toBe(false);
    await expect(at('r1').locator('.seen')).toHaveText('false');

    // Rewinding and advancing the row moves the component and writes nothing.
    const writes = await page.evaluate(() => probe.patches.length);
    await page.evaluate(() => probe.set('r2', {editing: true}));
    await expect(panel(at('r2'))).toBeVisible();
    await page.evaluate(() => probe.set('r2', {editing: false}));
    await expect(panel(at('r2'))).toBeHidden();
    assert.equal(await page.evaluate(() => probe.patches.length), writes);
  }));

  test(`${name}: a screen built from its rows alone shows what they hold, before and after a pause`, () => onScreen(name, [row('r1'), row('r2', true)], async (page, at) => {
    await expect(panel(at('r2'))).toBeVisible();
    await expect(panel(at('r1'))).toBeHidden();
    await page.evaluate(() => probe.handle.pause());
    await expect(panel(at('r2'))).toBeHidden();
    assert.equal(await editing(page, 'r2'), true);
    await page.evaluate(() => probe.handle.resume());
    await expect(panel(at('r2'))).toBeVisible();
    assert.deepEqual(await page.evaluate(() => probe.patches), []);
  }));

  test(`${name}: a refused open closes again`, () => onScreen(name, [row('r1')], async (page, at) => {
    await page.evaluate(() => probe.refuse(true));
    await at('r1').locator('.trigger').click();
    await expect(page.locator('.screen')).toHaveAttribute('data-state', 'validation-error');
    await expect(panel(at('r1'))).toBeHidden();
    assert.equal(await editing(page, 'r1'), false);
  }));
}

for (const name of repeatedOverlays) {
  test(`${name}: a refresh keeps an open panel's unsent text and focus, and its row's form still submits`, () => onScreen(name, [row('r1')], async (page, at) => {
    await at('r1').locator('.trigger').click();
    const title = at('r1').locator('input[name="title"]');
    await title.fill('Taxi');
    await page.evaluate(() => probe.set('r1', {kind: 'fuel'}));
    await expect(title).toHaveValue('Taxi');
    await expect(title).toBeFocused();
    await at('r1').locator('button[type="submit"]').click();
    await expect.poll(() => page.evaluate(() => probe.rows[0].title)).toBe('Taxi');
    await at('r1').locator('.close').click();
    await expect(panelOf(at('r1'), name)).toBeHidden();
    await expect.poll(() => page.evaluate(() => probe.rows[0].editing)).toBe(false);
  }));
}

test('a tab-local slot holds the open state of a replicated row, from its first open', () => onScreen('slot', [row('r1'), row('r2')], async (page, at) => {
  const panel = id => panelOf(at(id), 'popover');
  await at('r1').locator('.trigger').click();
  await expect(panel('r1')).toBeVisible();
  await expect.poll(() => page.evaluate(() => probe.ui)).toEqual([{id: 'r1', editing: true}]);
  await at('r1').locator('.close').click();
  await expect(panel('r1')).toBeHidden();
  await expect.poll(() => page.evaluate(() => probe.ui)).toEqual([{id: 'r1', editing: false}]);
  await page.evaluate(() => { probe.ui.push({id: 'r2', editing: true}); probe.wake(); });
  await expect(panel('r2')).toBeVisible();
  await expect(panel('r1')).toBeHidden();
}));

test('a slot that loses its row closes its overlay, and binds again when a row returns', () => onScreen('bare', [row('r1')], async (page, at) => {
  const panel = panelOf(at('r1'), 'popover');
  const hold = rows => page.evaluate(rows => { probe.ui.splice(0, probe.ui.length, ...rows); probe.wake(); }, rows);
  // Before a first row as after the last, nothing holds an open panel.
  await at('r1').locator('.trigger').click();
  await expect(panel).toBeHidden();
  await hold([{id: 'r1', editing: true}]);
  await expect(panel).toBeVisible();
  await hold([]);
  await expect(panel).toBeHidden();
  await at('r1').locator('.trigger').click();
  await expect(panel).toBeHidden();
  await hold([{id: 'r1', editing: false}]);
  await page.waitForTimeout(100);
  await at('r1').locator('.trigger').click();
  await expect(panel).toBeVisible();
  await expect.poll(() => page.evaluate(() => probe.ui)).toEqual([{id: 'r1', editing: true}]);
}));

test('a slot pointed at another row writes the row it shows now', () => onScreen('moving', [{...row('r1'), ui_id: 'a'}], async (page, at) => {
  const panel = panelOf(at('r1'), 'popover');
  await at('r1').locator('.trigger').click();
  await expect(panel).toBeVisible();
  await expect.poll(() => page.evaluate(() => probe.ui)).toEqual([{id: 'a', editing: true}]);
  await page.evaluate(() => probe.set('r1', {ui_id: 'b'}));
  await expect(panel).toBeHidden();
  await at('r1').locator('.trigger').click();
  await expect(panel).toBeVisible();
  await expect.poll(() => page.evaluate(() => probe.ui)).toEqual([{id: 'a', editing: true}, {id: 'b', editing: true}]);
  await at('r1').locator('.close').click();
  await expect.poll(() => page.evaluate(() => probe.ui)).toEqual([{id: 'a', editing: true}, {id: 'b', editing: false}]);
}));

test('a newer template moves the open state to the field it names, on the overlay already standing', () => onScreen('popover', [{...row('r1'), previewing: false}], async (page, at) => {
  await page.evaluate(html => probe.handle.morph(html), screenOf('popover').replace('{editing}', '{previewing}'));
  await at('r1').locator('.trigger').click();
  await expect(panelOf(at('r1'), 'popover')).toBeVisible();
  await expect.poll(() => page.evaluate(() => { const {editing, previewing} = probe.rows[0]; return {editing, previewing}; })).toEqual({editing: false, previewing: true});
}));

test('a newer template can take away and add a combobox binding', () => onScreen('combobox', [row('r1')], async (page, at) => {
  const panel = panelOf(at('r1'), 'combobox');
  const held = () => page.evaluate(() => probe.rows[0].editing);
  const bare = screenOf('combobox').replace(' data-bind-open="{editing}"', '');
  await page.evaluate(html => probe.handle.morph(html), bare);
  await at('r1').locator('.trigger').click();
  await expect(panel).toBeVisible();
  await expect(at('r1').locator('.seen')).toHaveText('true');
  assert.equal(await held(), false);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await page.evaluate(html => probe.handle.morph(html), screenOf('combobox'));
  await at('r1').locator('.trigger').click();
  await expect(panel).toBeVisible();
  await expect.poll(held).toBe(true);
}));

test('a row closed while its open is still being written ends closed', () => onScreen('popover', [row('r1')], async (page, at) => {
  const panel = panelOf(at('r1'), 'popover');
  await page.evaluate(() => probe.hold());
  await at('r1').locator('.trigger').click();
  await expect.poll(() => page.evaluate(() => probe.rows[0].editing)).toBe(true);
  await page.evaluate(() => probe.set('r1', {editing: false, seen: 'closed'}));
  await expect(at('r1').locator('.seen')).toHaveText('closed');
  await page.evaluate(() => probe.release());
  await expect(panel).toBeHidden();
}));

test('a close refused after the reader left reopens on return, not on the paused screen', () => onScreen('dialog', [row('r1', true)], async (page, at) => {
  const panel = panelOf(at('r1'), 'dialog');
  const open = () => at('r1').locator('ui-dialog').evaluate(element => element.open);
  await expect(panel).toBeVisible();
  await page.evaluate(() => { probe.refuse(true); probe.hold(); });
  await at('r1').locator('.close').click();
  await expect(panel).toBeHidden();
  await page.evaluate(() => { probe.handle.pause(); probe.release(); });
  await page.waitForTimeout(100);
  assert.equal(await open(), false);
  await page.evaluate(() => probe.handle.resume());
  await expect(panel).toBeVisible();
}));

function panelOf(article, name) {
  return article.locator(`ui-${name}-content`);
}
