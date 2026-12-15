import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { lifecycleCandidate } from './lifecycle/patch.mjs';
import { chromium, expect } from '@playwright/test';

const candidate = process.argv.includes('--lifecycle-candidate');
const strictEffects = process.argv.includes('--strict-effects');
const patches = lifecycleCandidate();
const settings = { plugins: candidate ? [patches.plugin] : [], bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, write: false, define: { 'process.env.NODE_ENV': strictEffects ? '"development"' : '"production"', ISLAND_STRICT_EFFECTS: String(strictEffects) } };
const full = await build({ ...settings, entryPoints: ['browser.js'] });
const component = await build({ ...settings, entryPoints: ['component.jsx'] });
if (candidate) assert.equal(patches.applied.length, 6);
await writeFile('browser.bundle.js', full.outputFiles[0].contents);
const { startServer, ssrHtml } = await import('./server.mjs');
const server = await startServer(), browser = await chromium.launch({ headless: true });
const results = { variant: candidate ? 'isolated-lifecycle-candidate' : 'baseline', strictEffects, patches: candidate ? patches.applied : [], environment: { node: process.version, chromium: browser.version(), react: '19.3.1', reactAriaComponents: '1.22.1' },
  bundle: { component: component.outputFiles[0].contents.length, componentGzip: gzipSync(component.outputFiles[0].contents).length, full: full.outputFiles[0].contents.length, fullGzip: gzipSync(full.outputFiles[0].contents).length },
  ssrContainsInput: ssrHtml.includes('<input'), checks: {} };
const frames = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
async function withPage(run) {
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.addInitScript(() => {
      const add = EventTarget.prototype.addEventListener, remove = EventTarget.prototype.removeEventListener;
      const listeners = [];
      EventTarget.prototype.addEventListener = function(type, listener, options) {
        if ((this === document || this === window) && !listeners.some(item => item.target === this && item.type === type && item.listener === listener && item.capture === Boolean(typeof options === 'boolean' ? options : options?.capture))) {
          listeners.push({ target: this, type, listener, capture: Boolean(typeof options === 'boolean' ? options : options?.capture) });
        }
        return add.call(this, type, listener, options);
      };
      EventTarget.prototype.removeEventListener = function(type, listener, options) {
        const index = listeners.findIndex(item => item.target === this && item.type === type && item.listener === listener && item.capture === Boolean(typeof options === 'boolean' ? options : options?.capture));
        if (index >= 0) listeners.splice(index, 1);
        return remove.call(this, type, listener, options);
      };
      window.listenerSnapshot = () => listeners.reduce((out, item) => {
        const key = `${item.target === document ? 'document' : 'window'}:${item.type}`;
        out[key] = (out[key] ?? 0) + 1; return out;
      }, {});
    });
    await page.goto(server.url);
    await page.waitForFunction(() => window.spike, undefined, { timeout: 10000 });
    const input = page.locator('[data-id=j1] input');
    await expect(input).toBeVisible();
    const data = await run(page, input);
    assert.deepEqual(errors, []);
    return { passes: true, ...data };
  } catch (error) { return { passes: false, error: error.message, pageErrors: errors }; }
  finally { await page.close(); }
}
try {
  results.checks.admissionAndDraft = await withPage(async (page, input) => {
    assert.equal(await page.evaluate(() => Object.isFrozen(Object.prototype) && spike.retainedHosts), true);
    await input.fill('Cir');
    await input.evaluate(node => { window.ownedInput = node; node.setSelectionRange(1, 2); });
    await page.evaluate(() => spike.update('j1', { options: spike.store.rows[0].options.map(item => ({ ...item, label: item.value === 'cirrus' ? 'Cirrus updated' : item.label })) }));
    const local = await input.evaluate(node => ({ retained: node === ownedInput, draft: node.value, caret: [node.selectionStart, node.selectionEnd], focused: node === document.activeElement, writes: spike.store.writes.length, choice: spike.store.rows[0].choice, status: spike.store.rows[0].status }));
    assert.deepEqual(local, { retained: true, draft: 'Cir', caret: [1, 2], focused: true, writes: 0, choice: '', status: 'generating' });
    await input.press('ArrowDown');
    assert.equal(await page.evaluate(() => spike.store.writes.length), 0);
    await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    await frames(page);
    const composingWrites = await page.evaluate(() => spike.store.writes.length);
    assert.equal(composingWrites, 0);
    await input.press('Enter');
    await expect(page.locator('[data-id=j1] .choice')).toHaveText('cirrus');
    assert.equal(await page.evaluate(() => spike.store.writes.length), 1);
    await input.fill('At');
    await page.evaluate(() => spike.update('j1', { choice: 'boreal' }));
    await expect(input).toHaveValue('Boreal');
    assert.equal(await page.evaluate(() => spike.store.writes.length), 1);
    await input.fill('unfinished');
    await page.reload(); await page.waitForFunction(() => window.spike);
    await expect(page.locator('[data-id=j1] input')).toHaveValue('');
    return { local, composingWrites, finalChoice: 'boreal', finalWrites: 1, remountedDraft: '' };
  });
  results.checks.queuedDisposal = await withPage(async (page, input) => {
    const initialListeners = await page.evaluate(() => listenerSnapshot());
    return await page.evaluate(async initialListeners => {
      const input = document.querySelector('[data-id=j1] input');
      input.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, 'At'); input.dispatchEvent(new InputEvent('input', { bubbles: true }));
      const openListeners = listenerSnapshot();
      spike.handle.stop(); document.querySelector('#before').focus();
      const read = () => ({ focus: document.activeElement.id, liveRegions: document.querySelectorAll('[aria-live]').length, popovers: document.querySelectorAll('.react-aria-Popover').length, writes: spike.store.writes.length, subscriptions: spike.store.count(), listeners: listenerSnapshot() });
      const immediate = read();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const afterFrames = read();
      return { initialListeners, openListeners, immediate, afterFrames, passes: afterFrames.focus === 'before' && afterFrames.popovers === 0 && afterFrames.writes === 0 && afterFrames.subscriptions === 0 };
    }, initialListeners);
  });
  results.checks.openDisposal = await withPage(async (page, input) => {
    const initialListeners = await page.evaluate(() => listenerSnapshot());
    await input.fill('At'); await expect(input).toHaveAttribute('aria-expanded', 'true');
    return await page.evaluate(async initialListeners => {
      const read = () => ({ focus: document.activeElement.id, liveRegions: document.querySelectorAll('[aria-live]').length, announcements: [...document.querySelectorAll('[aria-live]')].map(node => node.textContent), popovers: document.querySelectorAll('.react-aria-Popover').length, writes: spike.store.writes.length, subscriptions: spike.store.count(), listeners: listenerSnapshot() });
      const open = read();
      spike.handle.stop(); document.querySelector('#before').focus();
      const immediate = read();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const afterFrames = read();
      await new Promise(resolve => setTimeout(resolve, 150));
      const afterAnnouncementDelay = read();
      return { initialListeners, open, immediate, afterFrames, afterAnnouncementDelay,
        passes: afterFrames.focus === 'before' && afterFrames.popovers === 0 && afterFrames.writes === 0 && afterFrames.subscriptions === 0,
        allLiveRegionsReleased: afterAnnouncementDelay.liveRegions === 0 };
    }, initialListeners);
  });
  results.checks.sameTaskFocusTransfer = await withPage(async page => page.evaluate(async () => {
    const input = document.querySelector('[data-id=j1] input');
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'At');
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    document.querySelector('#before').focus();
    const read = () => ({ focus: document.activeElement.id, expanded: input.getAttribute('aria-expanded'), writes: spike.store.writes.length });
    const immediate = read();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const afterFrames = read();
    return { immediate, afterFrames, passes: afterFrames.focus === 'before' && afterFrames.expanded === 'false' && afterFrames.writes === 0 };
  }));
  for (const deliveredBeforeRemoval of [false, true]) {
  results.checks[deliveredBeforeRemoval ? 'multiInstanceDelivered' : 'multiInstancePending'] = await withPage(async (page, input) => {
    await page.evaluate(() => spike.update('j2', {options: [{value: 'boreal', label: 'Boreal'}, {value: 'bison', label: 'Bison'}]}));
    await input.fill('At'); await expect(input).toHaveAttribute('aria-expanded', 'true');
    if (deliveredBeforeRemoval) await page.waitForTimeout(130);
    const beforeRemoval = await page.evaluate(() => [...document.querySelectorAll('[aria-live]')].map(node => node.textContent));
    await page.evaluate(async () => { window.removedInput = document.querySelector('[data-id=j1] input'); await spike.remove('j1'); });
    const second = page.locator('[data-id=j2] input');
    await second.fill('B'); await expect(second).toHaveAttribute('aria-expanded', 'true');
    await page.waitForTimeout(150);
    const announcements = await page.evaluate(() => [...document.querySelectorAll('[aria-live]')].map(node => node.textContent));
    const obsolete = announcements.some(text => text.includes('1 option available.'));
    const survivor = announcements.some(text => text.includes('2 options available.'));
    await page.evaluate(() => {
      removedInput.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
    });
    assert.equal(await page.evaluate(() => spike.store.writes.length), 0);
    await second.press('ArrowDown'); await second.press('Enter');
    await expect(page.locator('[data-id=j2] .choice')).toHaveText('boreal');
    const writes = await page.evaluate(() => spike.store.writes);
    assert.equal(writes.length, 1); assert.equal(writes[0].key, 'j2');
    return {beforeRemoval, announcements, obsolete, survivor, writes, passes: !obsolete && survivor};
  });
  }
  results.checks.fastKeys = {};
  for (const key of ['Tab', 'Shift+Tab']) {
    const samples = [];
    for (let index = 0; index < 12; index++) samples.push(await withPage(async (page, input) => {
      await input.fill('At'); await expect(input).toHaveAttribute('aria-expanded', 'true');
      await input.press(key); await frames(page);
      const state = await input.evaluate(node => ({ expanded: node.getAttribute('aria-expanded'), focusedInput: document.activeElement === node, focus: document.activeElement.id || document.activeElement.className, writes: spike.store.writes.length }));
      return { ...state, passes: state.expanded === 'false' && !state.focusedInput && state.focus === (key === 'Tab' ? 'after' : 'before') && state.writes === 0 };
    }));
    results.checks.fastKeys[key] = { attempts: samples.length, passed: samples.filter(sample => sample.passes).length, samples };
  }
} finally {
  await browser.close(); await server.close();
  const failed = Object.entries(results.checks).filter(([name, value]) => name !== 'fastKeys' && !value.passes).map(([name]) => name);
  for (const [key, value] of Object.entries(results.checks.fastKeys ?? {})) if (value.passed !== value.attempts) failed.push(`fastKeys.${key}`);
  if (results.checks.openDisposal?.afterAnnouncementDelay.announcements.some(Boolean)) failed.push('openDisposal.obsoleteAnnouncements');
  results.qualification = { passed: failed.length === 0, failed };
  await writeFile(strictEffects ? 'lifecycle/results-strict.json' : candidate ? 'lifecycle/results-candidate.json' : 'results.json', JSON.stringify(results, null, 2) + '\n');
  if (process.argv.includes('--assert') && failed.length) process.exitCode = 1;
  console.log(JSON.stringify(results, null, 2));
}
