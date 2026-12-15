import http from 'node:http';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from '@playwright/test';

const built = await build({ entryPoints: [new URL('./isolated-zag-browser.js', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'browser', target: 'es2022', write: false });
const html = `<!doctype html><html><body>
<button id="before">Before</button>
<div data-part="root"><label data-part="label">Model</label><div data-part="control"><input data-part="input"><button data-part="trigger" type="button">Choices</button></div></div>
<div data-part="positioner"><ul data-part="content" hidden></ul></div>
<button id="after">After</button><script type="module" src="/browser.js"></script>
</body></html>`;
const server = http.createServer((request, response) => {
  if (request.url !== '/' && request.url !== '/browser.js') { response.writeHead(404); response.end(); return; }
  response.setHeader('Content-Type', request.url === '/' ? 'text/html' : 'text/javascript');
  response.end(request.url === '/' ? html : built.outputFiles[0].contents);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ headless: true });
const observations = { environment: { node: process.version, platform: process.platform, architecture: process.arch, chromium: browser.version(), combobox: '1.49.0', vanilla: '1.49.0' } };
const withPage = async run => {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => window.probe);
    const result = await run(page, page.locator('input'));
    assert.deepEqual(errors, []);
    await page.evaluate(() => probe.stop());
    return result;
  } finally { await page.close(); }
};
const frames = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const catalogue = [{ value: 'atlas', label: 'Atlas' }, { value: 'boreal', label: 'Boreal updated' }, { value: 'cirrus', label: 'Cirrus' }];
try {
  observations.sameTaskFocus = await withPage(page => page.evaluate(async () => {
    const input = document.querySelector('input');
    input.focus();
    input.value = 'At';
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    document.querySelector('#before').focus();
    const immediate = probe.read();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return { immediate, afterFrames: probe.read() };
  }));
  observations.fastKeys = {};
  for (const key of ['Tab', 'Shift+Tab']) {
    const results = [];
    for (let attempt = 0; attempt < 20; attempt++) results.push(await withPage(async (page, input) => {
      await input.fill('At');
      await page.waitForFunction(() => probe.read().expanded === 'true');
      await input.press(key);
      const immediate = await page.evaluate(() => probe.read());
      await frames(page);
      return { immediate, afterFrames: await page.evaluate(() => probe.read()) };
    }));
    const outcomes = [];
    for (const result of results) {
      const match = outcomes.find(outcome => JSON.stringify(outcome.result) === JSON.stringify(result));
      if (match) match.count++;
      else outcomes.push({ count: 1, result });
    }
    observations.fastKeys[key] = { attempts: results.length, outcomes };
  }
  observations.labels = {};
  for (const mode of ['all-options', 'filtered-restore-after-blur', 'filtered-restore-before-blur', 'filtered-restore-and-sync-after-blur']) {
    observations.labels[mode] = await withPage(async (page, input) => {
      await input.fill('Cir');
      await page.waitForFunction(() => probe.read().expanded === 'true');
      await page.evaluate(items => probe.setItems(items), mode === 'all-options' ? catalogue : catalogue.filter(item => item.value === 'cirrus'));
      await frames(page);
      const focused = await page.evaluate(() => probe.read());
      if (mode === 'filtered-restore-before-blur') await page.evaluate(items => probe.setItems(items), catalogue);
      await page.locator('#before').focus();
      await frames(page);
      const blurred = await page.evaluate(() => probe.read());
      if (mode !== 'all-options' && mode !== 'filtered-restore-before-blur') await page.evaluate(items => probe.setItems(items), catalogue);
      if (mode === 'filtered-restore-and-sync-after-blur') await page.evaluate(() => probe.syncSelectedItems());
      await frames(page);
      return { focused, blurred, restored: await page.evaluate(() => probe.read()) };
    });
  }
  console.log(JSON.stringify(observations, null, 2));
} finally {
  await browser.close();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
