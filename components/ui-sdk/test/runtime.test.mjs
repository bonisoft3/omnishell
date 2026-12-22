import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {serveSDKAsset} from './serve-runtime.mjs';
import {test} from 'node:test';
import {chromium} from '@playwright/test';

const page = `<!doctype html><section class="screen" id="screen"><ui-token-input id="composer"><ui-token-input-editor aria-label="Message"></ui-token-input-editor><template><ui-token-input-token data-kind="{kind}"><strong data-text="{label}"></strong><small data-text="{badge}"></small><ui-token-input-token-remove aria-label="Remove {label}"></ui-token-input-token-remove></ui-token-input-token></template><ui-trigger-menu id="mentions"><ui-trigger-menu-content><ui-trigger-menu-list></ui-trigger-menu-list></ui-trigger-menu-content></ui-trigger-menu></ui-token-input><input id="interaction-message-commit"><p id="interaction-message-error" role="alert" hidden></p></section><script type="module">import {mountPackage} from '/runtime.js'; const screen = document.querySelector('#screen'); const state = {failure: false, subscriptions: new Map(), queries: 0, queue: []}; const store = {answer: () => [{id: 'main', content: '["Hello "]'}], subscribe: (table, callback) => {state.subscriptions.set(table, callback); return () => {state.subscriptions.delete(table);}}, query: async () => {state.queries++; const queued = state.queue.shift(); if (queued) return await queued; if (state.failure) throw Error('Read unavailable'); return [{id: 'ana', label: 'Ana', badge: 'Designer'}];}}; mountPackage(screen, {store, signal: new AbortController().signal, callbacks: {filter: (item, query) => item.label.toLowerCase().startsWith(query) ? 2 : 0}, templateBinding: template => (host, row) => {host.replaceChildren(template.cloneNode(true)); host.querySelector('[data-text="{label}"]').textContent = row.label; host.querySelector('[data-text="{badge}"]').textContent = row.badge;}} , {kind: 'token-editor', name: 'message', version: 1, editor: {element: 'composer', binding: {table: 'draft', key: 'main', field: 'content'}}, mentions: {element: 'mentions', table: 'people', char: '@', type: 'person', limit: 2}}); window.runtimeProbe = {screen, state};</script>`;

test('browser runtime binds tokens, keeps authored menu data, and retries failed suggestions', async () => {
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
    await browserPage.goto(`http://127.0.0.1:${port}`);
    await browserPage.waitForFunction(() => window.runtimeProbe?.screen.querySelector('[data-package-ready="true"]'));
    const result = await browserPage.evaluate(async () => {
      const {screen, state} = window.runtimeProbe;
      const editor = screen.querySelector('#composer');
      const menu = screen.querySelector('#mentions');
      const host = document.createElement('span');
      editor.renderToken({id: 'ana', type: 'person', value: 'ana', label: 'Ana', data: {badge: 'Designer'}}, host);
      const controller = new AbortController();
      const items = await menu.triggers[0].items('an', {signal: controller.signal});
      state.failure = true;
      await menu.triggers[0].items('an', {signal: controller.signal}).catch(() => {});
      const failed = screen.querySelector('#interaction-message-error').textContent;
      state.failure = false;
      await menu.triggers[0].items('an', {signal: controller.signal});
      editor.dispatchEvent(new CustomEvent('valuechange', {bubbles: true, cancelable: true, detail: {value: ['Hi ', {id: 'ana', type: 'person', value: 'ana', label: 'Ana', data: {badge: 'Designer'}}]}}));
      await Promise.resolve();
      return {items, token: host.textContent, failed, recovered: screen.querySelector('#interaction-message-error').hidden, commit: screen.querySelector('#interaction-message-commit').value};
    });
    assert.deepEqual(result, {items: [{value: 'ana', label: 'Ana', data: {badge: 'Designer'}}], token: 'AnaDesigner', failed: 'Suggestions unavailable: Error: Read unavailable', recovered: true, commit: '["Hi ",{"id":"ana","type":"person","value":"ana","label":"Ana","data":{"badge":"Designer"}}]'});

    await browserPage.locator('ui-token-input-editor').click();
    await browserPage.keyboard.type('@a');
    await browserPage.waitForFunction(() => document.querySelectorAll('ui-trigger-menu-item').length === 1);
    await browserPage.evaluate(() => { window.runtimeProbe.state.failure = true; });
    await browserPage.keyboard.type('n');
    await browserPage.waitForFunction(() => !document.querySelector('#interaction-message-error').hidden);
    assert.deepEqual(await browserPage.evaluate(() => ({items: document.querySelectorAll('ui-trigger-menu-item').length, error: document.querySelector('#interaction-message-error').textContent})), {items: 0, error: 'Suggestions unavailable: Error: Read unavailable'});
    await browserPage.locator('ui-token-input-editor').press('ArrowDown');
    await browserPage.locator('ui-token-input-editor').press('Enter');
    assert.equal(await browserPage.locator('#composer').evaluate(el => el.value.some(part => typeof part !== 'string')), false);
    await browserPage.evaluate(() => { window.runtimeProbe.state.failure = false; });
    await browserPage.locator('ui-token-input-editor').press('Meta+A');
    await browserPage.keyboard.type('@an');
    await browserPage.waitForFunction(() => document.querySelectorAll('ui-trigger-menu-item').length === 1 && document.querySelector('#interaction-message-error').hidden);
    const staleStarted = await browserPage.evaluate(() => {
      const {state} = window.runtimeProbe;
      state.deferred = Promise.withResolvers();
      state.queue = [state.deferred.promise, [{id: 'ana', label: 'Ana', badge: 'Designer'}]];
      return state.queries;
    });
    await browserPage.locator('ui-token-input-editor').press('Meta+A');
    await browserPage.keyboard.type('@be');
    await browserPage.waitForFunction(queries => window.runtimeProbe.state.queries > queries, staleStarted);
    await browserPage.locator('ui-token-input-editor').press('Meta+A');
    await browserPage.keyboard.type('@an');
    await browserPage.waitForFunction(() => document.querySelectorAll('ui-trigger-menu-item').length === 1 && document.querySelector('ui-trigger-menu-item').textContent === 'Ana');
    await browserPage.evaluate(() => window.runtimeProbe.state.deferred.reject(Error('Stale unavailable')));
    await browserPage.waitForTimeout(250);
    assert.deepEqual(await browserPage.evaluate(() => ({items: document.querySelectorAll('ui-trigger-menu-item').length, errorHidden: document.querySelector('#interaction-message-error').hidden})), {items: 1, errorHidden: true});

    // When new matching rows arrive in the mentions table while the menu is open,
    // suggestions refresh without requiring another keystroke.
    await browserPage.evaluate(() => {
      window.runtimeProbe.state.queue = [[
        {id: 'ana', label: 'Ana', badge: 'Designer'},
        {id: 'andy', label: 'Andy', badge: 'Engineer'},
      ]];
      window.runtimeProbe.state.subscriptions.get('people')?.();
    });
    await browserPage.waitForFunction(() => document.querySelectorAll('ui-trigger-menu-item').length === 2, undefined, {timeout: 3000});
    assert.deepEqual(
      await browserPage.evaluate(() => [...document.querySelectorAll('ui-trigger-menu-item')].map(el => el.getAttribute('label'))),
      ['Ana', 'Andy'],
    );
    await browserPage.locator('ui-trigger-menu-item[value="andy"]').click();
    assert.deepEqual(
      await browserPage.evaluate(() => document.querySelector('#composer').value.filter(part => typeof part !== 'string').map(part => part.value)),
      ['andy'],
    );
    assert.equal(
      await browserPage.evaluate(() => document.querySelector('#composer').value.filter(part => typeof part === 'string').join('').includes('@')),
      false,
    );
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
