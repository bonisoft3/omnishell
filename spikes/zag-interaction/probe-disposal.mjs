import { startServer } from './server.mjs';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';

const server = await startServer();
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(server.url);
  await page.waitForFunction(() => window.spike);
  const result = await page.evaluate(async () => {
    const input = document.querySelector('[data-id=j1] input');
    const before = document.querySelector('#before');
    const read = () => ({
      focus: document.activeElement.id,
      expanded: input.getAttribute('aria-expanded'),
      announcers: document.querySelectorAll('[data-live-announcer]').length,
      subscriptions: spike.store.count(),
      writes: spike.store.writes.length,
    });
    input.focus();
    input.value = 'At';
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    spike.handle.stop();
    before.focus();
    const immediate = read();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return { immediate, afterFrames: read() };
  });
  console.log(JSON.stringify({ ...result, errors }));
  if (process.argv.includes('--assert')) {
    assert.deepEqual(errors, []);
    assert.deepEqual(result.afterFrames, {
      focus: 'before', expanded: 'false', announcers: 0, subscriptions: 0, writes: 0,
    });
  }
} finally {
  await browser.close();
  await server.close();
}
