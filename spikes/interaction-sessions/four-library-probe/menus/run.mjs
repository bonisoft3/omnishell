import { chromium, expect } from '@playwright/test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { prepareMenu } from './fixture.mjs';
import { serve } from '../server.mjs';

async function check(browser, url, viewport) {
  const page = await browser.newPage({ viewport });
  page.setDefaultTimeout(3000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const root = page.locator('#candidate');
  const trigger = root.getByRole('button', { name: 'Options' });
  const action = root.getByRole('menuitem', { name: 'Toggle favorite', exact: true });
  const choice = (label) => root.getByRole('menuitemradio', { name: label });
  const readSaved = () =>
    page.evaluate(() =>
      globalThis.__prontoStore.answer('hotel').find((row) => row.id === 'casa-brisa').saved
    );
  const readCollection = () =>
    page.evaluate(() => globalThis.__prontoStore.answer('search')[0].collection);
  const checks = [];
  try {
    await page.goto(url);
    await expect(root).toHaveAttribute('data-probe-ready', 'true');
    await page.evaluate(() => {
      globalThis.writes = { action: 0, choice: 0 };
      document.addEventListener('command-toggle-saved', (e) => {
        if (e.target.id === 'menu-save') globalThis.writes.action++;
      }, true);
      document.addEventListener('change', (e) => {
        if (e.target.id === 'probe-commit') globalThis.writes.choice++;
      });
    });
    const counts = () => page.evaluate(() => globalThis.writes);
    const open = async () => {
      if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
    };
    await trigger.press('ArrowDown');
    await expect(action).toBeVisible();
    await page.evaluate(() =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    );
    await page.keyboard.press('Home');
    await expect.poll(() =>
      action.evaluate((el) =>
        el === document.activeElement ||
        document.activeElement?.getAttribute('aria-activedescendant') === el.id && !!el.id
      )
    ).toBe(true);
    await page.keyboard.press('Enter');
    await expect.poll(readSaved).toBe('true');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await open();
    await action.click();
    await expect.poll(readSaved).toBe('false');
    assert.deepEqual(await counts(), { action: 2, choice: 0 });
    checks.push('repeat action by pointer and keyboard');
    await open();
    await expect(choice('All places')).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    assert.deepEqual(await counts(), { action: 2, choice: 0 });
    checks.push('dismiss without write');
    await open();
    await choice('Saved places').click();
    await expect.poll(readCollection).toBe('saved');
    await open();
    await expect(choice('Saved places')).toBeChecked();
    await choice('Saved places').click();
    assert.deepEqual(await counts(), { action: 2, choice: 1 });
    checks.push('selection and equal-value suppression');
    await page.evaluate(() =>
      globalThis.__prontoStore.patch('search', [{ key: 'filters', changes: { collection: 'all' } }])
    );
    await open();
    await expect(choice('All places')).toBeChecked();
    await expect(choice('Saved places')).not.toBeChecked();
    assert.deepEqual(await counts(), { action: 2, choice: 1 });
    checks.push('silent external admission');
    const old = await action.elementHandle();
    await page.locator('#leave').dispatchEvent('click');
    const outside = page.locator('#outside');
    await outside.focus();
    await expect(root).not.toHaveAttribute('data-probe-ready', 'true');
    await old.evaluate((node) => node.click());
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await expect(outside).toBeFocused();
    assert.deepEqual(await counts(), { action: 2, choice: 1 });
    await page.locator('#back').click();
    await expect(root).toHaveAttribute('data-probe-ready', 'true');
    await expect(trigger).not.toHaveAttribute('aria-expanded', 'true');
    await open();
    await action.click();
    await expect.poll(readSaved).toBe('true');
    assert.deepEqual(await counts(), { action: 3, choice: 1 });
    checks.push('inactive screen and single remount dispatch');
    assert.deepEqual(errors, []);
    return { viewport, checks };
  } finally {
    await page.close();
  }
}
const dir = await mkdtemp(join(tmpdir(), 'menu-pair-'));
const browser = await chromium.launch();
try {
  const results = { chromium: browser.version(), engines: {} };
  for (const name of ['basecoat', 'vercel']) {
    const { site } = await prepareMenu(name, join(dir, name));
    const server = await serve(site);
    try {
      results.engines[name] = [];
      for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
        results.engines[name].push(await check(browser, server.url, viewport));
        console.log(name, viewport.width, 'passed');
      }
    } finally {
      await server.close();
    }
  }
  await writeFile(new URL('./results.json', import.meta.url), JSON.stringify(results, null, 2) + '\n');
} finally {
  await browser.close();
  await rm(dir, { recursive: true, force: true });
}
