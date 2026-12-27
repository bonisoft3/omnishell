import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {chromium, expect} from '@playwright/test';

const bundle = await build({
  stdin: {
    contents: `
      import {mountPackage} from './src/runtime.js';
      import {interpretScreen} from '../../interpreter/screen.js';
      window.terminal = {mountPackage, interpretScreen};
    `,
    resolveDir: new URL('..', import.meta.url).pathname,
  },
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  write: false,
  minify: true,
});

const option = ['data-slot', 'id', 'role', 'hidden', 'tabindex', 'aria-selected', 'data-highlighted', 'data-selected'];
const dom = {
  profile: 'ui-sdk/combobox-v1',
  opaque: [],
  effects: {
    presentation: [
      {repeated: 'category', attributes: ['data-slot', 'data-open', 'data-closed', 'data-focused', 'multiple']},
      {repeated: 'category', part: 'ui-combobox-input input', attributes: ['data-slot', 'role', 'id', 'aria-expanded', 'aria-controls', 'aria-activedescendant', 'aria-labelledby', 'data-open', 'data-closed']},
      {repeated: 'category', part: 'ui-combobox-content', attributes: ['data-slot', 'id', 'hidden', 'style', 'data-open', 'data-closed']},
      {repeated: 'category', part: 'ui-combobox-list', attributes: option},
      {repeated: 'category', part: 'ui-combobox-item', attributes: option},
    ],
    focus: [{repeated: 'category'}],
    selection: [{repeated: 'category', part: 'ui-combobox-input input'}],
    output: [],
    document: [],
  },
};

const categoryField = `<ui-combobox data-sdk-repeated="category" name="category_id" filter="contains" data-value="{category_id}" data-on-valuechange="pick" data-on-openchange="popup">
  <ui-combobox-label>Category</ui-combobox-label>
  <ui-combobox-input><input></ui-combobox-input>
  <ui-combobox-clear><button type="button" data-host-dom="category">Clear</button></ui-combobox-clear>
  <ui-combobox-content hidden><ui-combobox-empty>No match</ui-combobox-empty>
    <ui-combobox-list data-live="category"><template data-item><ui-combobox-item value="{id}" label="{label}"><span data-text="{label}"></span></ui-combobox-item></template></ui-combobox-list>
  </ui-combobox-content>
</ui-combobox>`;
const drawer = (mode, field) => `<template data-item data-when="mode=eq.${mode}"><article class="${mode}">
  <form data-action="update" data-entity="expense">${field}<button type="submit">Save</button></form>
  <output class="kind" data-text="{kind}"></output><output class="popup" data-text="{popup}"></output>
</article></template>`;
const categoryScreen = `<section class="screen" data-screen="expenses"><div data-live="expense">${drawer('create', categoryField)}${drawer('edit', categoryField)}</div></section>`;
const categoryTables = {
  expense: [
    {id: 'r1', mode: 'edit', category_id: 'fuel', kind: '', popup: ''},
    {id: 'r2', mode: 'edit', category_id: '', kind: '', popup: ''},
  ],
  category: [{id: 'fuel', label: 'Fuel'}, {id: 'food', label: 'Food'}],
};

const html = tables => `<!doctype html><html><body><div id="mount"></div><script type="module">
import '/app.js';
const tables = ${JSON.stringify(tables)};
const subs = new Set();
const patches = [];
const reads = [];
const wake = entity => { for (const [table, fn] of subs) if (table === entity) fn({entity}); };
const store = {
  // A capped read is the server's: it answers late, and never from memory.
  async query(table, _order, {filter = ''} = {}) {
    const terms = Object.fromEntries(filter.split('&').map(term => term.split('=')));
    if (terms.limit === undefined) return tables[table].map(row => ({...row}));
    reads.push(filter);
    await new Promise(resolve => setTimeout(resolve, 50));
    const query = decodeURIComponent(terms.label.slice(7, -1)).toLowerCase();
    return tables[table].filter(row => row.label.toLowerCase().includes(query)).slice(0, Number(terms.limit)).map(row => ({...row}));
  },
  subscribe(table, fn) { const entry = [table, fn]; subs.add(entry); return () => subs.delete(entry); },
  answer(table, _order, {filter = ''} = {}) { return filter.includes('limit=') ? undefined : tables[table]; },
  async patch(entity, list) {
    patches.push(...list);
    for (const {key, changes} of list) Object.assign(tables[entity].find(row => row.id === key), changes);
    wake(entity);
  },
};
const handle = await terminal.interpretScreen(document.getElementById('mount'), location.origin + '/',
  {screen: 'expenses', files: {html: 'screen.html', css: 'screen.css', handlers: ['pick', 'popup', 'search', 'more'].map(name => 'shell/handlers/' + name + '.js')}, hatches: ['category']},
  store, {}, {
    hostDom: {category: {kind: 'host-dom', note: 'Category picker', src: 'shell/hatches/category.js', dom: ${JSON.stringify(dom)}}},
    hostDomModules: {'shell/hatches/category.js': {default: (screen, env) => terminal.mountPackage(screen, env, {version: 1, kind: 'sdk-combobox', name: 'category', repeated: 'category'})}},
    cfg: {routes: [], schema: {expense: {fields: []}, category: {fields: []}}},
  });
window.probe = {handle, tables, patches, reads, wake};
</script></body></html>`;

const files = {
  '/app.js': ['text/javascript', bundle.outputFiles[0].text],
  '/vendor/ses.umd.min.js': ['text/javascript', await readFile(new URL('../../../interpreter/vendor/ses.umd.min.js', import.meta.url), 'utf8')],
  '/screen.css': ['text/css', ''],
  '/shell/handlers/search.js': ['text/javascript', `({context, event}) => ({updates: [{op: 'patch', id: event.id, row: {q: event.detail.reason === 'input-change' ? event.detail.value : '', page: 20}}]})`],
  '/shell/handlers/more.js': ['text/javascript', `({context, event}) => ({updates: event.atEnd ? [{op: 'patch', id: event.id, row: {page: 40}}] : []})`],
  '/shell/handlers/pick.js': ['text/javascript', `({context, event}) => ({updates: [{op: 'patch', id: event.id, row: {kind: 'picked:' + event.detail.value}}]})`],
  '/shell/handlers/popup.js': ['text/javascript', `({context, event}) => ({updates: [{op: 'patch', id: event.id, row: {popup: event.detail.value ? 'open' : 'closed'}}]})`],
};

async function onScreen(screen, tables, check) {
  const server = createServer((request, response) => {
    const [type, body] = request.url === '/screen.html' ? ['text/html', screen] : files[request.url] ?? ['text/html', html(tables)];
    response.writeHead(200, {'content-type': type});
    response.end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage();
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

test('a repeated combobox loads, reports and submits through its own row, including drawers stamped after mount', () => onScreen(categoryScreen, categoryTables, async (page, row) => {
  const value = id => row(id).locator('ui-combobox').evaluate(element => element.value);

  await expect(row('r1').locator('input')).toHaveValue('Fuel');
  assert.equal(await value('r2'), null);
  // Admitting a stored value is not a selection.
  assert.deepEqual(await page.evaluate(() => probe.patches), []);

  // A handler that mirrors the popup into its row must not close it by re-rendering the row.
  await row('r2').locator('input').click();
  await row('r2').locator('input').pressSequentially('fo');
  await expect(row('r2').locator('.popup')).toHaveText('open');
  await expect(row('r2').locator('ui-combobox-item[value="food"]')).toBeVisible();
  await expect(row('r2').locator('ui-combobox-item[value="fuel"]')).toBeHidden();
  assert.equal(await row('r1').locator('ui-combobox').evaluate(element => element.open), false);
  await row('r2').locator('ui-combobox-item[value="food"]').click();
  await expect(row('r2').locator('.kind')).toHaveText('picked:food');
  await expect(row('r2').locator('.popup')).toHaveText('closed');
  await expect(row('r1').locator('.kind')).toHaveText('');

  // The unsent pick outlives a refresh, and only submit writes the column.
  await page.evaluate(() => { probe.tables.expense[0].kind = 'other'; probe.wake('expense'); });
  await expect(row('r1').locator('.kind')).toHaveText('other');
  assert.equal(await value('r2'), 'food');
  assert.equal(await page.evaluate(() => probe.tables.expense[1].category_id), '');
  await row('r2').locator('button[type="submit"]').click();
  await expect.poll(() => page.evaluate(() => probe.tables.expense[1].category_id)).toBe('food');

  await row('r1').locator('ui-combobox-clear button').click();
  await row('r1').locator('button[type="submit"]').click();
  await expect.poll(() => page.evaluate(() => probe.tables.expense[0].category_id)).toBe(null);

  await page.evaluate(() => {
    probe.tables.expense.push({id: 'r3', mode: 'create', category_id: 'fuel', kind: '', popup: ''});
    probe.wake('expense');
  });
  await expect(page.locator('article.create input')).toHaveValue('Fuel');
  await row('r3').locator('input').click();
  await expect.poll(() => row('r3').locator('ui-combobox').evaluate(element => element.open)).toBe(true);
  await page.evaluate(() => probe.handle.pause());
  await expect.poll(() => row('r3').locator('ui-combobox').evaluate(element => element.open)).toBe(false);
}));

const centres = Array.from({length: 1869}, (_, index) => ({id: `c${index}`, label: `Centre ${String(index).padStart(4, '0')}`}));
const searchField = attributes => categoryField
  .replace('filter="contains"', `filter="false" data-on-querychange="search" ${attributes}`)
  .replace('<ui-combobox-content hidden>', '<ui-combobox-content hidden data-on-scrollend="more" style="max-height: 120px; overflow-y: auto">')
  .replace('data-live="category"', 'data-live="category" data-filter="label=ilike.*{q}*&limit={page}"');
const searchScreen = attributes => `<section class="screen" data-screen="expenses"><div data-live="expense">${drawer('edit', searchField(attributes))}</div></section>`;
const searching = {mode: 'edit', kind: '', popup: '', q: '', page: 20};

test('a row searches and pages a server catalog without losing the reader\'s place', () => onScreen(searchScreen('data-value-label="{category_name}"'), {
  expense: [
    {id: 'r1', category_id: 'c1500', category_name: 'Centre 1500', ...searching},
    {id: 'r2', category_id: '', category_name: null, ...searching},
  ],
  category: centres,
}, async (page, row) => {
  // The selection is far outside the first page, so only the row can name it.
  await expect(row('r1').locator('input')).toHaveValue('Centre 1500');
  const items = row('r2').locator('ui-combobox-item');
  const input = row('r2').locator('input');
  const content = row('r2').locator('ui-combobox-content');
  await expect(items).toHaveCount(20);

  await input.click();
  await input.pressSequentially('18');
  await expect(items.first()).toHaveText('Centre 0018');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('18');

  await content.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect(items).toHaveCount(40);
  assert((await content.evaluate(element => element.scrollTop)) > 0);
  await expect(input).toBeFocused();
  assert((await page.evaluate(() => probe.reads)).includes('label=ilike.*18*&limit=40'));

  await row('r2').locator('ui-combobox-item[value="c1180"], ui-combobox-item[value="c518"]').first().click();
  // Choosing ends the search: the list returns to its first page, without the choice.
  await expect(items.first()).toHaveText('Centre 0000');
  await expect(input).toHaveValue('Centre 0518');
  await row('r2').locator('button[type="submit"]').click();
  await expect.poll(() => page.evaluate(() => probe.tables.expense[1].category_id)).toBe('c518');
  await expect(input).toHaveValue('Centre 0518');
}));

test('a multiple row combobox keeps each name with its selection when one replaces another', () => onScreen(
  searchScreen('multiple data-value-label="{category_names}"').replace('<ui-combobox-input>', '<ui-combobox-chips></ui-combobox-chips><ui-combobox-input>'), {
    expense: [{id: 'r1', category_id: ['c1400', 'c1500'], category_names: ['Centre 1400', 'Centre 1500'], ...searching}],
    category: centres,
  }, async (page, row) => {
    const chips = row('r1').locator('ui-combobox-chip');
    const input = row('r1').locator('ui-combobox-input input');
    const pick = async query => {
      await input.click();
      await input.pressSequentially(query);
      await row('r1').locator(`ui-combobox-item[value="c${query}"]`).click();
      await page.keyboard.press('Escape');
    };
    await expect(chips).toHaveCount(2);
    await row('r1').locator('ui-combobox').evaluate(element => { element.value = ['c1500']; });
    await pick('1700');
    await row('r1').locator('button[type="submit"]').click();
    await expect.poll(() => page.evaluate(() => probe.tables.expense[0].category_id)).toEqual(['c1500', 'c1700']);
    // As many names as values, and still the previous selection's.
    await page.evaluate(() => { probe.tables.expense[0].kind = 'refreshed'; probe.wake('expense'); });
    await expect(row('r1').locator('.kind')).toHaveText('refreshed');
    await pick('1701');
    await expect(chips).toHaveCount(3);
    await expect(chips.first()).toContainText('Centre 1500');
  }));

test('a selection the page has not loaded takes the name its row gives it later', () => onScreen(searchScreen('data-value-label="{category_name}"'), {
  expense: [
    {id: 'r1', category_id: 'c1500', category_name: 'Old name', ...searching},
    {id: 'r2', category_id: 'c1600', category_name: null, ...searching},
    {id: 'r3', category_id: 'c1700', category_name: 'Old name', ...searching},
  ],
  category: centres,
}, async (page, row) => {
  await expect(row('r1').locator('input')).toHaveValue('Old name');
  await expect(row('r2').locator('input')).toHaveValue('c1600');
  await row('r3').locator('input').click();
  await row('r3').locator('input').pressSequentially('18');
  await page.evaluate(() => {
    for (const expense of probe.tables.expense) expense.category_name = `New ${expense.id}`;
    probe.wake('expense');
  });
  await expect(row('r1').locator('input')).toHaveValue('New r1');
  await expect(row('r2').locator('input')).toHaveValue('New r2');
  // What the reader is typing is not the selection's name.
  await expect(row('r3').locator('input')).toHaveValue('Old name18');
  assert.deepEqual(await page.evaluate(() => probe.tables.expense.map(row => row.category_id)), ['c1500', 'c1600', 'c1700']);
}));

test('a selection never wears the name of the one it replaced', () => onScreen(searchScreen('data-value-label="{category_name}"'), {
  expense: [{id: 'r1', category_id: 'c1500', category_name: 'First', ...searching}],
  category: centres,
}, async (page, row) => {
  const input = row('r1').locator('input');
  const set = changes => page.evaluate(changes => { Object.assign(probe.tables.expense[0], changes); probe.wake('expense'); }, changes);
  await expect(input).toHaveValue('First');
  await set({category_id: 'c1600'});
  await expect(input).toHaveValue('c1600');
  await set({category_name: 'Second'});
  await expect(input).toHaveValue('Second');
}));

test('a multiple row combobox redraws a renamed selection', () => onScreen(
  searchScreen('multiple data-value-label="{category_names}"').replace('<ui-combobox-input>', '<ui-combobox-chips></ui-combobox-chips><ui-combobox-input>'), {
    expense: [{id: 'r1', category_id: ['c1400', 'c1500'], category_names: ['First', 'Second'], ...searching}],
    category: centres,
  }, async (page, row) => {
    const chips = row('r1').locator('ui-combobox-chip');
    await expect(chips.last()).toContainText('Second');
    await page.evaluate(() => { probe.tables.expense[0].category_names = ['First', 'Renamed']; probe.wake('expense'); });
    await expect(chips.last()).toContainText('Renamed');
    await expect(chips).toHaveCount(2);
    // A name the row has lost shows the ID, not the word null.
    await page.evaluate(() => { probe.tables.expense[0].category_names = ['First', null]; probe.wake('expense'); });
    await expect(chips.last()).toContainText('c1500');
  }));

test('a multiple row combobox names every selection the page has not loaded', () => onScreen(
  searchScreen('multiple data-value-label="{category_names}"').replace('<ui-combobox-input>', '<ui-combobox-chips></ui-combobox-chips><ui-combobox-input>'), {
    expense: [{id: 'r1', category_id: ['c1500', 'c3'], category_names: ['Centre 1500', 'Centre 0003'], ...searching}],
    category: centres,
  }, async (page, row) => {
    const chips = row('r1').locator('ui-combobox-chip');
    await expect(chips).toHaveCount(2);
    await expect(chips.first()).toContainText('Centre 1500');
    await row('r1').locator('ui-combobox-input input').click();
    await row('r1').locator('ui-combobox-input input').pressSequentially('1700');
    await row('r1').locator('ui-combobox-item[value="c1700"]').click();
    await expect(chips).toHaveCount(3);
    await expect(chips.last()).toContainText('Centre 1700');
    await expect(chips.first()).toContainText('Centre 1500');
    await page.keyboard.press('Escape');
    await row('r1').locator('button[type="submit"]').click();
    await expect.poll(() => page.evaluate(() => probe.tables.expense[0].category_id)).toEqual(['c1500', 'c3', 'c1700']);
    // The row now holds three selections beside its two previous names.
    await page.evaluate(() => { probe.tables.expense[0].kind = 'refreshed'; probe.wake('expense'); });
    await expect(row('r1').locator('.kind')).toHaveText('refreshed');
    await expect(chips).toHaveCount(3);
    await expect(chips.last()).toContainText('Centre 1700');
    // The next pick draws every chip again; only the row ever named the first.
    await row('r1').locator('ui-combobox-input input').click();
    await row('r1').locator('ui-combobox-input input').pressSequentially('1701');
    await row('r1').locator('ui-combobox-item[value="c1701"]').click();
    await expect(chips).toHaveCount(4);
    await expect(chips.first()).toContainText('Centre 1500');
    await page.keyboard.press('Escape');
    await row('r1').locator('button[type="submit"]').click();
    await expect.poll(() => page.evaluate(() => probe.tables.expense[0].category_id.length)).toBe(4);
    await page.evaluate(() => { Object.assign(probe.tables.expense[0], {category_id: ['c1600'], category_names: ['Centre 1600']}); probe.wake('expense'); });
    await expect(chips).toHaveCount(1);
    await expect(chips.first()).toContainText('Centre 1600');
  }));

const popupField = attributes => `<ui-combobox data-sdk-repeated="category" name="category_id" filter="contains" data-value="{category_id}" ${attributes}>
  <ui-combobox-label hidden>Category</ui-combobox-label>
  ${attributes.includes('multiple') ? '<ui-combobox-chips></ui-combobox-chips>' : ''}
  <ui-combobox-trigger><button type="button" class="pick" data-host-dom="category" data-text="{kind}"></button></ui-combobox-trigger>
  <ui-combobox-clear><button type="button" class="clear" data-host-dom="category">Clear all</button></ui-combobox-clear>
  <ui-combobox-content hidden><ui-combobox-input><input autofocus aria-label="Search"></ui-combobox-input><ui-combobox-empty>No match</ui-combobox-empty>
    <ui-combobox-list data-live="category"><template data-item><ui-combobox-item value="{id}" label="{label}"><span data-text="{label}"></span></ui-combobox-item></template></ui-combobox-list>
  </ui-combobox-content>
</ui-combobox>`;
const popupScreen = attributes => `<section class="screen" data-screen="expenses"><style>ui-combobox-content{width:200px}article{margin:30px}</style><div data-live="expense">${drawer('edit', popupField(attributes))}</div><button type="button" class="elsewhere">Elsewhere</button></section>`;
const popupRows = values => ({
  expense: values.map((category_id, index) => ({id: `r${index + 1}`, mode: 'edit', category_id, kind: 'Pick', popup: '', open: false})),
  category: categoryTables.category,
});
const besideItsButton = async row => {
  const content = await row.locator('ui-combobox-content').boundingBox();
  const button = await row.locator('.pick').boundingBox();
  assert(Math.abs(content.x - button.x) < 2, `popup at ${content.x}, button at ${button.x}`);
  const gap = Math.min(Math.abs(content.y - button.y - button.height), Math.abs(button.y - content.y - content.height));
  assert(gap < 12, `popup ${gap}px from its button`);
};

// Regression: the SDK places the popup by its input, which moves with it, and
// a selector names the first row's button for every row; choosing an option
// left focus on the page, and the field opened holding the last choice.
test('a search field inside the popup opens empty beside its own row\'s button and hands focus back', () => onScreen(popupScreen('data-on-openchange="popup"'), popupRows(['fuel', 'fuel', 'fuel']), async (page, row) => {
  const focused = locator => expect(locator).toBeFocused();
  for (const id of ['r3', 'r1', 'r2']) {
    const input = row(id).locator('input');
    await row(id).locator('.pick').click();
    await focused(input);
    await expect(input).toHaveValue('');
    await expect(row(id).locator('ui-combobox-item')).toHaveCount(2);
    await besideItsButton(row(id));

    await page.keyboard.type('fo');
    await expect(row(id).locator('ui-combobox-item[value="fuel"]')).toBeHidden();
    await besideItsButton(row(id));
    // Leaving a search is not a choice.
    await page.keyboard.press('Escape');
    await focused(row(id).locator('.pick'));
    assert.equal(await row(id).locator('ui-combobox').evaluate(element => element.value), 'fuel');

    await page.keyboard.press('Enter');
    await focused(input);
    await expect(input).toHaveValue('');
    await page.keyboard.type('fo');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await focused(row(id).locator('.pick'));
    await row(id).locator('button[type="submit"]').click();
    await expect.poll(() => page.evaluate(id => probe.tables.expense.find(row => row.id === id).category_id, id)).toBe('food');
  }
  // A reader who presses another control stays on it.
  await row('r1').locator('.pick').click();
  await focused(row('r1').locator('input'));
  await page.locator('.elsewhere').click();
  await expect(row('r1').locator('ui-combobox-content')).toBeHidden();
  await focused(page.locator('.elsewhere'));
}));

test('a multiple popup search keeps its popup open while choosing and clears every chip', () => onScreen(popupScreen('multiple'), popupRows([['fuel'], []]), async (page, row) => {
  const chips = row('r2').locator('ui-combobox-chip');
  await row('r2').locator('.pick').click();
  for (const id of ['fuel', 'food']) {
    await row('r2').locator(`ui-combobox-item[value="${id}"]`).click();
    await expect(row('r2').locator('ui-combobox-content')).toBeVisible();
  }
  await expect(chips).toHaveCount(2);
  await expect(row('r1').locator('ui-combobox-chip')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(row('r2').locator('.pick')).toBeFocused();
  await row('r2').locator('.clear').click();
  await expect(chips).toHaveCount(0);
  await row('r2').locator('button[type="submit"]').click();
  await expect.poll(() => page.evaluate(() => probe.tables.expense[1].category_id)).toEqual([]);
}));

test('a row that opens its popup search places it like the reader would, and writes nothing', () => onScreen(popupScreen('data-bind-open="{open}" data-on-querychange="search"'), popupRows(['fuel', 'food']), async (page, row) => {
  await page.evaluate(() => { probe.tables.expense[1].open = true; probe.wake('expense'); });
  await expect(row('r2').locator('ui-combobox-content')).toBeVisible();
  await besideItsButton(row('r2'));
  await expect(row('r2').locator('input')).toHaveValue('');
  // Showing a restored row is not a search.
  assert.deepEqual(await page.evaluate(() => probe.patches), []);
}));

test('opening a popup search clears only a selection\'s own name', async () => {
  await onScreen(popupScreen('multiple keep-query'), popupRows([['fuel']]), async (page, row) => {
    const input = row('r1').locator('input');
    await row('r1').locator('.pick').click();
    await page.keyboard.type('fo');
    await row('r1').locator('ui-combobox-item[value="food"]').click();
    await page.keyboard.press('Escape');
    await row('r1').locator('.pick').click();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('fo');
  });
  // An owner that refuses the empty search leaves nothing for the reader to have typed.
  await onScreen(popupScreen('allow-custom-value'), popupRows(['fuel']), async (page, row) => {
    const combobox = row('r1').locator('ui-combobox');
    await combobox.evaluate(element => element.addEventListener('querychange', event => event.preventDefault()));
    await row('r1').locator('.pick').click();
    await expect(row('r1').locator('input')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(row('r1').locator('ui-combobox-content')).toBeHidden();
    assert.equal(await combobox.evaluate(element => element.value), 'fuel');
  });
});

// Regression: a sheet moves an input written beside its button into the popup.
test('an input beside its button keeps its own focus and name through a sheet', () => onScreen(
  categoryScreen.replaceAll('<ui-combobox ', '<ui-combobox presentation="sheet" ')
    .replaceAll('</ui-combobox-input>', '</ui-combobox-input><ui-combobox-trigger><button type="button" class="pick" data-host-dom="category">Open</button></ui-combobox-trigger>'),
  categoryTables, async (page, row) => {
    const input = row('r1').locator('input');
    await row('r1').locator('.pick').evaluate(button => button.addEventListener('focus', () => { window.detour = true; }));
    await input.click();
    await expect(row('r1').locator('ui-combobox-content')).toBeVisible();
    await expect(row('r1').locator('ui-combobox-content input')).toHaveValue('Fuel');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(row('r1').locator('ui-combobox-content')).toBeHidden();
    await expect(input).toBeFocused();
    assert.equal(await page.evaluate(() => window.detour), undefined);
  }));
