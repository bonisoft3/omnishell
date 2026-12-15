import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { here, prepare } from './prepare.mjs';
import { candidates } from './candidates.mjs';
import { serve } from './server.mjs';

const settings = { timeout: 3500 };
const browser = await chromium.launch();
const dir = await mkdtemp(join(tmpdir(), 'omnishell-library-probe-'));
async function check(name) {
  const { site, react } = await prepare(name, join(dir, name));
  const server = await serve(site);
  const results = { name, reactModules: react, checks: {} };
  const test = async (label, action) => {
    try {
      await action();
      results.checks[label] = 'pass';
    } catch (error) {
      results.checks[label] = String(error.message).split('\n').filter(Boolean).slice(0, 6).join(' ')
        .replace(/\x1b\[[0-9;]*m/g, '');
    }
  };
  const page = await browser.newPage();
  page.setDefaultTimeout(settings.timeout);
  const widget = page.locator('#candidate');
  const input = widget.locator('input:visible').first();
  async function choose(prefix) {
    await input.click();
    await input.fill(prefix);
    if (name === 'spectrum') await expect(input).toHaveAttribute('aria-expanded', 'true', settings);
    await input.press('ArrowDown');
    if (name === 'spectrum') {
      await expect(input).toHaveAttribute('aria-activedescendant', 'corte-oliva', settings);
    }
    await input.press('Enter');
  }
  const saved = () => page.evaluate(() => globalThis.__prontoStore.answer('search')[0].destination);
  const external = (id) =>
    page.evaluate(
      (id) =>
        globalThis.__prontoStore.patch('search', [{ key: 'filters', changes: { destination: id } }]),
      id,
    );
  const errors = [];
  const policyErrors = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && /TrustedHTML|TrustedTypePolicy/.test(message.text())) {
      policyErrors.push(message.text().split('\n')[0]);
    }
  });
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(server.url + '/plain.html');
    await test('plain browser selection', async () => {
      await choose('Cre');
      await expect(input).toHaveValue('Crete', settings);
      if (name !== 'spectrum') {
        const key = await widget.evaluate(
          (el, name) =>
            name === 'lion' ? el.modelValue : name === 'elix' ? el.selectedItemValue : el.value,
          name,
        );
        assert.equal(key, 'corte-oliva');
      }
      assert.deepEqual(errors, []);
    });
    errors.length = 0;
    await page.goto(server.url);
    await test('OmniShell mount', async () => {
      try {
        await expect(widget).toHaveAttribute('data-probe-ready', 'true', settings);
      } catch (error) {
        throw errors.length || policyErrors.length ? Error(errors[0] ?? policyErrors[0]) : error;
      }
    });
    if (results.checks['OmniShell mount'] !== 'pass') return results;
    await page.evaluate(() => {
      globalThis.probeWrites = 0;
      document.addEventListener('change', (e) => {
        if (e.target.id === 'probe-commit') globalThis.probeWrites++;
      });
    });
    await test('draft and keyboard commit', async () => {
      await input.click();
      await input.fill('Cre');
      await input.press('ArrowDown');
      assert.equal(await saved(), '');
      await input.press('Enter');
      await expect.poll(saved, settings).toBe('corte-oliva');
      assert.equal(await page.evaluate(() => globalThis.probeWrites), 1);
    });
    await test('external admission without echo', async () => {
      const before = await page.evaluate(() => globalThis.probeWrites);
      await external('casa-brisa');
      await expect(input).toHaveValue('Comporta', settings);
      assert.equal(await page.evaluate(() => globalThis.probeWrites), before);
    });
    await test('live rename and reorder', async () => {
      const row = widget.locator('[data-place="corte-oliva"]');
      const original = await row.elementHandle();
      await input.click();
      await input.fill('');
      await page.evaluate(() =>
        globalThis.__prontoStore.patch('places', [{
          key: 'corte-oliva',
          changes: { label: 'Heraklion', order: -1 },
        }])
      );
      await expect(row).toHaveText('Heraklion', settings);
      assert.equal(await row.evaluate((e, held) => e === held, original), true);
      assert.equal(
        await widget.locator('[data-place]').first().getAttribute('data-place'),
        'corte-oliva',
      );
      await input.fill('Her');
      await input.press('ArrowDown');
      await input.press('Enter');
      await expect.poll(saved, settings).toBe('corte-oliva');
    });
    await test('new live option and disabled selection', async () => {
      await external('');
      await input.click();
      await input.fill('Vig');
      await page.evaluate(() =>
        globalThis.__prontoStore.add('places', [{
          id: 'port-vigo',
          owner: 'filters',
          label: 'Vigo',
          order: 10,
          disabled: false,
        }])
      );
      const option = widget.locator('[data-place="port-vigo"]');
      await expect(option).toBeVisible(settings);
      await option.click();
      await expect.poll(saved, settings).toBe('port-vigo');
      await external('');
      await page.evaluate(() =>
        globalThis.__prontoStore.patch('places', [{ key: 'port-vigo', changes: { disabled: true } }])
      );
      await input.click();
      await input.fill('Vig');
      await expect(option).toHaveAttribute('aria-disabled', 'true', settings);
      await input.press('ArrowDown');
      await input.press('Enter');
      assert.equal(await saved(), '');
    });
    await test('active removal', async () => {
      await external('');
      await input.click();
      await input.fill('Com');
      await input.press('ArrowDown');
      await page.evaluate(() => globalThis.__prontoStore.drop('places', ['casa-brisa']));
      await expect(widget.locator('[data-place="casa-brisa"]')).toHaveCount(0, settings);
      await input.press('Enter');
      assert.equal(await saved(), '');
    });
    await test('navigation and single remount commit', async () => {
      await input.click();
      await input.fill('Myk');
      await input.press('ArrowDown');
      const old = await widget.elementHandle();
      await page.locator('#leave').dispatchEvent('click');
      const outside = page.locator('#outside');
      await outside.focus();
      await expect(widget).not.toHaveAttribute('data-probe-ready', 'true', settings);
      await old.evaluate((e) =>
        e.dispatchEvent(new CustomEvent('change', { detail: { value: 'aera-house' }, bubbles: true }))
      );
      await page.evaluate(() =>
        new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      );
      await expect(outside).toBeFocused(settings);
      assert.equal(await saved(), '');
      await page.locator('#back').click();
      await expect(widget).toHaveAttribute('data-probe-ready', 'true', settings);
      const before = await page.evaluate(() => globalThis.probeWrites);
      await choose('Myk');
      await expect.poll(saved, settings).toBe('aera-house');
      assert.equal(await page.evaluate(() => globalThis.probeWrites), before + 1);
    });
    await test('host page errors', async () => assert.deepEqual(errors, []));
    return results;
  } finally {
    await page.close();
    await server.close();
  }
}
try {
  const results = [];
  for (const name of Object.keys(candidates)) {
    const result = await check(name);
    results.push(result);
    console.log(JSON.stringify(result));
  }
  await writeFile(
    join(here, 'results.json'),
    JSON.stringify({ browser: browser.version(), results }, null, 2) + '\n',
  );
  for (const { name, checks, reactModules } of results) {
    assert.deepEqual(reactModules, []);
    assert.equal(checks['plain browser selection'], 'pass');
    if (checks['OmniShell mount'] === 'pass' || name === 'basecoat') {
      for (const [label, outcome] of Object.entries(checks)) {
        assert.equal(outcome, 'pass', name + ' ' + label + ': ' + outcome);
      }
    } else {
      assert.match(checks['OmniShell mount'], name === 'elix' ? /TrustedHTML/ : /lit-html/);
    }
  }
} finally {
  await browser.close();
  await rm(dir, { recursive: true, force: true });
}
