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

test('standalone multi-value chip combobox writes query row, keeps server order, truncates, resolves missing labels, and enforces maxSelected', async () => {
  const multiPage = `<!doctype html><section class="screen" id="screen">
    <ui-combobox id="tags" multiple>
      <ui-combobox-label>Tags</ui-combobox-label>
      <ui-combobox-chips>
        <ui-combobox-input><input placeholder="Search tags"></ui-combobox-input>
        <ui-combobox-chips-overflow></ui-combobox-chips-overflow>
      </ui-combobox-chips>
      <ui-combobox-trigger><button type="button">Open</button></ui-combobox-trigger>
      <ui-combobox-clear><button type="button">Clear</button></ui-combobox-clear>
      <ui-combobox-content hidden>
        <ui-combobox-empty>No tags</ui-combobox-empty>
        <ui-combobox-list data-live="tags"></ui-combobox-list>
      </ui-combobox-content>
    </ui-combobox>
    <input id="interaction-tags-commit">
    <input id="interaction-tags-query">
    <p id="interaction-tags-error" role="alert" hidden></p>
  </section>
  <script type="module">
    import {mountPackage} from '/runtime.js';
    const screen = document.querySelector('#screen');
    const state = {
      queries: [],
      subscriptions: new Map(),
      subOpts: [],
      archivedLabel: 'Archived Nine',
      output: '["t9"]',
      query: '',
      rows: [
        {id: 't2', name: 'Zeta'},
        {id: 't1', name: 'Alpha'},
        {id: 't3', name: 'Beta'},
      ],
      commits: [],
      queryCommits: [],
    };
    const commitInput = screen.querySelector('#interaction-tags-commit');
    const queryInput = screen.querySelector('#interaction-tags-query');
    commitInput.addEventListener('change', () => {
      state.output = commitInput.value;
      state.commits.push(commitInput.value);
      state.subscriptions.get('draft')?.();
    });
    queryInput.addEventListener('change', () => {
      state.query = queryInput.value;
      state.queryCommits.push(queryInput.value);
      state.subscriptions.get('search')?.();
    });
    const store = {
      answer: table => table === 'draft' ? [{id: 'main', tag_ids: state.output}] : table === 'search' ? [{id: 'main', q: state.query}] : [],
      subscribe: (table, callback, opts) => {
        state.subOpts.push({table, opts});
        state.subscriptions.set(table, callback);
        return () => state.subscriptions.delete(table);
      },
      query: async (table, order, options) => {
        state.queries.push({table, order, filter: options?.filter});
        if (options?.filter?.startsWith('id=in.(')) {
          return [{id: 't9', name: state.archivedLabel}];
        }
        return state.rows;
      },
    };
    const spec = {
      version: 1,
      kind: 'sdk-combobox',
      name: 'tags',
      element: 'tags',
      multiple: true,
      maxSelected: 2,
      binding: {table: 'draft', key: 'main', field: 'tag_ids', durability: 'tab'},
      query: {table: 'search', key: 'main', field: 'q', durability: 'tab'},
      options: {table: 'tags', durability: 'server', labelField: 'name', order: 'name.desc', limit: 2, overflow: 'truncate'},
    };
    let dispose;
    const mount = () => { dispose = mountPackage(screen, {store, signal: new AbortController().signal, callbacks: {}}, spec); };
    mount();
    window.multiProbe = {screen, state, mount, get dispose() { return dispose; }};
  </script>`;
  const server = createServer((request, response) => {
    if (serveSDKAsset(request, response)) return;
    response.writeHead(200, {'content-type': 'text/html'});
    response.end(multiPage);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const {port} = server.address();
  const browser = await chromium.launch({headless: true});
  try {
    const browserPage = await browser.newPage();
    let pageError;
    browserPage.on('pageerror', error => { pageError = error; });
    await browserPage.goto(`http://127.0.0.1:${port}`);
    await browserPage.waitForFunction(() => window.multiProbe?.screen.querySelector('[data-package-ready="true"]'));
    await browserPage.waitForFunction(() => {
      const chip = document.querySelector('ui-combobox-chip[value="t9"]');
      return chip && chip.textContent.includes('Archived Nine');
    });
    assert.equal(pageError, undefined);

    const initial = await browserPage.evaluate(() => ({
      errorHidden: document.querySelector('#interaction-tags-error').hidden,
      itemLabels: document.querySelector('#tags').items.map(i => i.label),
      queryFilter: window.multiProbe.state.queries[0],
      lookupQuery: window.multiProbe.state.queries.find(q => q.filter?.startsWith('id=in.(')),
      role: document.querySelector('ui-combobox-input input').getAttribute('role'),
      expanded: document.querySelector('ui-combobox-input input').getAttribute('aria-expanded'),
    }));
    assert.equal(initial.errorHidden, true);
    assert.deepEqual(initial.itemLabels, ['Zeta', 'Alpha', 'Beta']);
    assert.deepEqual(initial.queryFilter, {table: 'tags', order: 'name.desc', filter: 'limit=2'});
    assert.deepEqual(initial.lookupQuery, {table: 'tags', order: null, filter: 'id=in.(t9)&limit=1'});
    assert.equal(initial.role, 'combobox');
    assert.equal(initial.expanded, 'false');

    // Open without trigger char and type a query.
    await browserPage.locator('ui-combobox-trigger button').click();
    await browserPage.waitForFunction(() => document.querySelector('#tags').open);
    const input = browserPage.locator('ui-combobox-input input');
    await input.fill('al');
    await browserPage.waitForFunction(() => window.multiProbe.state.queryCommits.at(-1) === 'al');

    // IME composing querychange event must not commit to the query row.
    const countBeforeCompose = await browserPage.evaluate(() => window.multiProbe.state.queryCommits.length);
    await browserPage.evaluate(() => {
      document.querySelector('#tags').dispatchEvent(new CustomEvent('querychange', {
        detail: {value: 'あ', reason: 'input-change', composing: true},
      }));
    });
    await browserPage.waitForTimeout(30);
    assert.equal(await browserPage.evaluate(() => window.multiProbe.state.queryCommits.length), countBeforeCompose);

    // Select a second option (Zeta) — reaches maxSelected: 2.
    await browserPage.locator('ui-combobox-item[value="t2"]').click();
    await browserPage.waitForFunction(() => window.multiProbe.state.output === '["t9","t2"]');
    assert.equal(await browserPage.locator('ui-combobox-chip').count(), 2);

    // Attempting to select a third option must be blocked by maxSelected.
    await browserPage.locator('ui-combobox-item[value="t1"]').click({force: true});
    await browserPage.waitForTimeout(50);
    assert.equal(await browserPage.evaluate(() => window.multiProbe.state.output), '["t9","t2"]');

    // Renaming an off-page selected tag refreshes its chip on options table wake.
    await browserPage.evaluate(() => {
      window.multiProbe.state.archivedLabel = 'Archived Nine v2';
      window.multiProbe.state.subscriptions.get('tags')?.();
    });
    await browserPage.waitForFunction(() => {
      const chip = document.querySelector('ui-combobox-chip[value="t9"]');
      return chip && chip.textContent.includes('Archived Nine v2');
    });

    // Remove a chip via its remove button.
    await browserPage.locator('ui-combobox-chip[value="t9"] ui-combobox-chip-remove button').click();
    await browserPage.waitForFunction(() => window.multiProbe.state.output === '["t2"]');
    assert.equal(await browserPage.locator('ui-combobox-chip').count(), 1);

    // Remove remaining chip via Backspace in empty input.
    await input.focus();
    await input.fill('');
    await input.press('Backspace');
    await browserPage.waitForFunction(() => window.multiProbe.state.output === '[]');
    assert.equal(await browserPage.locator('ui-combobox-chip').count(), 0);

    // Dispose and remount cleanly.
    const disposed = await browserPage.evaluate(() => {
      const {screen, state, dispose} = window.multiProbe;
      dispose();
      return {ready: screen.querySelector('#tags').dataset.packageReady, subs: [...state.subscriptions.keys()]};
    });
    assert.deepEqual(disposed, {ready: undefined, subs: []});
    await browserPage.evaluate(() => window.multiProbe.mount());
    await browserPage.waitForFunction(() => window.multiProbe.screen.querySelector('[data-package-ready="true"]'));
    await browserPage.evaluate(() => window.multiProbe.dispose());
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('standalone single-value combobox with {query} filter reloads options, preserves label on select, and clears cleanly', async () => {
  const singleQueryPage = `<!doctype html><section class="screen" id="screen">
    <ui-combobox id="cat">
      <ui-combobox-label>Category</ui-combobox-label>
      <ui-combobox-input><input placeholder="Search categories"></ui-combobox-input>
      <ui-combobox-clear><button type="button">Clear</button></ui-combobox-clear>
      <ui-combobox-content hidden>
        <ui-combobox-empty>No categories</ui-combobox-empty>
        <ui-combobox-list></ui-combobox-list>
      </ui-combobox-content>
    </ui-combobox>
    <input id="interaction-cat-commit">
    <input id="interaction-cat-query">
    <p id="interaction-cat-error" role="alert" hidden></p>
  </section>
  <script type="module">
    import {mountPackage} from '/runtime.js';
    const screen = document.querySelector('#screen');
    const state = {
      filters: [],
      output: '',
      query: '',
      queryCommits: [],
      deferQueryEcho: false,
      subscriptions: new Map(),
      catalog: [
        {id: 'c1', name: 'Travel'},
        {id: 'c2', name: 'Meals'},
      ],
    };
    const commitInput = screen.querySelector('#interaction-cat-commit');
    const queryInput = screen.querySelector('#interaction-cat-query');
    commitInput.addEventListener('change', () => {
      state.output = commitInput.value;
      state.subscriptions.get('draft')?.();
    });
    queryInput.addEventListener('change', () => {
      state.queryCommits.push(queryInput.value);
      state.query = queryInput.value;
      if (!state.deferQueryEcho) state.subscriptions.get('search')?.();
    });
    const store = {
      answer: table => table === 'draft' ? [{id: 'main', cat: state.output}] : table === 'search' ? [{id: 'main', q: state.query}] : [],
      subscribe: (table, callback) => {
        state.subscriptions.set(table, callback);
        return () => state.subscriptions.delete(table);
      },
      query: async (_table, _order, options) => {
        state.filters.push(options?.filter ?? '');
        const match = /name=ilike\\.\\*([^&*]*)\\*/.exec(options?.filter ?? '');
        if (!match) return state.catalog;
        const term = decodeURIComponent(match[1]).toLowerCase();
        return state.catalog.filter(row => row.name.toLowerCase().includes(term));
      },
    };
    const spec = {
      version: 1,
      kind: 'sdk-combobox',
      name: 'cat',
      element: 'cat',
      binding: {table: 'draft', key: 'main', field: 'cat', durability: 'tab'},
      query: {table: 'search', key: 'main', field: 'q', durability: 'tab'},
      options: {
        table: 'categories',
        durability: 'server',
        labelField: 'name',
        where: undefined,
        filter: 'name=ilike.*{query}*',
        emptyFilter: 'active=is.true',
        queryFilter: true,
        order: 'name.asc',
        limit: 50,
        overflow: 'truncate',
      },
    };
    const dispose = mountPackage(screen, {store, signal: new AbortController().signal, callbacks: {}}, spec);
    window.singleProbe = {screen, state, dispose};
  </script>`;
  const server = createServer((request, response) => {
    if (serveSDKAsset(request, response)) return;
    response.writeHead(200, {'content-type': 'text/html'});
    response.end(singleQueryPage);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const {port} = server.address();
  const browser = await chromium.launch({headless: true});
  try {
    const browserPage = await browser.newPage();
    let pageError;
    browserPage.on('pageerror', error => { pageError = error; });
    await browserPage.goto(`http://127.0.0.1:${port}`);
    await browserPage.waitForFunction(() => window.singleProbe?.screen.querySelector('[data-package-ready="true"]'));
    await browserPage.waitForFunction(() => window.singleProbe.state.filters.includes('active=is.true&limit=50'));
    assert.equal(pageError, undefined);

    const input = browserPage.locator('ui-combobox-input input');
    await input.click();
    await input.fill('me');
    await browserPage.waitForFunction(() => window.singleProbe.state.query === 'me');
    await browserPage.waitForFunction(() => window.singleProbe.state.filters.includes('name=ilike.*me*&limit=50'));
    await browserPage.evaluate(() => {
      window.singleProbe.state.queryCommits = [];
      window.singleProbe.state.deferQueryEcho = true;
    });
    await browserPage.locator('ui-combobox-item[value="c2"]').click();
    await browserPage.waitForFunction(() => window.singleProbe.state.output === 'c2' && window.singleProbe.state.query === '');
    await browserPage.waitForTimeout(30);
    assert.deepEqual(await browserPage.evaluate(() => window.singleProbe.state.queryCommits), ['']);
    assert.equal(await input.inputValue(), 'Meals');
    await browserPage.evaluate(() => {
      window.singleProbe.state.deferQueryEcho = false;
      window.singleProbe.state.subscriptions.get('search')?.();
    });

    // External clear of query row while a single value is selected restores the selected label and reloads emptyFilter.
    await input.click();
    await input.fill('tr');
    await browserPage.waitForFunction(() => window.singleProbe.state.query === 'tr');
    await browserPage.evaluate(() => {
      window.singleProbe.state.query = '';
      window.singleProbe.state.subscriptions.get('search')?.();
    });
    await browserPage.waitForFunction(() => window.singleProbe.state.filters.at(-1) === 'active=is.true&limit=50');
    assert.equal(await input.inputValue(), 'Meals');

    await browserPage.locator('ui-combobox-clear button').click();
    await browserPage.waitForFunction(() => window.singleProbe.state.output === '');
    assert.equal(await input.inputValue(), '');

    // Typing the exact full label and selecting it must still reset the persisted query row.
    await input.click();
    await input.fill('Meals');
    await browserPage.waitForFunction(() => window.singleProbe.state.query === 'Meals');
    await browserPage.locator('ui-combobox-item[value="c2"]').click();
    await browserPage.waitForFunction(() => window.singleProbe.state.output === 'c2' && window.singleProbe.state.query === '');
    assert.equal(await input.inputValue(), 'Meals');

    // Typing the exact full label and pressing Escape must also reset the persisted query row.
    await input.click();
    await input.fill('Me');
    await browserPage.waitForFunction(() => window.singleProbe.state.query === 'Me');
    await input.fill('Meals');
    await browserPage.waitForFunction(() => window.singleProbe.state.query === 'Meals');
    await input.press('Escape');
    await browserPage.waitForFunction(() => window.singleProbe.state.query === '');
    assert.equal(await input.inputValue(), 'Meals');

    // Clearing the selected label via keyboard must also persist an empty selection.
    await input.fill('');
    await browserPage.waitForFunction(() => window.singleProbe.state.output === '');
    assert.equal(await input.inputValue(), '');
    await browserPage.evaluate(() => window.singleProbe.dispose());
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('query-filtered combobox defers initial load until query admission, aborts superseded requests, and resolves cached off-page labels', async () => {
  const regressionPage = `<!doctype html><section class="screen" id="screen">
    <ui-combobox id="tags" multiple>
      <ui-combobox-label>Tags</ui-combobox-label>
      <ui-combobox-chips><ui-combobox-input><input placeholder="Search tags"></ui-combobox-input></ui-combobox-chips>
      <ui-combobox-content hidden>
        <ui-combobox-empty>No tags</ui-combobox-empty>
        <ui-combobox-list></ui-combobox-list>
      </ui-combobox-content>
    </ui-combobox>
    <input id="interaction-tags-commit">
    <input id="interaction-tags-query">
    <p id="interaction-tags-error" role="alert" hidden></p>
  </section>
  <script type="module">
    import {mountPackage} from '/runtime.js';
    const screen = document.querySelector('#screen');
    const state = {
      filters: [],
      signals: [],
      subOpts: [],
      output: '[]',
      query: 'tr',
      ready: false,
      subscriptions: new Map(),
      catalog: [
        {id: 't1', name: 'Travel'},
        {id: 't2', name: 'Meals'},
      ],
    };
    const commitInput = screen.querySelector('#interaction-tags-commit');
    const queryInput = screen.querySelector('#interaction-tags-query');
    commitInput.addEventListener('change', () => {
      state.output = commitInput.value;
      state.subscriptions.get('draft')?.();
    });
    queryInput.addEventListener('change', () => {
      state.query = queryInput.value;
      state.subscriptions.get('search')?.();
    });
    const store = {
      answer: table => {
        if (!state.ready) return undefined;
        return table === 'draft' ? [{id: 'main', tag_ids: state.output}] : table === 'search' ? [{id: 'main', q: state.query}] : [];
      },
      subscribe: (table, callback, opts) => {
        state.subOpts.push({table, opts});
        state.subscriptions.set(table, callback);
        return () => state.subscriptions.delete(table);
      },
      query: async (table, _order, options, signal) => {
        if (table !== 'tags') {
          if (!state.ready) return undefined;
          return table === 'draft' ? [{id: 'main', tag_ids: state.output}] : [{id: 'main', q: state.query}];
        }
        const filter = options?.filter ?? '';
        state.filters.push(filter);
        state.signals.push({filter, signal});
        if (filter.includes('*slow*')) {
          return await new Promise((_resolve, reject) => {
            signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
          });
        }
        const match = /name=ilike\\.\\*([^&*]*)\\*/.exec(filter);
        const term = match ? decodeURIComponent(match[1]).toLowerCase() : '';
        return state.catalog.filter(row => row.name.toLowerCase().includes(term));
      },
    };
    const spec = {
      version: 1,
      kind: 'sdk-combobox',
      name: 'tags',
      element: 'tags',
      multiple: true,
      binding: {table: 'draft', key: 'main', field: 'tag_ids', durability: 'live'},
      query: {table: 'search', key: 'main', field: 'q', durability: 'live'},
      options: {
        table: 'tags',
        durability: 'server',
        labelField: 'name',
        filter: 'name=ilike.*{query}*',
        emptyFilter: 'active=is.true',
        queryFilter: true,
        order: 'name.asc',
        limit: 50,
        overflow: 'truncate',
      },
    };
    const dispose = mountPackage(screen, {store, signal: new AbortController().signal, callbacks: {}}, spec);
    window.regProbe = {screen, state, dispose};
  </script>`;
  const server = createServer((request, response) => {
    if (serveSDKAsset(request, response)) return;
    response.writeHead(200, {'content-type': 'text/html'});
    response.end(regressionPage);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const {port} = server.address();
  const browser = await chromium.launch({headless: true});
  try {
    const browserPage = await browser.newPage();
    let pageError;
    browserPage.on('pageerror', error => { pageError = error; });
    await browserPage.goto(`http://127.0.0.1:${port}`);
    await browserPage.waitForFunction(() => window.regProbe?.screen.querySelector('[data-package-ready="true"]'));
    // While the remote query row is pending, even an options table wake must not issue an empty-query request.
    await browserPage.evaluate(() => window.regProbe.state.subscriptions.get('tags')?.());
    await browserPage.waitForTimeout(40);
    assert.deepEqual(await browserPage.evaluate(() => window.regProbe.state.filters), []);

    // Admit the persisted nonempty query and verify only the actual query is requested.
    await browserPage.evaluate(() => {
      window.regProbe.state.ready = true;
      window.regProbe.state.subscriptions.get('draft')?.();
      window.regProbe.state.subscriptions.get('search')?.();
    });
    await browserPage.waitForFunction(() => document.querySelector('#tags').items?.[0]?.label === 'Travel');
    assert.deepEqual(await browserPage.evaluate(() => window.regProbe.state.filters), ['name=ilike.*tr*&limit=50']);
    assert.deepEqual(
      await browserPage.evaluate(() => window.regProbe.state.subOpts.filter(entry => entry.table === 'tags')),
      [{table: 'tags', opts: {filter: 'name=ilike.*tr*&limit=50', order: 'name.asc', reads: ['search']}}],
    );

    // Rapid re-query aborts the superseded in-flight request's signal.
    const input = browserPage.locator('ui-combobox-input input');
    await input.click();
    await input.fill('slow');
    await browserPage.waitForFunction(() => window.regProbe.state.signals.some(s => s.filter.includes('*slow*')));
    await input.fill('me');
    await browserPage.waitForFunction(() => document.querySelector('#tags').items?.[0]?.label === 'Meals');
    const abortedSlow = await browserPage.evaluate(() => window.regProbe.state.signals.find(s => s.filter.includes('*slow*'))?.signal.aborted);
    assert.equal(abortedSlow, true);
    assert.deepEqual(
      await browserPage.evaluate(() => window.regProbe.state.subOpts.filter(entry => entry.table === 'tags').at(-1)),
      {table: 'tags', opts: {filter: 'name=ilike.*me*&limit=50', order: 'name.asc', reads: ['search']}},
    );

    // Selecting t1 (already cached from 'tr' search, absent from current 'me' results) renders 'Travel' immediately without an extra lookup.
    const queriesBeforeSelect = await browserPage.evaluate(() => window.regProbe.state.filters.length);
    await browserPage.evaluate(() => {
      window.regProbe.state.output = '["t1"]';
      window.regProbe.state.subscriptions.get('draft')?.();
    });
    await browserPage.waitForFunction(() => {
      const chip = document.querySelector('ui-combobox-chip[value="t1"]');
      return chip && chip.textContent.includes('Travel');
    });
    assert.equal(await browserPage.evaluate(() => window.regProbe.state.filters.length), queriesBeforeSelect);
    assert.equal(pageError, undefined);
    await browserPage.evaluate(() => window.regProbe.dispose());
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('standalone multi-value combobox preserves SDK-generated chips across Omnishell morph', async () => {
  const {build} = await import('esbuild');
  const bundle = await build({
    stdin: {
      contents: `import '@ui-sdk/web/combobox'; import {mountPackage} from './src/runtime.js'; import {prepareHostDomOwnership} from '../../interpreter/dom-ownership.js'; import {morphScreen} from '../../interpreter/screen.js'; window.comboMorph = {mountPackage, prepareHostDomOwnership, morphScreen};`,
      resolveDir: new URL('..', import.meta.url).pathname,
    },
    bundle: true, format: 'esm', platform: 'browser', write: false, target: 'es2022', minify: true,
  });
  const app = bundle.outputFiles[0].text;
  const html = `<!doctype html><section class="screen" id="screen">
    <ui-combobox id="tags" multiple>
      <ui-combobox-label>Tags</ui-combobox-label>
      <ui-combobox-chips><ui-combobox-input><input></ui-combobox-input></ui-combobox-chips>
      <ui-combobox-content hidden><ui-combobox-empty>Empty</ui-combobox-empty><ui-combobox-list data-live="tags"></ui-combobox-list></ui-combobox-content>
    </ui-combobox>
    <input id="interaction-tags-commit">
    <p id="interaction-tags-error" role="alert" hidden></p>
  </section><script type="module">
    import '/app.js';
    const screen = document.querySelector('#screen');
    const declarations = {tags: {dom: {profile: 'ui-sdk/combobox-v1', opaque: [{root: 'tags', part: 'ui-combobox-chips', optional: true}], effects: {presentation: [{root: 'tags', writes: ['combobox-state'], attributes: ['data-package-ready', 'multiple']}], focus: [{root: 'tags'}], selection: [{root: 'tags', part: 'ui-combobox-input input'}]}}}};
    window.comboMorph.prepareHostDomOwnership(screen, declarations);
    const store = {
      answer: () => [{id: 'main', tag_ids: '["t1"]'}],
      subscribe: () => () => {},
      query: async () => [{id: 't1', label: 'Alpha'}],
    };
    const dispose = window.comboMorph.mountPackage(screen, {store, signal: new AbortController().signal, callbacks: {}}, {
      version: 1, kind: 'sdk-combobox', name: 'tags', element: 'tags', multiple: true,
      binding: {table: 'draft', key: 'main', field: 'tag_ids', durability: 'tab'},
      options: {table: 'tags', durability: 'tab', order: 'id.asc', overflow: 'truncate'},
    });
    window.morphProbe = {screen, declarations, dispose};
  </script>`;
  const server = createServer((request, response) => {
    response.writeHead(200, {'content-type': request.url === '/app.js' ? 'text/javascript' : 'text/html'});
    response.end(request.url === '/app.js' ? app : html);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({headless: true});
  try {
    const browserPage = await browser.newPage();
    await browserPage.goto(`http://127.0.0.1:${server.address().port}`);
    await browserPage.waitForFunction(() => document.querySelector('ui-combobox-chip[value="t1"]'));
    const sameChip = await browserPage.evaluate(async () => {
      const {screen, declarations} = window.morphProbe;
      const before = screen.querySelector('ui-combobox-chip[value="t1"]');
      const tpl = document.createElement('template');
      tpl.innerHTML = `<section class="screen" id="screen">
        <ui-combobox id="tags" multiple>
          <ui-combobox-label>Tags updated</ui-combobox-label>
          <ui-combobox-chips><ui-combobox-input><input></ui-combobox-input></ui-combobox-chips>
          <ui-combobox-content hidden><ui-combobox-empty>Empty</ui-combobox-empty><ui-combobox-list data-live="tags"></ui-combobox-list></ui-combobox-content>
        </ui-combobox>
        <input id="interaction-tags-commit">
        <p id="interaction-tags-error" role="alert" hidden></p>
      </section>`;
      const target = tpl.content.querySelector('#screen');
      window.comboMorph.prepareHostDomOwnership(target, declarations);
      await window.comboMorph.morphScreen(screen, target);
      return {
        same: before === screen.querySelector('ui-combobox-chip[value="t1"]'),
        label: screen.querySelector('ui-combobox-label').textContent,
      };
    });
    assert.deepEqual(sameChip, {same: true, label: 'Tags updated'});
    await browserPage.evaluate(() => window.morphProbe.dispose());
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('non-server query-filtered combobox subscribes to options table after query admission', async () => {
  const liveQueryPage = `<!doctype html><section class="screen" id="screen">
    <ui-combobox id="tags" multiple>
      <ui-combobox-label>Tags</ui-combobox-label>
      <ui-combobox-chips><ui-combobox-input><input placeholder="Search tags"></ui-combobox-input></ui-combobox-chips>
      <ui-combobox-content hidden>
        <ui-combobox-empty>No tags</ui-combobox-empty>
        <ui-combobox-list></ui-combobox-list>
      </ui-combobox-content>
    </ui-combobox>
    <input id="interaction-tags-commit">
    <input id="interaction-tags-query">
    <p id="interaction-tags-error" role="alert" hidden></p>
  </section>
  <script type="module">
    import {mountPackage} from '/runtime.js';
    const screen = document.querySelector('#screen');
    const state = {
      output: '[]',
      query: 'tr',
      ready: false,
      subscriptions: new Map(),
      subOpts: [],
      catalog: [{id: 't1', name: 'Travel'}],
    };
    const store = {
      answer: table => {
        if (!state.ready) return undefined;
        return table === 'draft' ? [{id: 'main', tag_ids: state.output}] : table === 'search' ? [{id: 'main', q: state.query}] : [];
      },
      subscribe: (table, callback, opts) => {
        state.subOpts.push({table, opts});
        state.subscriptions.set(table, callback);
        return () => state.subscriptions.delete(table);
      },
      query: async (table, _order, options) => {
        if (table !== 'tags') {
          if (!state.ready) return undefined;
          return table === 'draft' ? [{id: 'main', tag_ids: state.output}] : [{id: 'main', q: state.query}];
        }
        const match = /name=ilike\\.\\*([^&*]*)\\*/.exec(options?.filter ?? '');
        const term = match ? decodeURIComponent(match[1]).toLowerCase() : '';
        return state.catalog.filter(row => row.name.toLowerCase().includes(term));
      },
    };
    const spec = {
      version: 1,
      kind: 'sdk-combobox',
      name: 'tags',
      element: 'tags',
      multiple: true,
      binding: {table: 'draft', key: 'main', field: 'tag_ids', durability: 'live'},
      query: {table: 'search', key: 'main', field: 'q', durability: 'live'},
      options: {
        table: 'tags',
        durability: 'live',
        labelField: 'name',
        filter: 'name=ilike.*{query}*',
        queryFilter: true,
        order: 'name.asc',
        limit: 50,
        overflow: 'truncate',
      },
    };
    const dispose = mountPackage(screen, {store, signal: new AbortController().signal, callbacks: {}}, spec);
    window.liveProbe = {screen, state, dispose};
  </script>`;
  const server = createServer((request, response) => {
    if (serveSDKAsset(request, response)) return;
    response.writeHead(200, {'content-type': 'text/html'});
    response.end(liveQueryPage);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const {port} = server.address();
  const browser = await chromium.launch({headless: true});
  try {
    const browserPage = await browser.newPage();
    let pageError;
    browserPage.on('pageerror', error => { pageError = error; });
    await browserPage.goto(`http://127.0.0.1:${port}`);
    await browserPage.waitForFunction(() => window.liveProbe?.screen.querySelector('[data-package-ready="true"]'));
    assert.equal(await browserPage.evaluate(() => window.liveProbe.state.subscriptions.has('tags')), false);

    await browserPage.evaluate(() => {
      window.liveProbe.state.ready = true;
      window.liveProbe.state.subscriptions.get('draft')?.();
      window.liveProbe.state.subscriptions.get('search')?.();
    });
    await browserPage.waitForFunction(() => document.querySelector('#tags').items?.[0]?.label === 'Travel');
    assert.equal(await browserPage.evaluate(() => window.liveProbe.state.subscriptions.has('tags')), true);
    assert.deepEqual(
      await browserPage.evaluate(() => window.liveProbe.state.subOpts.filter(entry => entry.table === 'tags')),
      [{table: 'tags', opts: {filter: 'name=ilike.*tr*&limit=50', order: 'name.asc', reads: ['search']}}],
    );

    await browserPage.evaluate(() => {
      window.liveProbe.state.catalog = [{id: 't1', name: 'Travel'}, {id: 't3', name: 'Transit'}];
      window.liveProbe.state.subscriptions.get('tags')?.();
    });
    await browserPage.waitForFunction(() => document.querySelector('#tags').items?.length === 2);
    assert.equal(pageError, undefined);
    await browserPage.evaluate(() => window.liveProbe.dispose());
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('selected label refreshes when a row leaves the result page and label lookup errors stay visible across option renders', async () => {
  const labelPage = `<!doctype html><section class="screen" id="screen">
    <ui-combobox id="tags" multiple>
      <ui-combobox-label>Tags</ui-combobox-label>
      <ui-combobox-chips><ui-combobox-input><input placeholder="Search tags"></ui-combobox-input></ui-combobox-chips>
      <ui-combobox-content hidden>
        <ui-combobox-empty>No tags</ui-combobox-empty>
        <ui-combobox-list></ui-combobox-list>
      </ui-combobox-content>
    </ui-combobox>
    <input id="interaction-tags-commit">
    <input id="interaction-tags-query">
    <p id="interaction-tags-error" role="alert" hidden></p>
  </section>
  <script type="module">
    import {mountPackage} from '/runtime.js';
    const screen = document.querySelector('#screen');
    const state = {
      output: '["t1"]',
      query: 'tr',
      failLookup: false,
      subscriptions: new Map(),
      catalog: [{id: 't1', name: 'Travel'}, {id: 't2', name: 'Transit'}],
    };
    const notify = (table, filterMatch) => {
      for (const entry of state.subscriptions.get(table) ?? []) {
        if (!filterMatch || filterMatch(entry.opts?.filter ?? '')) entry.callback();
      }
    };
    const store = {
      answer: table => table === 'draft' ? [{id: 'main', tag_ids: state.output}] : table === 'search' ? [{id: 'main', q: state.query}] : [],
      subscribe: (table, callback, opts = {}) => {
        let bucket = state.subscriptions.get(table);
        if (!bucket) { bucket = new Set(); state.subscriptions.set(table, bucket); }
        const entry = {callback, opts};
        bucket.add(entry);
        return () => bucket.delete(entry);
      },
      query: async (_table, _order, options) => {
        const filter = options?.filter ?? '';
        if (filter.startsWith('id=in.(')) {
          if (state.failLookup) throw Error('lookup boom');
          return state.catalog.filter(row => row.id === 't1');
        }
        const match = /name=ilike\\.\\*([^&*]*)\\*/.exec(filter);
        const term = match ? decodeURIComponent(match[1]).toLowerCase() : '';
        return state.catalog.filter(row => row.name.toLowerCase().includes(term));
      },
    };
    const spec = {
      version: 1,
      kind: 'sdk-combobox',
      name: 'tags',
      element: 'tags',
      multiple: true,
      binding: {table: 'draft', key: 'main', field: 'tag_ids', durability: 'tab'},
      query: {table: 'search', key: 'main', field: 'q', durability: 'tab'},
      options: {
        table: 'tags',
        durability: 'live',
        labelField: 'name',
        filter: 'name=ilike.*{query}*',
        queryFilter: true,
        order: 'name.asc',
        limit: 50,
        overflow: 'truncate',
      },
    };
    const dispose = mountPackage(screen, {store, signal: new AbortController().signal, callbacks: {}}, spec);
    window.labelProbe = {screen, state, notify, dispose};
  </script>`;
  const server = createServer((request, response) => {
    if (serveSDKAsset(request, response)) return;
    response.writeHead(200, {'content-type': 'text/html'});
    response.end(labelPage);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const {port} = server.address();
  const browser = await chromium.launch({headless: true});
  try {
    const browserPage = await browser.newPage();
    let pageError;
    browserPage.on('pageerror', error => { pageError = error; });
    await browserPage.goto(`http://127.0.0.1:${port}`);
    await browserPage.waitForFunction(() => {
      const chip = document.querySelector('ui-combobox-chip[value="t1"]');
      return chip && chip.textContent.includes('Travel');
    });

    // Live options must never subscribe with an unbounded {} filter.
    const tagFilters = () => browserPage.evaluate(() => [...(window.labelProbe.state.subscriptions.get('tags') ?? [])].map(e => e.opts?.filter));
    assert.equal((await tagFilters()).includes(undefined), false);

    // Rename t1 so it leaves the 'tr' result page; its chip refreshes and opens a bounded id=in.(t1) subscription.
    await browserPage.evaluate(() => {
      window.labelProbe.state.catalog = [{id: 't1', name: 'Dining'}, {id: 't2', name: 'Transit'}];
      window.labelProbe.notify('tags');
    });
    await browserPage.waitForFunction(() => {
      const chip = document.querySelector('ui-combobox-chip[value="t1"]');
      return chip && chip.textContent.includes('Dining');
    });
    assert.equal((await tagFilters()).includes('id=in.(t1)&limit=1'), true);

    // Firing only the off-page subscription refreshes the renamed label.
    await browserPage.evaluate(() => {
      window.labelProbe.state.catalog = [{id: 't1', name: 'Bistro'}, {id: 't2', name: 'Transit'}];
      window.labelProbe.notify('tags', filter => filter === 'id=in.(t1)&limit=1');
    });
    await browserPage.waitForFunction(() => {
      const chip = document.querySelector('ui-combobox-chip[value="t1"]');
      return chip && chip.textContent.includes('Bistro');
    });

    // Deleting t1 from the table evicts its cached label so the chip falls back to the ID.
    await browserPage.evaluate(() => {
      window.labelProbe.state.catalog = [{id: 't2', name: 'Transit'}];
      window.labelProbe.notify('tags', filter => filter === 'id=in.(t1)&limit=1');
    });
    await browserPage.waitForFunction(() => {
      const chip = document.querySelector('ui-combobox-chip[value="t1"]');
      return chip && !chip.textContent.includes('Bistro') && chip.textContent.includes('t1');
    });

    // A failed label lookup stays visible across unrelated options reloads, then clears when t1 returns to the page.
    await browserPage.evaluate(() => {
      window.labelProbe.state.failLookup = true;
      window.labelProbe.state.catalog = [{id: 't1', name: 'Lodging'}, {id: 't2', name: 'Transit'}];
      window.labelProbe.notify('tags');
    });
    await browserPage.waitForFunction(() => !document.querySelector('#interaction-tags-error').hidden && document.querySelector('#interaction-tags-error').textContent.includes('lookup boom'));
    await browserPage.evaluate(() => {
      window.labelProbe.state.catalog = [{id: 't1', name: 'Lodging'}, {id: 't2', name: 'Transit'}, {id: 't3', name: 'Transport'}];
      window.labelProbe.notify('tags');
    });
    await browserPage.waitForFunction(() => document.querySelector('#tags').items?.length === 2);
    assert.equal(await browserPage.evaluate(() => document.querySelector('#interaction-tags-error').hidden), false);
    assert.match(await browserPage.evaluate(() => document.querySelector('#interaction-tags-error').textContent), /lookup boom/);

    // Once t1 returns to the current page, render clears the obsolete lookup error automatically.
    await browserPage.evaluate(() => {
      window.labelProbe.state.failLookup = false;
      window.labelProbe.state.catalog = [{id: 't1', name: 'Travel'}, {id: 't2', name: 'Transit'}];
      window.labelProbe.notify('tags', filter => filter.startsWith('name=ilike.'));
    });
    await browserPage.waitForFunction(() => {
      const chip = document.querySelector('ui-combobox-chip[value="t1"]');
      return document.querySelector('#interaction-tags-error').hidden && chip && chip.textContent.includes('Travel');
    });

    // If a live option leaves the page, is renamed while unselected, and is then externally selected, its cached label is revalidated.
    await browserPage.evaluate(() => {
      window.labelProbe.state.output = '[]';
      window.labelProbe.notify('draft');
    });
    await browserPage.waitForFunction(() => document.querySelectorAll('ui-combobox-chip').length === 0);
    await browserPage.evaluate(() => {
      window.labelProbe.state.catalog = [{id: 't1', name: 'Flights'}, {id: 't2', name: 'Transit'}];
      window.labelProbe.notify('tags', filter => filter.startsWith('name=ilike.'));
    });
    await browserPage.waitForFunction(() => document.querySelector('#tags').items?.length === 1);
    await browserPage.evaluate(() => {
      window.labelProbe.state.output = '["t1"]';
      window.labelProbe.notify('draft');
    });
    await browserPage.waitForFunction(() => {
      const chip = document.querySelector('ui-combobox-chip[value="t1"]');
      return chip && chip.textContent.includes('Flights');
    });
    assert.equal(pageError, undefined);
    await browserPage.evaluate(() => window.labelProbe.dispose());
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('pending remote query is not overwritten by early selection, user removal cancels lookup errors, and refused state surfaces', async () => {
  const guardPage = `<!doctype html><section class="screen" id="screen">
    <ui-combobox id="cat">
      <ui-combobox-label>Category</ui-combobox-label>
      <ui-combobox-input><input placeholder="Search categories"></ui-combobox-input>
      <ui-combobox-content hidden>
        <ui-combobox-empty>No categories</ui-combobox-empty>
        <ui-combobox-list data-live="categories"></ui-combobox-list>
      </ui-combobox-content>
    </ui-combobox>
    <input id="interaction-cat-commit">
    <input id="interaction-cat-query">
    <p id="interaction-cat-error" role="alert" hidden></p>
  </section>
  <script type="module">
    import {mountPackage} from '/runtime.js';
    const screen = document.querySelector('#screen');
    const state = {
      output: '',
      query: 'saved',
      queryReady: false,
      phase: 'ready',
      queryCommits: [],
      subscriptions: new Map(),
      catalog: [{id: 'c1', name: 'Travel'}, {id: 'c2', name: 'Meals'}],
    };
    const commitInput = screen.querySelector('#interaction-cat-commit');
    const queryInput = screen.querySelector('#interaction-cat-query');
    commitInput.addEventListener('change', () => {
      state.output = commitInput.value;
      state.subscriptions.get('draft')?.();
    });
    queryInput.addEventListener('change', () => {
      state.queryCommits.push(queryInput.value);
      state.query = queryInput.value;
      state.subscriptions.get('search')?.();
    });
    const store = {
      answer: table => {
        if (table === 'draft') return [{id: 'main', cat: state.output}];
        if (table === 'search') return state.queryReady ? [{id: 'main', q: state.query}] : undefined;
        if (table === 'interaction_cat_state') return [{id: 'main', phase: state.phase}];
        return [];
      },
      subscribe: (table, callback) => {
        state.subscriptions.set(table, callback);
        return () => state.subscriptions.delete(table);
      },
      query: async () => state.catalog,
    };
    const spec = {
      version: 1,
      kind: 'sdk-combobox',
      name: 'cat',
      element: 'cat',
      state: {table: 'interaction_cat_state', key: 'main'},
      binding: {table: 'draft', key: 'main', field: 'cat', durability: 'tab'},
      query: {table: 'search', key: 'main', field: 'q', durability: 'live'},
      options: {table: 'categories', durability: 'tab', labelField: 'name', order: 'name.asc', overflow: 'truncate'},
    };
    const dispose = mountPackage(screen, {store, signal: new AbortController().signal, callbacks: {}}, spec);
    window.guardProbe = {screen, state, dispose};
  </script>`;
  const multiCancelPage = `<!doctype html><section class="screen" id="screen">
    <ui-combobox id="tags" multiple>
      <ui-combobox-label>Tags</ui-combobox-label>
      <ui-combobox-chips><ui-combobox-input><input placeholder="Search tags"></ui-combobox-input></ui-combobox-chips>
      <ui-combobox-content hidden>
        <ui-combobox-empty>No tags</ui-combobox-empty>
        <ui-combobox-list data-live="tags"></ui-combobox-list>
      </ui-combobox-content>
    </ui-combobox>
    <input id="interaction-tags-commit">
    <p id="interaction-tags-error" role="alert" hidden></p>
  </section>
  <script type="module">
    import {mountPackage} from '/runtime.js';
    const screen = document.querySelector('#screen');
    const state = {
      output: '["t9"]',
      lookupSignal: null,
      failMode: 'abort',
      rejectLookup: null,
      phase: 'ready',
      subscriptions: new Map(),
    };
    const commitInput = screen.querySelector('#interaction-tags-commit');
    commitInput.addEventListener('change', () => {
      state.output = commitInput.value;
    });
    const store = {
      answer: table => {
        if (table === 'draft') return [{id: 'main', tag_ids: state.output}];
        if (table === 'interaction_tags_state') return [{id: 'main', phase: state.phase}];
        return [];
      },
      subscribe: (table, callback) => {
        state.subscriptions.set(table, callback);
        return () => state.subscriptions.delete(table);
      },
      query: async (_table, _order, options, signal) => {
        if (options?.filter?.startsWith('id=in.(')) {
          state.lookupSignal = signal;
          if (state.failMode === 'immediate') throw Error('lookup failed');
          return await new Promise((_resolve, reject) => {
            state.rejectLookup = reject;
            signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
          });
        }
        return [{id: 't1', label: 'Alpha'}];
      },
    };
    const spec = {
      version: 1,
      kind: 'sdk-combobox',
      name: 'tags',
      element: 'tags',
      multiple: true,
      state: {table: 'interaction_tags_state', key: 'main'},
      binding: {table: 'draft', key: 'main', field: 'tag_ids', durability: 'tab'},
      options: {table: 'tags', durability: 'tab', order: 'id.asc', overflow: 'truncate'},
    };
    const dispose = mountPackage(screen, {store, signal: new AbortController().signal, callbacks: {}}, spec);
    window.cancelProbe = {screen, state, dispose};
  </script>`;
  const server = createServer((request, response) => {
    if (serveSDKAsset(request, response)) return;
    response.writeHead(200, {'content-type': 'text/html'});
    response.end(request.url === '/cancel' ? multiCancelPage : guardPage);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const {port} = server.address();
  const browser = await chromium.launch({headless: true});
  try {
    // Part 1: pending remote query row cannot be overwritten by selecting before admission; refused state surfaces.
    const browserPage = await browser.newPage();
    let pageError;
    browserPage.on('pageerror', error => { pageError = error; });
    await browserPage.goto(`http://127.0.0.1:${port}`);
    await browserPage.waitForFunction(() => window.guardProbe?.screen.querySelector('[data-package-ready="true"]'));
    await browserPage.locator('ui-combobox-input input').click();
    await browserPage.locator('ui-combobox-item[value="c1"]').click();
    await browserPage.waitForFunction(() => window.guardProbe.state.output === 'c1');
    assert.deepEqual(await browserPage.evaluate(() => window.guardProbe.state.queryCommits), []);

    // Admit the persisted remote query; subsequent selection now resets it to ''.
    await browserPage.evaluate(() => {
      window.guardProbe.state.queryReady = true;
      window.guardProbe.state.subscriptions.get('search')?.();
    });
    await browserPage.waitForFunction(() => document.querySelector('ui-combobox-input input').value === 'saved');
    await browserPage.locator('ui-combobox-input input').click();
    await browserPage.locator('ui-combobox-item[value="c2"]').click();
    await browserPage.waitForFunction(() => window.guardProbe.state.output === 'c2' && window.guardProbe.state.query === '');
    assert.deepEqual(await browserPage.evaluate(() => window.guardProbe.state.queryCommits), ['']);

    // Refused state surfaces across options reloads until phase returns to ready.
    await browserPage.evaluate(() => {
      window.guardProbe.state.phase = 'refused';
      window.guardProbe.state.subscriptions.get('interaction_cat_state')?.();
      window.guardProbe.state.subscriptions.get('categories')?.();
    });
    await browserPage.waitForFunction(() => !document.querySelector('#interaction-cat-error').hidden && document.querySelector('#interaction-cat-error').textContent.includes('Changes could not be saved.'));
    await browserPage.evaluate(() => {
      window.guardProbe.state.phase = 'ready';
      window.guardProbe.state.subscriptions.get('interaction_cat_state')?.();
    });
    await browserPage.waitForFunction(() => document.querySelector('#interaction-cat-error').hidden);
    assert.equal(pageError, undefined);
    await browserPage.evaluate(() => window.guardProbe.dispose());

    // Part 2: removing an off-page chip aborts pending lookup without error, and clears existing lookup error even without store echo.
    const cancelPage = await browser.newPage();
    let cancelError;
    cancelPage.on('pageerror', error => { cancelError = error; });
    await cancelPage.goto(`http://127.0.0.1:${port}/cancel`);
    await cancelPage.waitForFunction(() => window.cancelProbe?.state.lookupSignal !== null);
    await cancelPage.locator('ui-combobox-chip[value="t9"] ui-combobox-chip-remove button').click();
    await cancelPage.waitForFunction(() => window.cancelProbe.state.output === '[]');
    assert.equal(await cancelPage.evaluate(() => window.cancelProbe.state.lookupSignal.aborted), true);
    assert.equal(await cancelPage.evaluate(() => document.querySelector('#interaction-tags-error').hidden), true);
    await cancelPage.evaluate(() => window.cancelProbe.dispose());

    // Re-open with an immediate lookup failure; removing the chip clears the error even without a store echo.
    await cancelPage.goto(`http://127.0.0.1:${port}/cancel`);
    await cancelPage.waitForFunction(() => window.cancelProbe?.state.rejectLookup !== null);
    await cancelPage.evaluate(() => window.cancelProbe.state.rejectLookup(Error('lookup failed')));
    await cancelPage.waitForFunction(() => !document.querySelector('#interaction-tags-error').hidden && document.querySelector('#interaction-tags-error').textContent.includes('lookup failed'));
    await cancelPage.locator('ui-combobox-chip[value="t9"] ui-combobox-chip-remove button').click();
    await cancelPage.waitForFunction(() => window.cancelProbe.state.output === '[]' && document.querySelector('#interaction-tags-error').hidden);
    assert.equal(cancelError, undefined);
    await cancelPage.evaluate(() => window.cancelProbe.dispose());
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('live multi-value combobox treats null output field as empty selection', async () => {
  const nullFieldPage = `<!doctype html><section class="screen" id="screen">
    <ui-combobox id="tags" multiple>
      <ui-combobox-label>Tags</ui-combobox-label>
      <ui-combobox-chips><ui-combobox-input><input placeholder="Search tags"></ui-combobox-input></ui-combobox-chips>
      <ui-combobox-content hidden>
        <ui-combobox-empty>No tags</ui-combobox-empty>
        <ui-combobox-list data-live="tags"></ui-combobox-list>
      </ui-combobox-content>
    </ui-combobox>
    <input id="interaction-tags-commit">
    <p id="interaction-tags-error" role="alert" hidden></p>
  </section>
  <script type="module">
    import {mountPackage} from '/runtime.js';
    const screen = document.querySelector('#screen');
    const state = { output: null, subs: new Map() };
    screen.querySelector('#interaction-tags-commit').addEventListener('change', event => {
      state.output = event.target.value;
      state.subs.get('draft')?.();
    });
    const store = {
      answer: table => table === 'draft' ? [{id: 'main', tag_ids: state.output}] : [],
      subscribe: (table, callback) => { state.subs.set(table, callback); return () => state.subs.delete(table); },
      query: async () => [{id: 't1', label: 'Alpha'}],
    };
    const dispose = mountPackage(screen, {store, signal: new AbortController().signal, callbacks: {}}, {
      version: 1, kind: 'sdk-combobox', name: 'tags', element: 'tags', multiple: true,
      binding: {table: 'draft', key: 'main', field: 'tag_ids', durability: 'live'},
      options: {table: 'tags', durability: 'tab', order: 'id.asc', limit: 40, overflow: 'truncate'},
    });
    window.nullProbe = {screen, state, dispose};
  </script>`;
  const server = createServer((request, response) => {
    if (serveSDKAsset(request, response)) return;
    response.writeHead(200, {'content-type': 'text/html'});
    response.end(nullFieldPage);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const {port} = server.address();
  const browser = await chromium.launch({headless: true});
  try {
    const browserPage = await browser.newPage();
    let pageError;
    browserPage.on('pageerror', error => { pageError = error; });
    await browserPage.goto(`http://127.0.0.1:${port}`);
    await browserPage.waitForFunction(() => window.nullProbe?.screen.querySelector('[data-package-ready="true"]'));
    assert.equal(await browserPage.locator('ui-combobox-chip').count(), 0);
    await browserPage.locator('ui-combobox-input input').click();
    await browserPage.locator('ui-combobox-item[value="t1"]').click();
    await browserPage.waitForFunction(() => window.nullProbe.state.output === '["t1"]');
    assert.equal(await browserPage.locator('ui-combobox-chip').count(), 1);
    assert.equal(pageError, undefined);
    await browserPage.evaluate(() => window.nullProbe.dispose());
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
