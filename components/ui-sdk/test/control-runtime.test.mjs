import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {chromium} from '@playwright/test';
import {changed, markup, values} from './control-fixture.mjs';

const tag = family => ({'radio-group': 'ui-radio-group', 'segmented-control': 'ui-segmented-control', 'number-input': 'ui-number-input', 'password-input': 'ui-password-input', 'otp-input': 'ui-otp-input'}[family] ?? `ui-${family}`);
const field = family => family.replaceAll('-', '_');

const entry = await build({
  stdin: {contents: `${['checkbox', 'switch', 'toggle', 'radio', 'segmented-control', 'tabs', 'accordion', 'collapsible', 'number-input', 'slider', 'rating', 'pagination', 'input', 'textarea', 'password-input', 'otp-input', 'listbox', 'select', 'progress', 'meter'].map(component => `import '@ui-sdk/web/${component}';`).join('')} import {mountControl} from './src/controls.js'; window.mountControl = mountControl;`, resolveDir: new URL('..', import.meta.url).pathname},
  bundle: true, format: 'esm', platform: 'browser', write: false, target: 'es2022', minify: true,
});
const app = entry.outputFiles[0].text;

const page = `<!doctype html>${markup}<script type="module">import '/app.js'; const values = ${JSON.stringify(values)}; const field = family => family.replaceAll('-', '_'); const row = {id: 'main'}; for (const [family, value] of Object.entries(values)) row[field(family)] = JSON.stringify(value); const subscriptions = new Set(); const store = {answer: () => [row], subscribe: (_table, callback) => {subscriptions.add(callback); return () => subscriptions.delete(callback)}}; const controller = new AbortController(); const screen = document.querySelector('#screen'); const people = [{id: 'ana', label: 'Ana', badge: 'Writer'}, {id: 'bea', label: 'Bea', badge: 'Editor'}]; for (const live of screen.querySelectorAll('[data-live="people"]')) { const template = live.querySelector('template[data-item]'); for (const person of people) { const personRow = template.content.cloneNode(true); const item = personRow.querySelector('ui-listbox-item,ui-select-item'); item.setAttribute('value', person.id); for (const text of personRow.querySelectorAll('[data-text]')) text.textContent = person[text.dataset.text]; live.append(personRow); } } const config = family => family === 'slider' ? {min: 0, max: 10} : family === 'pagination' ? {'page-count': 3} : family === 'progress' || family === 'meter' ? {min: 0, max: 1} : {}; const stops = []; for (const family of Object.keys(values)) stops.push(window.mountControl(screen, {store, signal: controller.signal}, {family, name: family, element: family, binding: {table: 'state', key: 'main', field: field(family)}, static: config(family)})); window.probe = {screen, row, subscriptions, controller, stops};</script>`;

test('all twenty profiles mount actual SDK elements, admit JSON state, and retire lifecycle state', async () => {
  const server = createServer((request, response) => {
    response.writeHead(200, {'content-type': request.url === '/app.js' ? 'text/javascript' : 'text/html'});
    response.end(request.url === '/app.js' ? app : page);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const {port} = server.address();
  const browser = await chromium.launch({headless: true});
  try {
    const browserPage = await browser.newPage();
    let pageError;
    browserPage.on('pageerror', error => { pageError = error; });
    await browserPage.goto(`http://127.0.0.1:${port}`);
    await browserPage.waitForFunction(() => window.probe && [...document.querySelectorAll('[data-package-ready="true"]')].length === 20);
    assert.equal(pageError, undefined);
    const admitted = await browserPage.evaluate(() => ({
      accordion: document.querySelector('#accordion').value,
      slider: document.querySelector('#slider').value,
      listbox: document.querySelector('#listbox').value,
      select: document.querySelector('#select').value,
      progress: document.querySelector('#progress').value,
      meter: document.querySelector('#meter').value,
    }));
    assert.deepEqual(admitted, {accordion: ['one'], slider: 5, listbox: 'ana', select: 'ana', progress: 0.5, meter: 0.5});
    const otp = await browserPage.evaluate(async () => {
      const control = document.querySelector('#otp-input ui-otp-input-control input');
      const bridge = document.querySelector('#interaction-otp-input-commit');
      const update = value => {
        window.probe.row.otp_input = JSON.stringify(value);
        for (const callback of window.probe.subscriptions) callback();
      };
      control.value = '123456';
      control.dispatchEvent(new InputEvent('input', {bubbles: true, inputType: 'insertText', data: '123456'}));
      await Promise.resolve();
      const completed = bridge.value;
      update('123456');
      control.value = '';
      control.dispatchEvent(new InputEvent('input', {bubbles: true, inputType: 'deleteContentBackward'}));
      await Promise.resolve();
      return {completed, cleared: bridge.value};
    });
    assert.deepEqual(otp, {completed: '"123456"', cleared: '""'});
    const commits = await browserPage.evaluate(async changed => {
      const result = {};
      for (const [family, value] of Object.entries(changed)) {
        const root = document.querySelector(`#${family}`);
        const event = new CustomEvent(family === 'number-input' || family === 'slider' ? 'valuecommit' : family === 'checkbox' || family === 'switch' ? 'checkedchange' : family === 'toggle' ? 'pressedchange' : family === 'collapsible' ? 'openchange' : family === 'pagination' ? 'pagechange' : 'valuechange', {cancelable: true, detail: {value}});
        root.dispatchEvent(event);
      }
      await Promise.resolve();
      for (const family of Object.keys(changed)) result[family] = document.querySelector(`#interaction-${family}-commit`).value;
      const invalid = new CustomEvent('valuechange', {cancelable: true, detail: {value: 'missing'}});
      document.querySelector('#listbox').dispatchEvent(invalid);
      return {result, invalidPrevented: invalid.defaultPrevented};
    }, changed);
    for (const [family, value] of Object.entries(changed)) assert.equal(commits.result[family], JSON.stringify(value), family);
    assert.equal(commits.invalidPrevented, true);
    const lifecycle = await browserPage.evaluate(() => {
      const password = document.querySelector('#password-input');
      const select = document.querySelector('#select');
      password.visible = true;
      select.open = true;
      window.probe.controller.abort();
      const aborted = new AbortController();
      aborted.abort();
      window.mountControl(document.querySelector('#screen'), {store: {answer: () => { throw Error('aborted mount read'); }, subscribe: () => { throw Error('aborted mount subscribe'); }}, signal: aborted.signal}, {family: 'checkbox', name: 'aborted-checkbox', element: 'checkbox', binding: {table: 'state', key: 'main', field: 'checkbox'}});
      return {passwordVisible: password.visible, selectOpen: select.open, ready: document.querySelectorAll('[data-package-ready="true"]').length, subscriptions: window.probe.subscriptions.size};
    });
    assert.deepEqual(lifecycle, {passwordVisible: false, selectOpen: false, ready: 0, subscriptions: 0});
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
