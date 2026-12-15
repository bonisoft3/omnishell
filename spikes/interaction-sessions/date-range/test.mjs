import {createServer} from 'node:http';
import {readFile, writeFile} from 'node:fs/promises';
import {extname, resolve} from 'node:path';
import {chromium, expect} from '@playwright/test';

const site = resolve('site');
const results = [];
const server = createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  const path = resolve(site, `.${pathname === '/' ? '/index.html' : pathname}`);
  if (!path.startsWith(`${site}/`)) {
    response.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(path);
    response.setHeader('Content-Type', ({'.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript'})[extname(path)] ?? 'application/octet-stream');
    response.end(body);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    response.writeHead(404).end();
  }
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch();
const base = `http://127.0.0.1:${server.address().port}`;

function day(page, date) {
  return page.locator(`ui-calendar-day[value="${date}"]`);
}

const cases = [
  ['range-commit-is-complete', async page => {
    await day(page, '2026-10-16').click();
    expect(await page.evaluate(() => probe.state.value)).toBe(null);
    await expect(day(page, '2026-10-16')).toHaveAttribute('data-range-start', '');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(day(page, '2026-10-18')).toHaveAttribute('data-preview', '');
    await day(page, '2026-10-20').click();
    await expect.poll(() => page.evaluate(() => probe.state.value)).toEqual(['2026-10-16', '2026-10-20']);
    expect(await page.evaluate(() => probe.state.commits)).toEqual([['2026-10-16', '2026-10-20']]);
  }],
  ['reverse-end-is-normalized', async page => {
    await day(page, '2026-10-20').click();
    await day(page, '2026-10-16').click();
    await expect.poll(() => page.evaluate(() => probe.state.value)).toEqual(['2026-10-16', '2026-10-20']);
  }],
  ['escape-drops-incomplete-range', async page => {
    const first = await day(page, '2026-10-16');
    await first.focus();
    await first.press('Enter');
    await first.press('Escape');
    expect(await page.evaluate(() => probe.state.value)).toBe(null);
    await expect(first).not.toHaveAttribute('data-range-start', '');
  }],
  ['keyboard-focus-and-max-days', async page => {
    const first = await day(page, '2026-10-16');
    await first.focus();
    await first.press('ArrowRight');
    await expect(day(page, '2026-10-17')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(day(page, '2026-10-25')).toHaveAttribute('aria-disabled', 'true');
    await day(page, '2026-10-25').click({force: true});
    expect(await page.evaluate(() => probe.state.value)).toBe(null);
  }],
  ['locale-and-plain-date-contract', async page => {
    await expect(page.locator('ui-calendar-heading')).toContainText('Oktober 2026');
    await expect(page.locator('ui-calendar-weekday').first()).toHaveAttribute('aria-label', /Montag/);
    await expect(day(page, '2026-10-17')).toHaveAttribute('aria-current', 'date');
    const value = await page.evaluate(() => document.querySelector('ui-calendar').value);
    expect(value).toBe(null);
  }],
  ['impossible-iso-date-is-refused-at-the-bridge', async page => {
    expect(await page.evaluate(() => {
      try {
        probe.set(['2026-02-30', '2026-03-02']);
        return false;
      } catch (error) {
        return error instanceof TypeError;
      }
    })).toBe(true);
    expect(await page.evaluate(() => probe.state.value)).toBe(null);
  }],
  ['upstream-style-and-dom-owner', async page => {
    const evidence = await page.evaluate(() => {
      const root = document.querySelector('ui-calendar');
      const day = root.querySelector('ui-calendar-day');
      return {
        rootIsIvmPlacement: root.getAttribute('data-ivm-row'),
        vendorParts: root.querySelectorAll('[data-slot^="calendar-"]').length,
        rootRetained: root.parentElement.id,
        dayDisplay: getComputedStyle(day).display,
        buttonDisplay: getComputedStyle(document.querySelector('#preset')).display,
      };
    });
    expect(evidence.rootIsIvmPlacement).toBe('travel-window');
    expect(evidence.vendorParts).toBeGreaterThan(20);
    expect(evidence.rootRetained).toBe('mount');
    expect(evidence.dayDisplay).not.toBe('inline');
    expect(evidence.buttonDisplay).not.toBe('inline');
    await page.screenshot({path: 'date-range.png', fullPage: true});
  }],
  ['default-calendar-header-is-wrapped-literal-markup', async page => {
    const header = await page.evaluate(() => {
      const root = document.querySelector('ui-calendar');
      const wrapper = root.firstElementChild;
      const previous = wrapper.querySelector('ui-calendar-previous button');
      const next = wrapper.querySelector('ui-calendar-next button');
      return {
        wrapper: wrapper.localName,
        wrapperDisplay: getComputedStyle(wrapper).display,
        previous: previous.textContent,
        next: next.textContent,
        directPrevious: root.querySelector(':scope > ui-calendar-previous'),
      };
    });
    expect(header).toEqual({wrapper: 'div', wrapperDisplay: 'block', previous: '‹', next: '›', directPrevious: null});
  }],
  ['admission-and-disposal', async page => {
    await page.locator('#preset').click();
    await expect.poll(() => page.evaluate(() => probe.state.value)).toEqual(['2026-10-18', '2026-10-22']);
    const result = await page.evaluate(() => {
      const old = document.querySelector('ui-calendar');
      const before = probe.state.commits.length;
      document.querySelector('#remount').click();
      old.dispatchEvent(new CustomEvent('valuechange', {cancelable: true, detail: {value: ['2026-10-16', '2026-10-20']}}));
      return {before, after: probe.state.commits.length, oldConnected: old.isConnected, currentIsNew: old !== document.querySelector('ui-calendar')};
    });
    expect(result).toEqual({before: 0, after: 0, oldConnected: false, currentIsNew: true});
    await page.locator('#outside').focus();
    await page.waitForTimeout(20);
    await expect(page.locator('#outside')).toBeFocused();
  }],
];

try {
  for (const [name, run] of cases) {
    const page = await browser.newPage();
    page.setDefaultTimeout(8_000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text());
    });
    const result = {name, passed: false};
    try {
      await page.goto(base, {waitUntil: 'networkidle'});
      await run(page);
      expect(errors).toEqual([]);
      result.passed = true;
    } catch (error) {
      result.error = String(error);
      result.pageErrors = errors;
    }
    results.push(result);
    await page.close();
  }
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
  await writeFile('browser-results.json', `${JSON.stringify(results, null, 2)}\n`);
}

if (results.some(result => !result.passed)) process.exitCode = 1;
