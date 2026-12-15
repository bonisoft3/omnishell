import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {chromium} from '@playwright/test';
import {build} from 'esbuild';
import * as cssTree from 'css-tree';
import {scopedStylesheet} from '../src/stylesheet.js';

const upstream = await readFile(new URL('../node_modules/@ui-sdk/web/browser/web.css', import.meta.url), 'utf8');
const stylesheet = await scopedStylesheet(upstream);

test('build lowers nesting, scopes the pinned stylesheet, and rejects a changed token rule', async () => {
  assert.match(stylesheet, /@layer ui-sdk\{@scope \(\[data-ui-sdk-style\]\)\{/);
  assert.match(stylesheet, /@scope \(\[data-ui-sdk-style\]\)\{:scope\{/);
  assert.doesNotMatch(stylesheet, /^\s*&/m);
  await assert.rejects(scopedStylesheet(upstream.replace(':where(:root, :host)', ':root')), /token selector/);
  assert.match(stylesheet, /:is\(ui-calendar,ui-date-picker-content\):where\(:scope\)>div:has\(>ui-calendar-previous\)/);
  assert.match(stylesheet, /:is\(ui-calendar,ui-date-picker-content\):where\(:scope\) :is\(ui-calendar-previous,ui-calendar-next\)>button:not\(:empty\)::before/);
  assert.doesNotThrow(() => cssTree.parse(stylesheet, {
    positions: true,
    parseCustomProperty: true,
    onParseError: error => { throw error; },
  }));
});

test('root qualifiers preserve compound selectors and skip keyframes', async () => {
  const fixture = upstream.replace(/\n}\s*$/, `
  .compound > .leaf, .single:hover::before { color: red; }
  @keyframes pulse { from { opacity: 0; } to { opacity: 1; } }
}`);
  const css = await scopedStylesheet(fixture);
  assert.match(css, /\.compound:where\(:scope\)>\.leaf/);
  assert.match(css, /\.single:hover:where\(:scope\)::before/);
  assert.doesNotMatch(css, /from:where\(:scope\)|to:where\(:scope\)/);
});

test('browser stylesheet styles opted SDK roots, descendants, and tokens without affecting outside controls', async () => {
  const controls = (await build({
    stdin: {
      contents: `import '@ui-sdk/web/checkbox'; import '@ui-sdk/web/switch';`,
      resolveDir: new URL('..', import.meta.url).pathname,
    },
    bundle: true,
    format: 'esm',
    write: false,
  })).outputFiles[0].text;
  const document = `<!doctype html>
    <link rel="stylesheet" href="/runtime.css">
    <ui-checkbox id="outside"><ui-checkbox-indicator>✓</ui-checkbox-indicator></ui-checkbox>
    <section data-ui-sdk-style id="root-checkbox">
      <ui-checkbox default-checked id="checkbox"><ui-checkbox-indicator>✓</ui-checkbox-indicator></ui-checkbox>
    </section>
    <ui-switch data-ui-sdk-style id="root-switch"><ui-switch-thumb></ui-switch-thumb></ui-switch>
    <section data-ui-sdk-style id="default">
      <button data-slot="button">Inside <span>default</span></button>
      <div data-slot="dialog-content" hidden>Hidden dialog</div>
    </section>
    <section data-ui-sdk-style id="theme" style="--ui-spacing: 10px; --ui-primary: rgb(1, 2, 3); --ui-primary-foreground: rgb(250, 251, 252)">
      <button data-slot="button" data-variant="solid">Themed</button>
    </section>
    <script type="module" src="/controls.js"></script>`;
  const server = createServer((request, response) => {
    response.writeHead(200, {'content-type': request.url === '/runtime.css' ? 'text/css' : request.url === '/controls.js' ? 'text/javascript' : 'text/html'});
    response.end(request.url === '/runtime.css' ? stylesheet : request.url === '/controls.js' ? controls : document);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const {port} = server.address();
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}`);
    await page.waitForFunction(() => customElements.get('ui-checkbox') && customElements.get('ui-switch'));
    const styles = await page.evaluate(() => {
      const css = element => getComputedStyle(element);
      const outside = css(document.querySelector('#outside'));
      const checkbox = css(document.querySelector('#checkbox'));
      const checkboxIndicator = css(document.querySelector('#checkbox ui-checkbox-indicator'));
      const rootSwitch = css(document.querySelector('#root-switch'));
      const button = css(document.querySelector('#default button'));
      const hidden = css(document.querySelector('#default [data-slot="dialog-content"]'));
      const root = css(document.querySelector('#default'));
      const themed = css(document.querySelector('#theme button'));
      return {
        outside: {display: outside.display, width: outside.width, height: outside.height},
        rootCheckbox: {display: checkbox.display, width: checkbox.width, height: checkbox.height, indicator: checkboxIndicator.display},
        rootSwitch: {display: rootSwitch.display, width: rootSwitch.width, height: rootSwitch.height},
        inside: {display: button.display, alignItems: button.alignItems, gap: button.gap, height: button.height},
        hidden: hidden.display,
        token: root.getPropertyValue('--ui-spacing').trim(),
        theme: {gap: themed.gap, height: themed.height, background: themed.backgroundColor, color: themed.color},
      };
    });
    assert.deepEqual(styles.outside, {display: 'inline', width: 'auto', height: 'auto'});
    assert.deepEqual(styles.rootCheckbox, {display: 'inline-flex', width: '16px', height: '16px', indicator: 'flex'});
    assert.deepEqual(styles.rootSwitch, {display: 'inline-flex', width: '32px', height: '18px'});
    assert.deepEqual(styles.inside, {display: 'inline-flex', alignItems: 'center', gap: '6px', height: '32px'});
    assert.equal(styles.hidden, 'none');
    assert.equal(styles.token, '0.25rem');
    assert.deepEqual(styles.theme, {gap: '15px', height: '80px', background: 'rgb(1, 2, 3)', color: 'rgb(250, 251, 252)'});
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
