import assert from 'node:assert/strict';
import { startServer, ssrHtml } from './server.mjs';
import { chromium } from '@playwright/test';

const server = await startServer();
const browser = await chromium.launch({ headless: true });
const result = { environment: { node: process.version, chromium: browser.version(), zag: '1.49.0', react: '19.3.1' }, ssr: { inputPresent: ssrHtml.includes('data-part="input"') }, cases: {} };
const frames = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const withPage = async run => {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(server.url);
    await page.waitForFunction(() => window.spike?.interaction.read('j1').ready && document.querySelector('[data-id=j1] input'));
    const outcome = await run(page, page.locator('[data-id=j1] input'));
    return { ...outcome, errors, passes: outcome.passes && errors.length === 0 };
  } finally { await page.close(); }
};
try {
  result.cases.admission = await withPage(async (page, input) => {
    await input.fill('Cir');
    await input.evaluate(node => { window.retainedInput = node; node.setSelectionRange(1, 2); });
    await page.evaluate(() => spike.update('j1', { options: spike.store.rows[0].options.map(item => ({ ...item, label: item.value === 'cirrus' ? 'Cirrus updated' : item.label })) }));
    await frames(page);
    const draft = await input.evaluate(node => ({ value: node.value, caret: [node.selectionStart, node.selectionEnd], retained: node === retainedInput, focused: node === document.activeElement, choice: spike.store.rows[0].choice, writes: spike.store.writes.length, status: spike.store.rows[0].status }));
    await input.press('ArrowDown');
    await frames(page);
    const highlighted = await input.getAttribute('aria-activedescendant');
    await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    await frames(page);
    const composingWrites = await page.evaluate(() => spike.store.writes.length);
    await input.press('Enter');
    await frames(page);
    const selected = await input.evaluate(node => ({ label: node.value, choice: spike.store.rows[0].choice, writes: spike.store.writes.length, status: spike.store.rows[0].status }));
    await input.fill('Cir');
    await page.evaluate(() => spike.update('j1', { choice: 'boreal' }));
    await frames(page);
    const external = await input.evaluate(node => ({ label: node.value, focused: node === document.activeElement, choice: spike.store.rows[0].choice, writes: spike.store.writes.length }));
    return { draft, highlighted, composingWrites, selected, external, frozen: await page.evaluate(() => Object.isFrozen(Object.prototype)), passes: draft.value === 'Cir' && JSON.stringify(draft.caret) === '[1,2]' && draft.retained && draft.focused && draft.choice === '' && draft.writes === 0 && draft.status === 'generating' && !!highlighted && composingWrites === 0 && selected.choice === 'cirrus' && selected.label === 'Cirrus updated' && selected.writes === 1 && selected.status === 'generating' && external.choice === 'boreal' && external.label === 'Boreal' && external.writes === 1 };
  });
  for (const mode of ['queued-input', 'queued-open', 'entered-open']) result.cases[`unmount-${mode}`] = await withPage(page => page.evaluate(async mode => {
    const input = document.querySelector('[data-id=j1] input');
    const before = document.querySelector('#before');
    if (mode === 'queued-input') {
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'At');
      input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    } else spike.interaction.open('j1');
    if (mode === 'entered-open') await Promise.resolve();
    const beforeUnmount = { ...spike.interaction.read('j1'), announcers: document.querySelectorAll('[data-live-announcer]').length };
    spike.handle.stop(); before.focus();
    const read = () => ({ focused: document.activeElement.id, inputConnected: input.isConnected, inputs: document.querySelectorAll('[data-part=input]').length, announcers: document.querySelectorAll('[data-live-announcer]').length, writes: spike.store.writes.length, subscriptions: spike.store.count() });
    const immediate = read();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const afterFrames = read();
    return { beforeUnmount, immediate, afterFrames, passes: afterFrames.focused === 'before' && !afterFrames.inputConnected && afterFrames.inputs === 0 && afterFrames.announcers === 0 && afterFrames.writes === 0 && afterFrames.subscriptions === 0 && (mode !== 'entered-open' || beforeUnmount.open) };
  }, mode));
  result.cases.delayedAnnouncementAfterUnmount = await withPage(async (page, input) => {
    await input.fill('At');
    await page.waitForFunction(() => document.querySelector('[data-id=j1] input').getAttribute('aria-expanded') === 'true');
    const beforeUnmount = await page.evaluate(() => ({ announcers: document.querySelectorAll('[data-live-announcer]').length }));
    await page.evaluate(() => { spike.handle.stop(); document.querySelector('#before').focus(); });
    const read = () => page.evaluate(() => ({ focus: document.activeElement.id, announcers: document.querySelectorAll('[data-live-announcer]').length, liveRegions: [...document.querySelectorAll('[aria-live]')].map(node => ({ text: node.textContent, politeness: node.getAttribute('aria-live') })), writes: spike.store.writes.length, inputs: document.querySelectorAll('[data-part=input]').length }));
    const immediate = await read();
    await frames(page);
    const afterFrames = await read();
    await page.waitForTimeout(1100);
    const afterAnnouncementDeadline = await read();
    return { beforeUnmount, immediate, afterFrames, afterAnnouncementDeadline, passes: [immediate, afterFrames, afterAnnouncementDeadline].every(state => state.focus === 'before' && state.announcers === 0 && state.liveRegions.length === 0 && state.inputs === 0 && state.writes === 0) };
  });
  result.cases.sameTaskFocus = await withPage(page => page.evaluate(async () => {
    const input = document.querySelector('[data-id=j1] input');
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'At');
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    document.querySelector('#before').focus();
    const immediate = { focus: document.activeElement.id, open: input.getAttribute('aria-expanded') };
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const afterFrames = { focus: document.activeElement.id, open: input.getAttribute('aria-expanded'), writes: spike.store.writes.length };
    return { immediate, afterFrames, passes: afterFrames.focus === 'before' && afterFrames.open === 'false' && afterFrames.writes === 0 };
  }));
  result.cases.recreateRow = await withPage(async page => {
    const outcome = await page.evaluate(async () => {
      const oldId = document.querySelector('[data-id=j1] input').id;
      const row = structuredClone(spike.store.rows[0]);
      spike.interaction.open('j1');
      await Promise.resolve();
      await spike.remove('j1');
      spike.store.rows.push(row); await spike.store.wake(); await spike.handle.settle();
      document.querySelector('#before').focus();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const input = document.querySelector('[data-id=j1] input');
      return { oldId, newId: input?.id, focused: document.activeElement.id, announcers: document.querySelectorAll('[data-live-announcer]').length, writes: spike.store.writes.length };
    });
    return { ...outcome, passes: !!outcome.newId && outcome.oldId !== outcome.newId && outcome.focused === 'before' && outcome.announcers === 0 && outcome.writes === 0 };
  });
  result.cases.forms = await withPage(async (page, input) => {
    await page.evaluate(() => { window.submits = 0; document.querySelector('[data-id=j1] form').addEventListener('submit', event => { event.preventDefault(); submits++; }); });
    await input.fill('At'); await input.press('ArrowDown'); await input.press('Enter'); await frames(page);
    const afterSelection = await page.evaluate(() => ({ submits, writes: spike.store.writes.length }));
    await page.locator('[data-id=j1] .after').click();
    const afterButton = await page.evaluate(() => submits);
    return { afterSelection, afterButton, passes: afterSelection.submits === 0 && afterSelection.writes === 1 && afterButton === 1 };
  });
  result.fastKeys = {};
  for (const key of ['Tab', 'Shift+Tab']) {
    const samples = [];
    for (let index = 0; index < 12; index++) samples.push(await withPage(async (page, input) => {
      await input.fill('At');
      await page.waitForFunction(() => document.querySelector('[data-id=j1] input').getAttribute('aria-expanded') === 'true');
      await input.press(key); await frames(page);
      const observed = await input.evaluate(node => ({ open: node.getAttribute('aria-expanded'), focused: document.activeElement.id || document.activeElement.className, writes: spike.store.writes.length }));
      return { ...observed, passes: observed.open === 'false' && observed.focused === (key === 'Tab' ? 'after' : 'before') && observed.writes === 0 };
    }));
    result.fastKeys[key] = { attempts: samples.length, passed: samples.filter(sample => sample.passes).length, samples };
  }
  console.log(JSON.stringify(result, null, 2));
  if (process.argv.includes('--assert')) {
    assert.equal(result.ssr.inputPresent, false);
    for (const [name, item] of Object.entries(result.cases)) assert.equal(item.passes, true, name);
    for (const [key, samples] of Object.entries(result.fastKeys)) assert.equal(samples.passed, samples.attempts, key);
  }
} finally { await browser.close(); await server.close(); }
