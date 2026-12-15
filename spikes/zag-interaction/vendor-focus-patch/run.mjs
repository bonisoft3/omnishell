import http from 'node:http';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { build } from 'esbuild';
import { chromium } from '@playwright/test';
import { patchInitialFocus, patchStoppedSend, sourceHash, vanillaSourceHash } from './patch.mjs';

const variants = ['baseline', 'focus-candidate', 'lifecycle-candidate', 'combined'];
const bundles = new Map();
for (const variant of variants) {
  let patches = 0;
  const result = await build({
    entryPoints: [new URL('./browser.js', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'browser', target: 'es2022', write: false,
    plugins: variant === 'baseline' ? [] : [{ name: 'isolated-initial-focus-candidate', setup(builder) {
      if (variant !== 'lifecycle-candidate') builder.onLoad({ filter: /\/combobox\.machine\.mjs$/ }, async ({ path }) => {
        patches++;
        return { contents: patchInitialFocus(await readFile(path, 'utf8')), loader: 'js', resolveDir: dirname(path) };
      });
      if (variant !== 'focus-candidate') builder.onLoad({ filter: /\/@zag-js\/vanilla\/dist\/machine\.mjs$/ }, async ({ path }) => {
        patches++;
        return { contents: patchStoppedSend(await readFile(path, 'utf8')), loader: 'js', resolveDir: dirname(path) };
      });
    } }],
  });
  assert.equal(patches, variant === 'baseline' ? 0 : variant === 'combined' ? 2 : 1, 'Expected candidate modules must be patched exactly once');
  bundles.set(`/${variant}.js`, result.outputFiles[0].contents);
}
const server = http.createServer((request, response) => {
  if (bundles.has(request.url)) { response.setHeader('Content-Type', 'text/javascript'); response.end(bundles.get(request.url)); return; }
  const variant = request.url.slice(1);
  if (!variants.includes(variant)) { response.writeHead(404); response.end(); return; }
  response.setHeader('Content-Type', 'text/html');
  response.end(`<!doctype html><html><body><button id="before">Before</button>
<div data-part="root"><label data-part="label">Model</label><div data-part="control"><input data-part="input"><button data-part="trigger" type="button">Choices</button></div></div>
<div data-part="positioner"><ul data-part="content" hidden></ul></div><button id="after">After</button>
<script type="module" src="/${variant}.js"></script></body></html>`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ headless: true });
const output = { environment: { node: process.version, chromium: browser.version(), platform: process.platform, architecture: process.arch, sourceHash, vanillaSourceHash }, variants: {} };
const frames = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const withPage = async (variant, run) => {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/${variant}`);
    await page.waitForFunction(() => window.probe);
    const result = await run(page, page.locator('input'));
    assert.deepEqual(errors, []);
    return result;
  } finally { await page.close(); }
};
try {
  for (const variant of variants) {
    const results = {};
    results.restartBeforeQueuedOpen = await withPage(variant, page => page.evaluate(async () => {
      document.querySelector('#before').focus(); probe.open(); probe.stop(); probe.restart();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const state = probe.read();
      return { ...state, passes: !state.machineOpen && state.focus === 'before' && state.liveRegions === 0 };
    }));
    if (process.argv.includes('--restart-only')) { output.variants[variant] = results; continue; }
    results.sameTaskFocus = await withPage(variant, page => page.evaluate(async () => {
      const input = document.querySelector('input');
      input.focus(); input.value = 'At'; input.dispatchEvent(new InputEvent('input', { bubbles: true }));
      document.querySelector('#before').focus();
      const immediate = probe.read();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const afterFrames = probe.read();
      return { immediate, afterFrames, passes: afterFrames.focus === 'before' && afterFrames.expanded === 'false' };
    }));
    results.fastKeys = {};
    for (const key of ['Tab', 'Shift+Tab']) {
      const samples = [];
      for (let index = 0; index < 20; index++) samples.push(await withPage(variant, async (page, input) => {
        await input.fill('At');
        await page.waitForFunction(() => probe.read().expanded === 'true');
        await input.press(key);
        const immediate = await page.evaluate(() => probe.read());
        await frames(page);
        const afterFrames = await page.evaluate(() => probe.read());
        return { immediate, afterFrames, passes: afterFrames.expanded === 'false' && afterFrames.focus === (key === 'Tab' ? 'after' : 'before') };
      }));
      results.fastKeys[key] = { attempts: samples.length, passed: samples.filter(sample => sample.passes).length, samples };
    }
    results.opening = {};
    for (const mode of ['input', 'trigger', 'programmatic']) results.opening[mode] = await withPage(variant, async (page, input) => {
      if (mode === 'input') await input.fill('At');
      else if (mode === 'trigger') await page.locator('[data-part=trigger]').click();
      else await page.evaluate(() => { document.querySelector('#before').focus(); probe.open(); });
      await frames(page);
      const opened = await page.evaluate(() => probe.read());
      await input.press('ArrowDown');
      const highlighted = await page.evaluate(() => {
        const state = probe.read();
        return { ...state, activeOptionRole: document.getElementById(state.activeDescendant)?.getAttribute('role') };
      });
      await input.press('Escape');
      await frames(page);
      const escaped = await page.evaluate(() => probe.read());
      return { opened, highlighted, escaped, passes: opened.expanded === 'true' && opened.focus === 'combobox:isolated:input' && opened.role === 'combobox' && opened.contentRole === 'listbox' && opened.liveRegions === 2 && highlighted.activeOptionRole === 'option' && escaped.expanded === 'false' && escaped.selections.length === 0 && escaped.liveRegions === 0 };
    });
    results.pointerSelection = await withPage(variant, async (page, input) => {
      await input.fill('At');
      await page.locator('[data-value=atlas]').click();
      await frames(page);
      const state = await page.evaluate(() => probe.read());
      return { ...state, passes: state.input === 'Atlas' && state.expanded === 'false' && JSON.stringify(state.selections) === '[["atlas"]]' };
    });
    results.disposeQueuedOpen = await withPage(variant, page => page.evaluate(async () => {
      document.querySelector('#before').focus(); probe.open(); probe.stop();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const state = probe.read();
      return { ...state, passes: state.focus === 'before' && state.liveRegions === 0 };
    }));
    results.disposeOpenBeforeFrame = await withPage(variant, page => page.evaluate(async () => {
      document.querySelector('#before').focus(); probe.open();
      await Promise.resolve();
      const beforeStop = probe.read();
      probe.stop();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const afterFrames = probe.read();
      return { beforeStop, afterFrames, passes: afterFrames.focus === 'before' && afterFrames.liveRegions === 0 };
    }));
    output.variants[variant] = results;
  }
  console.log(JSON.stringify(output, null, 2));
} finally {
  await browser.close();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
