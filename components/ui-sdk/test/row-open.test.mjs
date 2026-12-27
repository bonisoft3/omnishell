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
// A form on the replicated row, in an overlay whose tab-local slot holds its open state.
const saving = name => `<div data-live="expense_ui" data-filter="id=eq.{id}" data-empty-row='{"id":"{id}","editing":false}'>${overlay(name)
  .replace('<form ', '<form method="dialog" ').replace(' data-value="{title}"', '').replace('</form>', '<p class="store-error" hidden>Not saved</p></form>')}</div>`;
// Updates by a named id, since the slot's row is not the expense's.
const moving = saving('dialog').replaceAll('{id}', '{ui_id}').replace('<input ', '<input type="hidden" name="id" value="r1"><input ');
const nested = saving('dialog').replace(/<form.*<\/form>/, saving('popover').replace(/^<div[^>]*>|<\/div>$/g, '').replace('{editing}', '{naming}'))
  .replace('"editing":false', '"editing":false,"naming":false').replaceAll(' data-on-openchange="note"', '');
const discarding = overlay('alert-dialog').replace('data-action="update"', 'method="dialog" data-action="delete"');
const slots = {...Object.fromEntries(repeatedOverlays.map(name => [`${name} form`, saving(name)])), nested, discarding, 'sibling form': saving('dialog').replace('</form>', '</form><form data-entity="expense" data-action="update"><input name="note"></form>'), 'opened form': saving('dialog').replace('"editing":false', '"editing":true'), 'plain form': saving('dialog').replace(' method="dialog"', ''), 'moving form': moving, slot, bare: slot.replace(/data-empty-row='[^']*'/, 'data-empty=""'), moving: slot.replaceAll('{id}', '{ui_id}')};
const screenOf = name => slots[name] ? `<section class="screen" data-screen="expenses"><div data-live="expense"><template data-item><article>${slots[name]}</article></template></div></section>` : `<section class="screen" data-screen="expenses"><div data-live="expense"><template data-item><article>
  <span class="seen" data-text="{seen}"></span>${name === 'combobox' ? combobox : overlay(name)}
</article></template></div></section>`;

const overlaysOf = kind => kind === 'nested' ? ['dialog', 'popover'] : kind === 'discarding' ? ['alert-dialog'] : ['moving form', 'sibling form', 'opened form', 'plain form'].includes(kind) ? ['dialog'] : [slots[kind] ? kind.match(/(.*) form$/)?.[1] ?? 'popover' : kind];
const domOf = name => {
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
const subs = new Set(), patches = [], strays = [];
let refuse = false;
// A late refusal withdraws a write the store has already accepted.
let late = false, withdraw;
let slow = false;
// Runs as a query for current rows is about to answer.
let asked;
// A held write lands in its table, or is refused, once released.
let held, release;
// One late wake per burst, as the terminal's store sends them.
let waking;
const wake = () => { waking ??= setTimeout(() => { waking = undefined; for (const [entity, fn] of subs) fn({entity}); }, 20); };
const store = {
  async query(table, _order, opts) {
    const rows = this.answer(table, null, opts).map(row => ({...row}));
    if (opts?.current) await asked?.(table);
    return rows;
  },
  async write(table, list) {
    for (const {key, row, absent} of list) {
      const at = ui.find(row => row.id === key);
      if (at) Object.assign(at, row); else ui.push({...absent, ...row, id: key});
    }
    wake();
  },
  subscribe(table, fn) { const entry = [table, fn]; subs.add(entry); return () => subs.delete(entry); },
  answer(table, _order, {filter} = {}) { return (table === 'expense' ? rows : ui).filter(row => (table === 'expense' && !filter) || filter === 'id=eq.' + row.id); },
  async drop(entity, ids) {
    const table = entity === 'expense' ? rows : ui;
    for (const id of ids) table.splice(table.findIndex(row => row.id === id), 1);
    wake();
  },
  async patch(entity, list, onRefused) {
    if (slow && entity === 'expense_ui') await new Promise(resolve => setTimeout(resolve, 200));
    if (late && entity === 'expense') {
      const before = structuredClone(rows);
      withdraw = () => {
        for (const row of rows) Object.assign(row, before.find(({id}) => id === row.id));
        wake();
        onRefused(Object.assign(new Error('refused'), {name: 'NonRetriableError'}));
      };
    }
    const refused = refuse === true || refuse === entity;
    if (refused) await held;
    if (refused) throw Object.assign(new Error('refused'), {name: 'NonRetriableError'});
    patches.push(...list);
    for (const {key, changes} of list) {
      const at = (entity === 'expense' ? rows : ui).find(row => row.id === key);
      if (at === undefined) { strays.push(key); throw new Error('no row ' + key); }
      Object.assign(at, changes);
    }
    wake();
    await held;
  },
};
const overlays = ${JSON.stringify(overlaysOf(name).map(overlay => ({overlay, dom: domOf(overlay)})))};
const mounts = Object.fromEntries(overlays.map(({overlay}) => {
  const spec = {version: 1, name: 'editor-' + overlay, repeated: overlay};
  return ['editor-' + overlay, overlay === 'combobox'
    ? (screen, env) => terminal.mountCombobox(screen, env, {...spec, kind: 'sdk-combobox'})
    : (screen, env) => terminal.mountControl(screen, env, {...spec, kind: 'sdk-control', control: overlay, local: true, config: {}})];
}));
const handle = await terminal.interpretScreen(document.getElementById('mount'), location.origin + '/',
  {screen: 'expenses', files: {html: 'screen.html', css: 'screen.css', handlers: ['shell/handlers/note.js']}, hatches: Object.keys(mounts)},
  store, {}, {
    hostDom: Object.fromEntries(overlays.map(({overlay, dom}) => ['editor-' + overlay, {kind: 'host-dom', note: 'Row editor', src: 'shell/hatches/editor-' + overlay + '.js', ...(dom ? {dom} : {})}])),
    hostDomModules: Object.fromEntries(Object.entries(mounts).map(([name, mount]) => ['shell/hatches/' + name + '.js', {default: mount}])),
    cfg: {routes: [], schema: {expense: {fields: []}, expense_ui: {fields: []}}},
  });
window.probe = {handle, rows, ui, patches, strays, wake, set(id, changes) { Object.assign(rows.find(row => row.id === id), changes); wake(); }, refuse(value) { refuse = value; }, late(value) { late = value; }, slow(value) { slow = value; }, withdraw() { withdraw(); }, asked(fn) { asked = fn; }, hold() { held = new Promise(resolve => { release = () => { held = undefined; resolve(); }; }); }, release() { release(); }};
</script></body></html>`;

const ses = await readFile(new URL('../../../interpreter/vendor/ses.umd.min.js', import.meta.url), 'utf8');
const note = `({context, event}) => ({updates: [{op: 'patch', id: event.id ?? context.items[0].id, row: {seen: String(event.detail.value)}}]})`;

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

const saveIn = async (article, title) => {
  await article.locator('input[name="title"]').fill(title);
  await article.locator('button[type="submit"]').click();
};
const holding = (page, field = 'editing') => page.evaluate(field => probe.ui[0][field], field);
// Long enough for a close that should not happen to show.
const settled = page => page.waitForTimeout(150);

for (const name of repeatedOverlays) {
  const screen = `${name} form`;

  test(`${name}: a method="dialog" form closes it once saved, as the reader would`, () => onScreen(screen, [row('r1'), row('r2')], async (page, at) => {
    const panel = panelOf(at('r1'), name);
    await page.evaluate(() => probe.hold());
    await at('r1').locator('.trigger').click();
    await saveIn(at('r1'), 'Taxi');
    await expect.poll(() => page.evaluate(() => probe.rows[0].title)).toBe('Taxi');
    await settled(page);
    await expect(panel).toBeVisible();
    await page.evaluate(() => probe.release());
    await expect(panel).toBeHidden();
    await expect(at('r1').locator('.trigger')).toBeFocused();
    // The close is the row's, and data-on-openchange hears it.
    await expect.poll(() => page.evaluate(() => probe.ui)).toEqual([{id: 'r1', editing: false, seen: 'false'}]);
    const writes = await page.evaluate(() => probe.patches.length);
    for (const editing of [true, false]) {
      await page.evaluate(editing => { probe.ui[0].editing = editing; probe.wake(); }, editing);
      await expect(panel).toBeVisible({visible: editing});
    }
    assert.equal(await page.evaluate(() => probe.patches.length), writes);
  }));

  test(`${name}: a refused method="dialog" save leaves it open with the error`, () => onScreen(screen, [row('r1')], async (page, at) => {
    await page.evaluate(() => probe.refuse('expense'));
    await at('r1').locator('.trigger').click();
    await saveIn(at('r1'), 'Taxi');
    await expect(at('r1').locator('.store-error')).toBeVisible();
    await settled(page);
    await expect(panelOf(at('r1'), name)).toBeVisible();
    await expect(at('r1').locator('input[name="title"]')).toHaveValue('Taxi');
    assert.equal(await holding(page), true);
  }));

  test(`${name}: a save refused after it closed opens it again with the error`, () => onScreen(screen, [row('r1')], async (page, at) => {
    await page.evaluate(() => probe.late(true));
    await at('r1').locator('.trigger').click();
    await saveIn(at('r1'), 'Taxi');
    await expect(panelOf(at('r1'), name)).toBeHidden();
    await page.evaluate(() => probe.withdraw());
    await expect(at('r1').locator('.store-error')).toBeVisible();
    assert.equal(await holding(page), true);
  }));
}

test('text typed while a method="dialog" save is in flight keeps the overlay open until it is saved too', () => onScreen('dialog form', [row('r1')], async (page, at) => {
  const panel = panelOf(at('r1'), 'dialog');
  await at('r1').locator('.trigger').click();
  await page.evaluate(() => probe.hold());
  await saveIn(at('r1'), 'Taxi');
  await expect.poll(() => page.evaluate(() => probe.rows[0].title)).toBe('Taxi');
  await at('r1').locator('input[name="title"]').fill('Taxi home');
  await page.evaluate(() => probe.release());
  await settled(page);
  await expect(panel).toBeVisible();
  await expect(at('r1').locator('input[name="title"]')).toHaveValue('Taxi home');
  await at('r1').locator('button[type="submit"]').click();
  await expect(panel).toBeHidden();
  assert.equal(await page.evaluate(() => probe.rows[0].title), 'Taxi home');
}));

test('text typed in another form of the overlay during the save keeps it open', () => onScreen('sibling form', [row('r1')], async (page, at) => {
  await at('r1').locator('.trigger').click();
  await page.evaluate(() => probe.hold());
  await saveIn(at('r1'), 'Taxi');
  await at('r1').locator('input[name="note"]').fill('Ask for a receipt');
  await page.evaluate(() => probe.release());
  await settled(page);
  await expect(at('r1').locator('input[name="note"]')).toBeVisible();
}));

test('a reader who leaves and returns during the save finds the overlay closed by it', () => onScreen('dialog form', [row('r1')], async (page, at) => {
  const panel = panelOf(at('r1'), 'dialog');
  await at('r1').locator('.trigger').click();
  await page.evaluate(() => probe.hold());
  await saveIn(at('r1'), 'Taxi');
  await page.evaluate(() => probe.handle.pause());
  await expect(panel).toBeHidden();
  await page.evaluate(() => probe.handle.resume());
  await expect(panel).toBeVisible();
  await page.evaluate(() => probe.release());
  await expect(panel).toBeHidden();
}));

// Its row outlives the screen, and would show the saved form again on the next visit.
test('a save that lands after the reader left the screen still closes the overlay in its row', () => onScreen('dialog form', [row('r1')], async (page, at) => {
  await at('r1').locator('.trigger').click();
  await page.evaluate(() => { probe.late(true); probe.hold(); });
  await saveIn(at('r1'), 'Taxi');
  await expect.poll(() => page.evaluate(() => probe.rows[0].title)).toBe('Taxi');
  await page.evaluate(() => { probe.handle.stop(); document.getElementById('mount').replaceChildren(); probe.release(); });
  await expect.poll(() => holding(page)).toBe(false);
  // The error went with the screen, so there is nothing to open it for.
  await page.evaluate(() => probe.withdraw());
  await settled(page);
  assert.equal(await holding(page), false);
}));

test('a save does not write back an overlay row deleted before it landed', () => onScreen('dialog form', [row('r1')], async (page, at) => {
  await at('r1').locator('.trigger').click();
  await settled(page);
  await page.evaluate(() => probe.hold());
  await saveIn(at('r1'), 'Taxi');
  await page.evaluate(() => { probe.ui.splice(0); probe.wake(); });
  await expect(panelOf(at('r1'), 'dialog')).toBeHidden();
  await page.evaluate(() => probe.release());
  await settled(page);
  assert.deepEqual(await page.evaluate(() => probe.ui), []);
}));

test('a save closes an overlay that data-empty-row opened', () => onScreen('opened form', [row('r1')], async (page, at) => {
  await expect(panelOf(at('r1'), 'dialog')).toBeVisible();
  await saveIn(at('r1'), 'Taxi');
  await expect(panelOf(at('r1'), 'dialog')).toBeHidden();
  assert.equal(await holding(page), false);
}));

// Neither has an open the reader made, so there is no close to compare a refusal with.
for (const [name, screen, open] of [
  ['a form without method="dialog"', 'plain form', at => at('r1').locator('.trigger').click()],
  ['an overlay its row opened', 'dialog form', (_, page) => page.evaluate(() => { probe.ui.push({id: 'r1', editing: true}); probe.wake(); })],
]) test(`${name} shows a refusal and stays open`, () => onScreen(screen, [row('r1')], async (page, at) => {
  await page.evaluate(() => probe.refuse('expense'));
  await open(at, page);
  await saveIn(at('r1'), 'Taxi');
  await expect(at('r1').locator('.store-error')).toBeVisible();
  await expect(page.locator('.screen')).toHaveAttribute('data-state', 'validation-error');
  assert.equal(await holding(page), true);
}));

test('a form without method="dialog" leaves its overlay open once saved', () => onScreen('plain form', [row('r1')], async (page, at) => {
  await at('r1').locator('.trigger').click();
  await saveIn(at('r1'), 'Taxi');
  await expect.poll(() => page.evaluate(() => probe.rows[0].title)).toBe('Taxi');
  await settled(page);
  await expect(panelOf(at('r1'), 'dialog')).toBeVisible();
}));

test('an overlay its row opened closes once saved', () => onScreen('dialog form', [row('r1')], async (page, at) => {
  await page.evaluate(() => { probe.ui.push({id: 'r1', editing: true}); probe.wake(); });
  await saveIn(at('r1'), 'Taxi');
  await expect(panelOf(at('r1'), 'dialog')).toBeHidden();
  assert.equal(await holding(page), false);
}));

// The slot then shows its data-empty-row under the same id, which a write would bring back as a row.
test('a late refusal does not write back a row deleted since', () => onScreen('dialog form', [row('r1')], async (page, at) => {
  await page.evaluate(() => probe.late(true));
  await at('r1').locator('.trigger').click();
  await saveIn(at('r1'), 'Taxi');
  await expect(panelOf(at('r1'), 'dialog')).toBeHidden();
  await page.evaluate(() => { probe.ui.splice(0); probe.wake(); });
  await settled(page);
  await page.evaluate(() => probe.withdraw());
  await settled(page);
  assert.deepEqual(await page.evaluate(() => probe.ui), []);
}));

test('a refusal that lands while the close is being written still ends open', () => onScreen('dialog form', [row('r1')], async (page, at) => {
  await page.evaluate(() => probe.late(true));
  await at('r1').locator('.trigger').click();
  await settled(page);
  await page.evaluate(() => probe.slow(true));
  await saveIn(at('r1'), 'Taxi');
  await expect(page.locator('.screen')).toHaveAttribute('data-state', 'success');
  await page.evaluate(() => probe.withdraw());
  await page.waitForTimeout(600);
  await expect(at('r1').locator('.store-error')).toBeVisible();
  assert.equal(await holding(page), true);
}));

test('a late refusal opens the overlay again though another was opened since', () => onScreen('popover form', [row('r1'), row('r2')], async (page, at) => {
  await page.evaluate(() => probe.late(true));
  await at('r1').locator('.trigger').click();
  await saveIn(at('r1'), 'Taxi');
  await expect(panelOf(at('r1'), 'popover')).toBeHidden();
  await at('r2').locator('.trigger').click();
  await expect(panelOf(at('r2'), 'popover')).toBeVisible();
  await page.evaluate(() => probe.withdraw());
  await expect(at('r1').locator('.store-error')).toBeVisible();
}));

test('a late refusal opens nothing in a slot that shows another row', () => onScreen('moving form', [{...row('r1'), ui_id: 'a'}], async (page, at) => {
  await page.evaluate(() => { probe.ui.push({id: 'b', editing: false}); probe.late(true); });
  await at('r1').locator('.trigger').click();
  await saveIn(at('r1'), 'Taxi');
  await expect(panelOf(at('r1'), 'dialog')).toBeHidden();
  await page.evaluate(() => probe.set('r1', {ui_id: 'b'}));
  await settled(page);
  await page.evaluate(() => probe.withdraw());
  await settled(page);
  assert.deepEqual(await page.evaluate(() => probe.ui.map(({editing}) => editing)), [false, false]);
}));

test('a late refusal opens nothing once the row is gone', () => onScreen('dialog form', [row('r1')], async (page, at) => {
  await page.evaluate(() => probe.late(true));
  await at('r1').locator('.trigger').click();
  await saveIn(at('r1'), 'Taxi');
  await expect(panelOf(at('r1'), 'dialog')).toBeHidden();
  await page.evaluate(() => { probe.rows.splice(0); probe.wake(); });
  await expect(at('r1')).toHaveCount(0);
  await page.evaluate(() => probe.withdraw());
  await settled(page);
  assert.equal(await holding(page), false);
}));

test('a save that lands while the screen is paused is closed on return, and one refused then is open', () => onScreen('dialog form', [row('r1')], async (page, at) => {
  const panel = panelOf(at('r1'), 'dialog');
  await at('r1').locator('.trigger').click();
  await page.evaluate(() => { probe.late(true); probe.hold(); });
  await saveIn(at('r1'), 'Taxi');
  await expect.poll(() => page.evaluate(() => probe.rows[0].title)).toBe('Taxi');
  await page.evaluate(() => { probe.handle.pause(); probe.release(); });
  await expect.poll(() => holding(page)).toBe(false);
  await page.evaluate(() => probe.handle.resume());
  await settled(page);
  await expect(panel).toBeHidden();
  await page.evaluate(() => { probe.handle.pause(); probe.withdraw(); });
  await expect.poll(() => holding(page)).toBe(true);
  await page.evaluate(() => probe.handle.resume());
  await expect(at('r1').locator('.store-error')).toBeVisible();
}));

test('a method="dialog" form closes only the nearest overlay', () => onScreen('nested', [row('r1')], async (page, at) => {
  const dialog = panelOf(at('r1'), 'dialog'), popover = panelOf(at('r1'), 'popover');
  await page.evaluate(() => probe.late(true));
  await at('r1').locator('.trigger').first().click();
  await dialog.locator('.trigger').click();
  await saveIn(at('r1'), 'Taxi');
  await expect(popover).toBeHidden();
  await expect(dialog).toBeVisible();
  assert.equal(await holding(page), true);
  assert.equal(await holding(page, 'naming'), false);
  await page.evaluate(() => probe.withdraw());
  await expect(at('r1').locator('.store-error')).toBeVisible();
}));

// The store is asked for the row before the close, and the slot can move on meanwhile.
test('a save closes nothing in a slot that moved to another row as it landed', () => onScreen('moving form', [{...row('r1'), ui_id: 'a'}], async (page, at) => {
  await page.evaluate(() => probe.ui.push({id: 'b', editing: true}));
  await at('r1').locator('.trigger').click();
  await page.evaluate(() => {
    probe.asked(async table => {
      if (table !== 'expense_ui') return;
      probe.asked(undefined);
      probe.set('r1', {ui_id: 'b'});
      await new Promise(resolve => setTimeout(resolve, 200));
    });
  });
  await saveIn(at('r1'), 'Taxi');
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => probe.ui.find(({id}) => id === 'b').editing), true);
  await expect(panelOf(at('r1'), 'dialog')).toBeVisible();
}));

// The overlay's row goes with the delete, and a store throws at a patch of a row it does not hold.
test('a method="dialog" form can delete the row that holds its overlay', () => onScreen('discarding', [row('r1'), row('r2')], async (page, at) => {
  await at('r1').locator('.trigger').click();
  await at('r1').locator('button[type="submit"]').click();
  await expect(at('r1')).toHaveCount(0);
  await settled(page);
  assert.deepEqual(await page.evaluate(() => probe.strays), []);
  await expect(at('r2')).toHaveCount(1);
}));

function panelOf(article, name) {
  return article.locator(`ui-${name}-content`);
}
