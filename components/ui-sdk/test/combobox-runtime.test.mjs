import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {serveSDKAsset} from './serve-runtime.mjs';
import {test} from 'node:test';
import {chromium} from '@playwright/test';

const page = `<!doctype html><section class="screen" id="screen"><ui-dialog id="picker"><ui-dialog-trigger><button>Choose</button></ui-dialog-trigger><ui-dialog-backdrop hidden></ui-dialog-backdrop><ui-dialog-content hidden><ui-dialog-title>Choose a person</ui-dialog-title><ui-combobox id="assignee"><ui-combobox-label>Person</ui-combobox-label><ui-combobox-input><input></ui-combobox-input><ui-combobox-content hidden><ui-combobox-list data-live="people"><ui-combobox-item value="ana" label="Ana"><span>Ana</span></ui-combobox-item></ui-combobox-list></ui-combobox-content></ui-combobox></ui-dialog-content></ui-dialog><input id="interaction-assignee-commit"><p id="interaction-assignee-error" role="alert" hidden></p></section><script type="module">import {mountPackage} from '/runtime.js'; const screen = document.querySelector('#screen'); const state = {queries: 0, subscriptions: new Map(), rows: [{id: 'ana', label: 'Ana', badge: 'Designer'}]}; const store = {answer: () => [{id: 'main', assignee: ''}], subscribe: (table, callback) => {state.subscriptions.set(table, callback); return () => {state.subscriptions.delete(table);}}, query: async (_table, _order, options) => {state.queries++; state.options = options; return state.rows;}}; const env = {store, signal: new AbortController().signal, callbacks: {filter: (item, query) => item.label.toLowerCase().startsWith(query)}}; const spec = {version: 1, kind: 'sdk-combobox', name: 'assignee', element: 'assignee', binding: {table: 'draft', key: 'main', field: 'assignee'}, options: {table: 'people', filter: 'active=eq.true', limit: 1}, dialog: {element: 'picker'}}; let dispose; const mount = () => dispose = mountPackage(screen, env, spec); mount(); window.runtimeProbe = {screen, state, mount, get dispose() { return dispose; }};</script>`;

test('browser combobox keeps IVM options, delegates dialog interaction, and disposes bindings', async () => {
  const server = createServer((request, response) => {
    if (serveSDKAsset(request, response)) return;
    response.writeHead(200, {'content-type': 'text/html'});
    response.end(page);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const {port} = server.address();
  const browser = await chromium.launch({headless: true});
  try {
    const browserPage = await browser.newPage();
    let pageError;
    browserPage.on('pageerror', error => { pageError = error; });
    await browserPage.goto(`http://127.0.0.1:${port}`);
    await browserPage.waitForFunction(() => window.runtimeProbe?.state.queries === 1, undefined, {timeout: 2_000});
    await browserPage.waitForFunction(() => window.runtimeProbe?.screen.querySelector('[data-package-ready="true"]'));
    assert.equal(pageError, undefined);
    const admitted = await browserPage.evaluate(() => {
      const {screen, state} = window.runtimeProbe;
      const combobox = screen.querySelector('#assignee');
      const item = screen.querySelector('ui-combobox-item');
      const event = new CustomEvent('valuechange', {cancelable: true, detail: {value: null}});
      combobox.dispatchEvent(event);
      return {identity: item === screen.querySelector('ui-combobox-item'), filter: state.options.filter, prevented: event.defaultPrevented, value: combobox.value};
    });
    assert.deepEqual(admitted, {identity: true, filter: 'active=eq.true&limit=2', prevented: true, value: ''});
    await browserPage.evaluate(() => {
      const {screen, state} = window.runtimeProbe;
      const list = screen.querySelector('ui-combobox-list');
      const ana = list.querySelector('[value="ana"]');
      ana.setAttribute('label', 'Anya');
      ana.textContent = 'Anya';
      state.ana = ana;
      state.rows = [{id: 'ana', label: 'Anya', badge: 'Architect'}];
      state.subscriptions.get('people')();
    });
    await browserPage.waitForFunction(() => document.querySelector('#assignee').items?.[0]?.label === 'Anya');
    assert.equal(await browserPage.evaluate(() => window.runtimeProbe.state.ana === document.querySelector('[value="ana"]')), true);
    await browserPage.evaluate(() => {
      const {screen, state} = window.runtimeProbe;
      screen.querySelector('[value="ana"]').remove();
      state.rows = [];
      state.subscriptions.get('people')();
    });
    await browserPage.waitForFunction(() => document.querySelector('#assignee').items?.length === 0);
    await browserPage.evaluate(() => {
      const {screen, state} = window.runtimeProbe;
      const item = document.createElement('ui-combobox-item');
      item.setAttribute('value', 'bea');
      item.setAttribute('label', 'Bea');
      item.textContent = 'Bea';
      state.bea = item;
      screen.querySelector('ui-combobox-list').append(item);
      state.rows = [{id: 'bea', label: 'Bea', badge: 'Builder'}];
      state.subscriptions.get('people')();
    });
    await browserPage.waitForFunction(() => document.querySelector('#assignee').items?.[0]?.label === 'Bea');
    assert.equal(await browserPage.evaluate(() => window.runtimeProbe.state.bea === document.querySelector('[value="bea"]')), true);
    await browserPage.evaluate(() => {
      const {screen, state} = window.runtimeProbe;
      const item = document.createElement('ui-combobox-item');
      item.setAttribute('value', 'ana');
      item.setAttribute('label', 'Ana');
      item.textContent = 'Ana';
      screen.querySelector('ui-combobox-list').append(item);
      state.rows = [{id: 'bea', label: 'Bea', badge: 'Builder'}, {id: 'ana', label: 'Ana', badge: 'Architect'}];
      state.subscriptions.get('people')();
    });
    await browserPage.waitForFunction(() => document.querySelector('#interaction-assignee-error').textContent.includes('Option query exceeds declared bound'));
    await browserPage.evaluate(() => {
      const {screen, state} = window.runtimeProbe;
      screen.querySelector('[value="ana"]').remove();
      state.rows = [{id: 'bea', label: 'Bea', badge: 'Builder'}];
      state.subscriptions.get('people')();
    });
    await browserPage.waitForFunction(() => document.querySelector('#interaction-assignee-error').hidden && document.querySelector('#assignee').items?.[0]?.label === 'Bea');
    await browserPage.getByRole('button', {name: 'Choose'}).click();
    await browserPage.locator('ui-combobox-input input').fill('be');
    await browserPage.locator('ui-combobox-input input').press('ArrowDown');
    await browserPage.locator('ui-combobox-input input').press('Enter');
    const selected = await browserPage.evaluate(() => ({value: document.querySelector('#assignee').value, commit: document.querySelector('#interaction-assignee-commit').value, items: document.querySelectorAll('ui-combobox-item').length}));
    assert.deepEqual(selected, {value: 'bea', commit: 'bea', items: 1});
    await browserPage.evaluate(() => {
      window.runtimeProbe.state.writes = [];
      document.querySelector('#interaction-assignee-commit').addEventListener('change', event => window.runtimeProbe.state.writes.push(event.target.value));
    });
    await browserPage.evaluate(() => {
      const {screen, state} = window.runtimeProbe;
      const bea = screen.querySelector('[value="bea"]');
      bea.setAttribute('label', 'Bea Rivera');
      bea.textContent = 'Bea Rivera';
      state.rows = [{id: 'bea', label: 'Bea Rivera', badge: 'Builder'}];
      state.subscriptions.get('people')();
    });
    await browserPage.waitForFunction(() => document.querySelector('#assignee').items?.[0]?.label === 'Bea Rivera' && document.querySelector('ui-combobox-input input')?.value === 'Bea Rivera');
    await browserPage.locator('ui-combobox-input input').fill('be');
    await browserPage.evaluate(() => {
      const {screen, state} = window.runtimeProbe;
      const bea = screen.querySelector('[value="bea"]');
      bea.setAttribute('label', 'Bea Torres');
      bea.textContent = 'Bea Torres';
      state.rows = [{id: 'bea', label: 'Bea Torres', badge: 'Builder'}];
      state.subscriptions.get('people')();
    });
    await browserPage.waitForFunction(() => document.querySelector('#assignee').items?.[0]?.label === 'Bea Torres');
    assert.equal(await browserPage.locator('ui-combobox-input input').inputValue(), 'be');
    assert.equal(await browserPage.locator('#assignee').evaluate(element => element.value), 'bea');
    await browserPage.locator('ui-combobox-input input').press('Escape');
    assert.equal(await browserPage.locator('ui-combobox-input input').inputValue(), 'Bea Torres');
    assert.deepEqual(await browserPage.evaluate(() => window.runtimeProbe.state.writes), []);
    await browserPage.locator('ui-combobox-input input').press('Escape');
    await browserPage.waitForFunction(() => document.activeElement?.textContent === 'Choose');
    await browserPage.getByRole('button', {name: 'Choose'}).click();
    await browserPage.locator('ui-combobox-input input').click();
    await browserPage.waitForFunction(() => document.querySelector('#assignee').open);
    await browserPage.waitForTimeout(100);
    const disposed = await browserPage.evaluate(() => {
      const {screen, state, dispose} = window.runtimeProbe;
      const combobox = screen.querySelector('#assignee');
      dispose();
      return {ready: combobox.dataset.packageReady, subscriptions: [...state.subscriptions.keys()], item: screen.querySelector('ui-combobox-item')?.getAttribute('value'), open: combobox.open, dialogOpen: screen.querySelector('#picker').open, queries: state.queries};
    });
    assert.deepEqual(disposed, {ready: undefined, subscriptions: [], item: 'bea', open: false, dialogOpen: false, queries: 8});
    await browserPage.evaluate(() => window.runtimeProbe.screen.remove());
    await browserPage.evaluate(() => {
      document.body.prepend(window.runtimeProbe.screen);
      window.runtimeProbe.mount();
    });
    await browserPage.locator('#assignee[data-package-ready="true"]').waitFor({state: 'attached'});
    assert.equal(await browserPage.evaluate(() => window.runtimeProbe.state.bea === document.querySelector('[value="bea"]')), true);
    await browserPage.getByRole('button', {name: 'Choose'}).click();
    await browserPage.locator('#picker ui-dialog-content').waitFor({state: 'visible'});
    await browserPage.evaluate(() => window.runtimeProbe.dispose());
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
