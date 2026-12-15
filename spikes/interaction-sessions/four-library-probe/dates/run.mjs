import { chromium, expect } from '@playwright/test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { markup, prepareDate } from './fixture.mjs';
import { serve } from '../server.mjs';

const browser = await chromium.launch(), dir = await mkdtemp(join(tmpdir(), 'date-pair-'));
const results = { chromium: browser.version(), engines: {} };
try {
  for (const name of ['vercel', 'basecoat']) {
    const { site, product } = await prepareDate(name, join(dir, name));
    await writeFile(join(site, 'date.js'), product.outputFiles[0].contents);
    await writeFile(
      join(site, 'date.html'),
      '<!doctype html><html lang="en"><style>[data-popover][aria-hidden=true]{display:none}</style>' +
        markup[name] + '<script type="module" src="/date.js"></script></html>',
    );
    const srv = await serve(site), page = await browser.newPage();
    page.setDefaultTimeout(3500);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const violations = [];
    page.on('console', (m) => {
      if (m.type() === 'error' && /TrustedHTML|TrustedTypePolicy/.test(m.text())) {
        violations.push(m.text().split('\n')[0]);
      }
    });
    const root = page.locator('#candidate'), iso = '2028-02-29';
    const input = root.getByRole('textbox', { name: 'Follow-up date' });
    const fill = async () => {
      await input.fill(name === 'vercel' ? '02/29/2028' : iso);
      await input.press('Enter');
    };
    const result = results.engines[name] = {};
    try {
      await page.goto(srv.url + '/date.html');
      await fill();
      await expect.poll(() =>
        root.evaluate(
          (el, name) => name === 'vercel' ? el.value : el.querySelector('input[type=date]').value,
          name,
        )
      ).toBe(iso);
      const day = name === 'vercel'
        ? root.locator('ui-calendar-day[value="2028-02-22"]')
        : root.locator('.flatpickr-day[aria-label="February 22, 2028"]');
      await root.getByRole('button', { name: 'Choose date' }).click();
      await day.click();
      await expect.poll(() =>
        root.evaluate(
          (el, name) => name === 'vercel' ? el.value : el.querySelector('input[type=date]').value,
          name,
        )
      ).toBe('2028-02-22');
      assert.deepEqual(errors, []);
      result.plain = 'typed and calendar selection passed';
      await page.goto(srv.url);
      try {
        await expect(root).toHaveAttribute('data-probe-ready', 'true', { timeout: 3500 });
      } catch (error) {
        if (name !== 'basecoat' || !violations.some((message) => message.includes('TrustedHTML'))) {
          throw error;
        }
        result.host = violations[0];
        continue;
      }
      const read = () => page.evaluate(() => globalThis.__prontoStore.answer('search')[0].query);
      await fill();
      await expect.poll(read).toBe(iso);
      await root.getByRole('button', { name: 'Choose date' }).click();
      await day.click();
      await expect.poll(read).toBe('2028-02-22');
      await input.fill('invalid');
      await input.press('Enter');
      assert.equal(await read(), '2028-02-22');
      await page.evaluate(() =>
        globalThis.__prontoStore.patch('search', [{ key: 'filters', changes: { query: '2028-03-05' } }])
      );
      await expect(input).toHaveValue(name === 'vercel' ? /^0?3\/0?5\/2028$/ : /^2028-03-05$/);
      assert.deepEqual(errors, []);
      result.host = 'typed, calendar, invalid draft and external admission passed';
    } finally {
      await page.close();
      await srv.close();
    }
  }
  await writeFile(new URL('./results.json', import.meta.url), JSON.stringify(results, null, 2) + '\n');
  console.log(results);
  assert.match(results.engines.vercel.host, /passed$/);
} finally {
  await browser.close();
  await rm(dir, { recursive: true, force: true });
}
