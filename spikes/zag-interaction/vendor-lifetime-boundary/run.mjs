import http from 'node:http';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { build } from 'esbuild';
import { chromium } from '@playwright/test';
import { patchLifetime, sourceHash } from './patch.mjs';
import { patchInitialFocus } from '../vendor-focus-patch/patch.mjs';

const variants = process.argv.includes('--combined-only') ? ['tracker-plus-owned-focus'] : ['baseline', 'tracker-boundary'];
const bundles = new Map();
for (const variant of variants) {
  let patches = 0;
  const built = await build({
    stdin: { contents: "import '../vendor-focus-patch/browser.js'; import './scheduler-fixture.js';", resolveDir: new URL('.', import.meta.url).pathname, sourcefile: 'lifetime-fixture.js' },
    bundle: true, format: 'esm', platform: 'browser', target: 'es2022', write: false,
    plugins: variant === 'baseline' ? [] : [{ name: 'isolated-lifetime-boundary', setup(builder) {
      builder.onLoad({ filter: /\/@zag-js\/vanilla\/dist\/machine\.mjs$/ }, async ({ path }) => {
        patches++;
        return { contents: patchLifetime(await readFile(path, 'utf8')), loader: 'js', resolveDir: dirname(path) };
      });
      if (variant === 'tracker-plus-owned-focus') builder.onLoad({ filter: /\/combobox\.machine\.mjs$/ }, async ({ path }) => {
        patches++;
        return { contents: patchInitialFocus(await readFile(path, 'utf8')), loader: 'js', resolveDir: dirname(path) };
      });
    } }],
  });
  assert.equal(patches, variant === 'baseline' ? 0 : variant === 'tracker-plus-owned-focus' ? 2 : 1);
  bundles.set(`/${variant}.js`, built.outputFiles[0].contents);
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
const output = { environment: { node: process.version, chromium: browser.version(), platform: process.platform, architecture: process.arch, sourceHash }, variants: {} };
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
    const result = { schedulerChecks: await withPage(variant, page => page.evaluate(() => checkScheduler())) };
    if (process.argv.includes('--scheduler-only')) { output.variants[variant] = result; continue; }
    for (const mode of ['queued-open-stop', 'queued-open-stop-restart', 'queued-input-stop', 'entered-open-stop', 'new-open-after-restart']) {
      result[mode] = await withPage(variant, page => page.evaluate(async mode => {
        document.querySelector('#before').focus();
        if (mode === 'queued-input-stop') {
          const input = document.querySelector('input');
          input.focus(); input.value = 'At'; input.dispatchEvent(new InputEvent('input', { bubbles: true }));
        } else probe.open();
        if (mode === 'entered-open-stop') await Promise.resolve();
        probe.stop();
        document.querySelector('#before').focus();
        if (mode === 'queued-open-stop-restart' || mode === 'new-open-after-restart') probe.restart();
        if (mode === 'new-open-after-restart') {
          await Promise.resolve();
          probe.open();
        }
        const immediate = probe.read();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const afterFrames = probe.read();
        const passes = mode === 'new-open-after-restart'
          ? afterFrames.machineOpen && afterFrames.focus === 'combobox:isolated:input' && afterFrames.liveRegions === 2
          : afterFrames.focus === 'before' && afterFrames.liveRegions === 0 && (mode === 'entered-open-stop' || !afterFrames.machineOpen);
        return { immediate, afterFrames, passes };
      }, mode));
    }
    result.fastKeys = {};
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
      result.fastKeys[key] = { attempts: samples.length, passed: samples.filter(sample => sample.passes).length, samples };
    }
    output.variants[variant] = result;
  }
  console.log(JSON.stringify(output, null, 2));
} finally {
  await browser.close();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
