import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from '@playwright/test';
import { startServer } from './server.mjs';

const countries = value => ({
  id: 'country',
  value,
  options: [
    { value: 'atlas', label: 'Atlas' },
    { value: 'boreal', label: 'Boreal' },
    { value: 'cirrus', label: 'Cirrus' },
  ],
});

async function withPage(run) {
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(server.url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.zagSession);
    await run(page, page.locator('[data-part=input]'));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await server.close();
  }
}

test('upstream keyboard selection emits a semantic value once', async () => {
  await withPage(async (page, input) => {
    await input.fill('Cir');
    assert.equal((await page.evaluate(() => zagSession.read())).draft, 'Cir');
    assert.deepEqual(await page.evaluate(() => zagSession.outputs()), []);
    await input.press('ArrowDown');
    await input.press('ArrowDown');
    await input.press('ArrowDown');
    await input.press('Enter');
    assert.deepEqual(await page.evaluate(() => zagSession.outputs()), [{ type: 'combobox.commit', value: 'cirrus' }]);
  });
});

test('controlled admission updates Zag without echoing its own commit', async () => {
  await withPage(async (page, input) => {
    await input.fill('Cir');
    await input.press('ArrowDown');
    await input.press('ArrowDown');
    await input.press('ArrowDown');
    await input.press('Enter');
    await page.evaluate(input => zagSession.admit(input), countries('cirrus'));
    assert.equal(await input.inputValue(), 'Cirrus');
    assert.deepEqual(await page.evaluate(() => zagSession.read().selected), ['cirrus']);
    assert.deepEqual(await page.evaluate(() => zagSession.outputs()), [{ type: 'combobox.commit', value: 'cirrus' }]);
  });
});

test('IME composition blocks key commits until ordinary keyboard input resumes', async () => {
  await withPage(async (page, input) => {
    await input.fill('Bor');
    await input.dispatchEvent('compositionstart');
    await input.dispatchEvent('keydown', { key: 'ArrowDown', isComposing: true });
    await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    assert.deepEqual(await page.evaluate(() => zagSession.outputs()), []);
    await input.dispatchEvent('compositionend');
    await input.press('ArrowDown');
    await input.press('ArrowDown');
    await input.press('Enter');
    assert.deepEqual(await page.evaluate(() => zagSession.outputs()), [{ type: 'combobox.commit', value: 'boreal' }]);
  });
});

test('admission can remove a highlighted option without committing it', async () => {
  await withPage(async (page, input) => {
    await input.fill('Cir');
    await input.press('ArrowDown');
    await input.press('ArrowDown');
    await input.press('ArrowDown');
    assert.match((await page.evaluate(() => zagSession.read())).highlighted, /cirrus$/);
    await page.evaluate(() => zagSession.admit({
      id: 'country',
      value: 'atlas',
      options: [{ value: 'atlas', label: 'Atlas' }, { value: 'boreal', label: 'Boreal' }],
    }));
    assert.doesNotMatch((await page.evaluate(() => zagSession.read())).highlighted ?? '', /cirrus$/);
    await input.press('Enter');
    assert.deepEqual(await page.evaluate(() => zagSession.outputs()), []);
  });
});

test('disposal revokes late native events before they can emit a commit', async () => {
  await withPage(async (page, input) => {
    await input.fill('Cir');
    await page.evaluate(() => {
      window.retiredInput = document.querySelector('[data-part=input]');
      zagSession.dispose();
      retiredInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      retiredInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await page.waitForTimeout(50);
    assert.deepEqual(await page.evaluate(() => zagSession.outputs()), []);
  });
});

test('Zag scheduled focus survives disposal: known DOM-lifetime blocker', async () => {
  await withPage(async page => {
    const observation = await page.evaluate(async () => {
      const input = document.querySelector('[data-part=input]');
      input.focus();
      input.value = 'Cir';
      input.dispatchEvent(new InputEvent('input', { bubbles: true }));
      document.querySelector('#before').focus();
      zagSession.dispose();
      const immediate = document.activeElement.id;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return { immediate, afterFrames: document.activeElement.getAttribute('data-part') };
    });
    assert.equal(observation.immediate, 'before');
    assert.equal(observation.afterFrames, 'input');
    assert.deepEqual(await page.evaluate(() => zagSession.outputs()), []);
  });
});
