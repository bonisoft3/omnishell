import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { build } from 'esbuild';
import { chromium, expect } from '@playwright/test';
import { patchLifetime } from '../vendor-lifetime-boundary/patch.mjs';
import { patchInitialFocus } from '../vendor-focus-patch/patch.mjs';

const bundles = new Map();
for (const variant of ['baseline', 'isolated-owned-lifetime']) {
  let patches = 0;
  const built = await build({
    entryPoints: [new URL('./browser.js', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'browser', target: 'es2022', write: false,
    plugins: variant === 'baseline' ? [] : [{ name: 'isolated-island-lifetime', setup(builder) {
      builder.onLoad({ filter: /\/@zag-js\/vanilla\/dist\/machine\.mjs$/ }, async ({ path }) => {
        patches++;
        return { contents: patchLifetime(await readFile(path, 'utf8')), loader: 'js', resolveDir: dirname(path) };
      });
      builder.onLoad({ filter: /\/combobox\.machine\.mjs$/ }, async ({ path }) => {
        patches++;
        return { contents: patchInitialFocus(await readFile(path, 'utf8')), loader: 'js', resolveDir: dirname(path) };
      });
    } }],
  });
  assert.equal(patches, variant === 'baseline' ? 0 : 2);
  bundles.set(variant, built.outputFiles[0].text);
}
const { startServer } = await import('../server.mjs');
const server = await startServer();
const browser = await chromium.launch({ headless: true });
const output = { environment: { node: process.version, chromium: browser.version(), zag: '1.49.0' }, variants: {} };
const withPage = async (variant, run) => {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.route('**/browser.bundle.js', route => route.fulfill({ contentType: 'text/javascript', body: bundles.get(variant) }));
    await page.goto(server.url);
    await page.waitForFunction(() => window.spike && window.inspectKineticOwnership);
    const result = await run(page, page.locator('[data-id=j1] input'));
    assert.deepEqual(errors, []);
    return result;
  } finally { await page.close(); }
};
const frames = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
try {
  for (const variant of bundles.keys()) {
    const result = {};
    result.kineticOwnership = await withPage(variant, page => page.evaluate(() => inspectKineticOwnership()));
    assert.deepEqual(result.kineticOwnership.beforeStop, { tick: 2, pending: 1, lifted: 1 });
    assert.equal(result.kineticOwnership.afterStop.pending, 0);
    assert.equal(result.kineticOwnership.afterStop.tick, 2);
    result.admissionAndDraft = await withPage(variant, async (page, input) => {
      await input.fill('Cir');
      await input.evaluate(node => { window.ownedInput = node; node.setSelectionRange(1, 2); });
      await page.evaluate(() => spike.update('j1', { options: spike.store.rows[0].options.map(item => ({ ...item, label: item.value === 'cirrus' ? 'Cirrus updated' : item.label })) }));
      await expect(input).toHaveValue('Cir');
      await expect(input).toBeFocused();
      const local = await input.evaluate(node => ({ retained: node === ownedInput, draft: node.value, caret: [node.selectionStart, node.selectionEnd], choice: spike.store.rows[0].choice, status: spike.store.rows[0].status, writes: spike.store.writes.length }));
      assert.deepEqual(local, { retained: true, draft: 'Cir', caret: [1, 2], choice: '', status: 'generating', writes: 0 });
      await input.press('ArrowDown');
      await expect(input).toHaveAttribute('aria-activedescendant', /:option:cirrus$/);
      await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
      assert.equal(await page.evaluate(() => spike.store.writes.length), 0);
      await input.press('Enter');
      await expect(page.locator('[data-id=j1] .choice')).toHaveText('cirrus');
      const committed = await page.evaluate(() => ({ choice: spike.store.rows[0].choice, status: spike.store.rows[0].status, writes: spike.store.writes.length }));
      assert.deepEqual(committed, { choice: 'cirrus', status: 'generating', writes: 1 });
      await input.fill('At');
      await page.evaluate(() => spike.update('j1', { choice: 'boreal' }));
      await expect(input).toHaveValue('Boreal');
      const externallyAdmitted = await page.evaluate(() => ({ choice: spike.store.rows[0].choice, writes: spike.store.writes.length }));
      await input.fill('unfinished');
      await page.reload();
      await page.waitForFunction(() => window.spike);
      await expect(page.locator('[data-id=j1] input')).toHaveValue('');
      return { local, composingEnterWrites: 0, committed, externallyAdmitted, remountedDraft: await page.locator('[data-id=j1] input').inputValue() };
    });
    result.queuedDisposal = await withPage(variant, page => page.evaluate(async () => {
      const input = document.querySelector('[data-id=j1] input');
      input.focus(); input.value = 'At'; input.dispatchEvent(new InputEvent('input', { bubbles: true }));
      spike.handle.stop(); document.querySelector('#before').focus();
      const read = () => ({ focus: document.activeElement.id, announcers: document.querySelectorAll('[data-live-announcer]').length, writes: spike.store.writes.length, subscriptions: spike.store.count() });
      const immediate = read();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const afterFrames = read();
      return { immediate, afterFrames, passes: afterFrames.focus === 'before' && afterFrames.announcers === 0 && afterFrames.writes === 0 && afterFrames.subscriptions === 0 };
    }));
    result.fastKeys = {};
    for (const key of ['Tab', 'Shift+Tab']) {
      const samples = [];
      for (let index = 0; index < 12; index++) samples.push(await withPage(variant, async (page, input) => {
        await input.fill('At');
        await expect(input).toHaveAttribute('aria-expanded', 'true');
        await input.press(key);
        await frames(page);
        const state = await input.evaluate(node => ({ expanded: node.getAttribute('aria-expanded'), focus: document.activeElement.id || document.activeElement.className, writes: spike.store.writes.length }));
        return { ...state, passes: state.expanded === 'false' && state.focus === (key === 'Tab' ? 'after' : 'before') && state.writes === 0 };
      }));
      result.fastKeys[key] = { attempts: samples.length, passed: samples.filter(sample => sample.passes).length, samples };
    }
    output.variants[variant] = result;
  }
  console.log(JSON.stringify(output, null, 2));
} finally {
  await browser.close();
  await server.close();
}
