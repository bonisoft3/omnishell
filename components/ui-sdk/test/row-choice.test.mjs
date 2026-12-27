import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {chromium, expect} from '@playwright/test';
import {controlProfiles} from '../src/control-profiles.js';

const bundle = await build({
  stdin: {
    contents: `
      import '@ui-sdk/web/radio';
      import '@ui-sdk/web/checkbox';
      import '@ui-sdk/web/switch';
      import '@ui-sdk/web/tabs';
      import {mountPackage} from './src/control-package.js';
      import {interpretScreen} from '../../interpreter/screen.js';
      window.terminal = {mountPackage, interpretScreen};
    `,
    resolveDir: new URL('..', import.meta.url).pathname,
  },
  bundle: true, format: 'esm', platform: 'browser', target: 'es2022', write: false, minify: true,
});

const families = ['radio-group', 'checkbox', 'switch', 'tabs'];
const repeated = family => ({
  profile: `ui-sdk/control-${family}-v1`,
  opaque: [],
  effects: Object.fromEntries(['presentation', 'focus', 'selection', 'scroll', 'output', 'document'].map(kind =>
    [kind, kind === 'document' ? controlProfiles[family].dom.document : (controlProfiles[family].dom[kind] ?? []).map(target => ({repeated: family, ...target}))])),
});
const hostDom = Object.fromEntries(families.map(family => [family, {kind: 'host-dom', note: family, src: `shell/hatches/${family}.js`, dom: repeated(family)}]));

const html = (tables, used, names) => `<!doctype html><html><body><div id="mount"></div><script type="module">
import '/app.js';
const tables = ${JSON.stringify(tables)};
const subs = new Set();
const patches = [];
const wake = entity => { for (const [table, fn] of subs) if (table === entity) fn({entity}); };
const store = {
  async query(table, _order, {filter = ''} = {}) {
    const terms = filter.split('&').filter(Boolean).map(term => term.split('=eq.'));
    return tables[table].filter(row => terms.every(([name, value]) => String(row[name]) === value)).map(row => ({...row}));
  },
  subscribe(table, fn) { const entry = [table, fn]; subs.add(entry); return () => subs.delete(entry); },
  async patch(entity, list) {
    patches.push(...list);
    for (const {key, changes} of list) Object.assign(tables[entity].find(row => row.id === key), changes);
    wake(entity);
  },
};
const handle = await terminal.interpretScreen(document.getElementById('mount'), location.origin + '/',
  {screen: 'expenses', files: {html: 'screen.html', css: 'screen.css', handlers: ['pay', 'mark'].map(name => 'shell/handlers/' + name + '.js')}, hatches: ${JSON.stringify(used)}},
  store, {}, {
    hostDom: ${JSON.stringify(Object.fromEntries(used.map(family => [family, hostDom[family]])))},
    hostDomModules: Object.fromEntries(${JSON.stringify(used)}.map(family => ['shell/hatches/' + family + '.js', {default: (screen, env) =>
      terminal.mountPackage(screen, env, {version: 1, kind: 'sdk-control', name: family, repeated: family, control: family, local: true, config: ${JSON.stringify(names)}[family] ?? {}})}])),
    cfg: {routes: [], schema: Object.fromEntries(Object.keys(tables).map(name => [name, {fields: []}]))},
  });
window.probe = {handle, tables, patches, wake};
</script></body></html>`;

const files = {
  '/app.js': ['text/javascript', bundle.outputFiles[0].text],
  '/vendor/ses.umd.min.js': ['text/javascript', await readFile(new URL('../../../interpreter/vendor/ses.umd.min.js', import.meta.url), 'utf8')],
  '/screen.css': ['text/css', 'ui-checkbox,ui-switch{display:inline-block;width:20px;height:20px}'],
  '/shell/handlers/pay.js': ['text/javascript', `({context, event}) => ({updates: [{op: 'patch', id: event.id, row: {own: event.detail.value === 'true'}}]})`],
  '/shell/handlers/mark.js': ['text/javascript', `({context, event}) => ({updates: [{op: 'patch', id: event.id, row: {on: event.detail.value}}]})`],
};

async function onScreen(body, tables, check, names = {}) {
  const screen = `<section class="screen" data-screen="expenses"><div data-live="expense"><template data-item><article>${body}</article></template></div></section>`;
  const server = createServer((request, response) => {
    const [type, content] = request.url === '/screen.html' ? ['text/html', screen] : files[request.url] ?? ['text/html', html(tables, families.filter(family => body.includes(`data-sdk-repeated="${family}"`)), names)];
    response.writeHead(200, {'content-type': type});
    response.end(content);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(() => window.probe).catch(error => { throw new Error(errors.join('\n'), {cause: error}); });
    await check(page, id => page.locator(`article[data-id="${id}"]`), () => page.evaluate(() => probe.patches));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

const move = (page, id, changes) => page.evaluate(([key, next]) => {
  Object.assign(probe.tables.expense.find(row => row.id === key), next);
  probe.wake('expense');
}, [id, changes]);

test('a radio group with no form reports to its handler and always shows its row', () => onScreen(
  `<ui-radio-group data-sdk-repeated="radio-group" data-value="{own}" data-on-valuechange="pay" aria-label="Paid with">
    <ui-radio class="card" value="true"><strong data-text="{mine}"></strong> <small>Paid back to you</small></ui-radio>
    <ui-radio class="card" value="false"><strong>Company</strong></ui-radio>
  </ui-radio-group>`,
  {expense: [{id: 'r1', own: true, mine: 'My money'}, {id: 'r2', own: false, mine: 'My money'}]},
  async (page, row, patches) => {
    const radio = (id, name) => row(id).getByRole('radio', {name});
    await expect(radio('r1', 'My money')).toBeChecked();
    await expect(radio('r2', 'Company')).toBeChecked();
    // Showing a row is not choosing.
    assert.deepEqual(await patches(), []);

    await radio('r1', 'Company').click();
    await expect.poll(patches).toEqual([{key: 'r1', changes: {own: false}}]);
    await page.keyboard.press('ArrowUp');
    await expect.poll(patches).toEqual([{key: 'r1', changes: {own: false}}, {key: 'r1', changes: {own: true}}]);

    // With no form there is no unsent edit: another writer moves a focused, picked group.
    await move(page, 'r1', {own: false});
    await expect(radio('r1', 'Company')).toBeChecked();
    await expect(radio('r1', 'My money')).not.toBeChecked();
    assert.equal((await patches()).length, 2);
  }));

test('a radio group in a row form holds the pick until its submit', () => onScreen(
  `<form data-action="update" data-entity="expense"><ui-radio-group data-sdk-repeated="radio-group" name="kind" data-value="{kind}" aria-label="Kind">
    <ui-radio value="yes">Yes</ui-radio><ui-radio value="no">No</ui-radio>
  </ui-radio-group><button type="submit">Save</button></form>`,
  {expense: [{id: 'r1', kind: '', note: ''}, {id: 'r2', kind: 'no', note: ''}]},
  async (page, row, patches) => {
    for (const name of ['Yes', 'No']) await expect(row('r1').getByRole('radio', {name})).not.toBeChecked();
    await expect(row('r2').getByRole('radio', {name: 'No'})).toBeChecked();
    await row('r1').getByRole('radio', {name: 'Yes'}).click();
    await move(page, 'r1', {note: 'elsewhere'});
    await page.waitForTimeout(100);
    await expect(row('r1').getByRole('radio', {name: 'Yes'})).toBeChecked();
    assert.deepEqual(await patches(), []);
    await row('r1').getByRole('button').click();
    await expect.poll(patches).toEqual([{key: 'r1', changes: {kind: 'yes'}}]);
  }, {'radio-group': {name: 'kind'}}));

test('a row form with no submit button saves each pick, and a nested list can state the options', () => onScreen(
  `<form data-action="update" data-entity="expense"><ui-radio-group data-sdk-repeated="radio-group" name="pick" data-value="{pick}" aria-label="Report">
    <ui-radio value="new">New</ui-radio>
    <div data-live="report"><template data-item><ui-radio value="{id}"><span data-text="{label}"></span></ui-radio></template></div>
  </ui-radio-group><ui-checkbox data-sdk-repeated="checkbox" name="on" data-value="{on}" aria-label="On"></ui-checkbox></form>`,
  {expense: [{id: 'r1', pick: 'b', on: false}], report: [{id: 'a', label: 'April'}, {id: 'b', label: 'May'}]},
  async (page, row, patches) => {
    await expect(row('r1').getByRole('radio', {name: 'May'})).toBeChecked();
    await row('r1').getByRole('radio', {name: 'April'}).click();
    await expect.poll(patches).toEqual([{key: 'r1', changes: {pick: 'a', on: false}}]);
    await row('r1').getByRole('checkbox').click();
    await expect.poll(async () => (await patches()).at(-1)).toEqual({key: 'r1', changes: {pick: 'a', on: true}});
    // The pick was the write, so the row still moves the control.
    await move(page, 'r1', {pick: 'new', on: false});
    await expect(row('r1').getByRole('radio', {name: 'New'})).toBeChecked();
    await expect(row('r1').getByRole('checkbox')).not.toBeChecked();
  }, {'radio-group': {name: 'pick'}, checkbox: {name: 'on'}}));

test('saving a row form leaves an untouched mixed checkbox mixed', () => onScreen(
  `<form data-action="update" data-entity="expense"><ui-checkbox data-sdk-repeated="checkbox" name="on" data-value="{on}" aria-label="On"></ui-checkbox><button type="submit">Save</button></form>`,
  {expense: [{id: 'r1', on: 'mixed'}]},
  async (page, row, patches) => {
    await expect(row('r1').getByRole('checkbox')).toHaveAttribute('aria-checked', 'mixed');
    await row('r1').getByRole('button').click();
    await expect.poll(patches).toEqual([{key: 'r1', changes: {on: 'mixed'}}]);
  }, {checkbox: {name: 'on'}}));

for (const [family, role] of [['checkbox', 'checkbox'], ['switch', 'switch']]) {
  test(`a ${family} with no form reports a boolean and follows its row`, () => onScreen(
    `<ui-${family} data-sdk-repeated="${family}" data-value="{on}" data-on-checkedchange="mark" aria-label="Pick"></ui-${family}>`,
    // A text column's "false" is not checked.
    {expense: [{id: 'r1', on: false}, {id: 'r2', on: true}, {id: 'r3', on: 'false'}, {id: 'r4', on: 'true'}]},
    async (page, row, patches) => {
      const box = id => row(id).getByRole(role);
      for (const [id, checked] of [['r1', false], ['r2', true], ['r3', false], ['r4', true]]) await expect(box(id)).toBeChecked({checked});
      assert.deepEqual(await patches(), []);
      await box('r1').click();
      await expect.poll(patches).toEqual([{key: 'r1', changes: {on: true}}]);
      await move(page, 'r1', {on: false});
      await expect(box('r1')).not.toBeChecked();
      await move(page, 'r1', {on: 'mixed'});
      if (family === 'switch') {
        await page.waitForTimeout(100);
        await expect(box('r1')).not.toBeChecked();
      } else {
        await expect(box('r1')).toHaveAttribute('aria-checked', 'mixed');
        await box('r1').click();
        await expect(box('r1')).toBeChecked();
      }
    }));
}

test('tabs show the panel their row names, with lists inside the panels', () => onScreen(
  `<ui-tabs data-sdk-repeated="tabs" data-value="{on}" data-on-valuechange="mark">
    <ui-tabs-list aria-label="Summary"><ui-tabs-tab value="payment"><button type="button">Payment</button></ui-tabs-tab><ui-tabs-tab value="tag"><button type="button">Tag</button></ui-tabs-tab></ui-tabs-list>
    <ui-tabs-panel value="payment"><ul data-live="share" data-filter="kind=eq.payment"><template data-item><li data-text="{label}"></li></template></ul></ui-tabs-panel>
    <ui-tabs-panel value="tag"><ul data-live="share" data-filter="kind=eq.tag"><template data-item><li data-text="{label}"></li></template></ul></ui-tabs-panel>
  </ui-tabs>`,
  {expense: [{id: 'r1', on: 'tag'}, {id: 'r2', on: 'payment'}], share: [{id: 's1', kind: 'payment', label: 'Card'}, {id: 's2', kind: 'tag', label: 'Trip'}]},
  async (page, row, patches) => {
    await expect(row('r1').getByRole('tabpanel')).toHaveText('Trip');
    await expect(row('r2').getByRole('tabpanel')).toHaveText('Card');
    assert.deepEqual(await patches(), []);
    await row('r1').getByRole('tab', {name: 'Payment'}).click();
    await expect.poll(patches).toEqual([{key: 'r1', changes: {on: 'payment'}}]);
    await expect(row('r1').getByRole('tabpanel')).toHaveText('Card');
    await move(page, 'r1', {on: 'tag'});
    await expect(row('r1').getByRole('tabpanel')).toHaveText('Trip');
    assert.equal((await patches()).length, 1);
  }));
