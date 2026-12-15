import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {serveSDKAsset} from './serve-runtime.mjs';
import {test} from 'node:test';
import {chromium, expect} from '@playwright/test';
const html = `<!doctype html><link rel="stylesheet" href="/runtime.css"><section id="screen"><ui-calendar id="calendar" data-ui-sdk-style aria-label="Travel dates"></ui-calendar><input id="interaction-travel-commit" hidden><p id="interaction-travel-error" hidden></p><button id="outside">Outside</button></section><script type="module">
import {mountPackage} from '/runtime.js';
const screen = document.querySelector('#screen');
const state = {value: 'null', commits: [], subscribers: new Set()};
const store = {answer: () => [{id: 'main', dates: state.value}], subscribe: (_table, callback) => {state.subscribers.add(callback); return () => state.subscribers.delete(callback);}};
const spec = {version: 1, kind: 'sdk-calendar', name: 'travel', element: 'calendar', binding: {table: 'draft', key: 'main', field: 'dates'}, calendar: {mode: 'range', today: '2026-10-17', month: '2026-10', locale: 'de-DE', timeZone: 'Pacific/Kiritimati', weekStartsOn: 1, maxDays: 7}};
const publish = value => {state.value = value; for (const subscriber of state.subscribers) subscriber();};
screen.querySelector('input').addEventListener('change', event => {state.commits.push(event.target.value); publish(event.target.value);});
let controller, dispose;
function mount() {controller = new AbortController(); dispose = mountPackage(screen, {store, signal: controller.signal}, spec);}
mount();
window.probe = {state, spec, publish, mount, get controller() {return controller;}, get dispose() {return dispose;}};
</script>`;
const day = (page, value) => page.locator(`ui-calendar-day[value="${value}"]`);
test('browser calendar owns its bounded grid and commits complete ranges through the shared bridge', async () => {
  const server = createServer((request, response) => {
    if (serveSDKAsset(request, response)) return;
    response.writeHead(200, {'content-type': 'text/html'});
    response.end(html);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.locator('#calendar[data-package-ready="true"]').waitFor();
    await expect(page.locator('ui-calendar-heading')).toHaveText('Oktober 2026');
    await expect(day(page, '2026-10-17')).toHaveAttribute('aria-current', 'date');
    assert.equal(await page.locator('ui-calendar-grid').count(), 1);
    assert.ok(await page.locator('ui-calendar-day').count() <= 42);
    assert.notEqual(await day(page, '2026-10-17').evaluate(element => getComputedStyle(element).display), 'inline');
    await day(page, '2026-10-16').focus();
    await page.keyboard.press('Enter');
    await expect(day(page, '2026-10-16')).toHaveAttribute('data-range-start', '');
    assert.deepEqual(await page.evaluate(() => probe.state.commits), []);
    await page.keyboard.press('ArrowRight');
    await expect(day(page, '2026-10-17')).toBeFocused();
    await expect(day(page, '2026-10-17')).toHaveAttribute('data-preview', '');
    await expect(day(page, '2026-10-25')).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Escape');
    await expect(day(page, '2026-10-16')).not.toHaveAttribute('data-range-start', '');
    await day(page, '2026-10-20').click();
    await day(page, '2026-10-16').click();
    await expect.poll(() => page.evaluate(() => probe.state.commits)).toEqual(['["2026-10-16","2026-10-20"]']);
    await page.evaluate(() => probe.publish('["2026-10-18","2026-10-22"]'));
    await expect(day(page, '2026-10-22')).toHaveAttribute('data-range-end', '');
    assert.equal(await page.evaluate(() => probe.state.commits.length), 1);
    assert.deepEqual(await page.evaluate(() => [['2026-10-18'], ['2026-02-30', '2026-03-02'], ['2026-10-18', '2026-10-30']].map(value => {
      const event = new CustomEvent('valuechange', {cancelable: true, detail: {value}});
      document.querySelector('#calendar').dispatchEvent(event);
      return event.defaultPrevented;
    })), [true, true, true]);
    assert.equal(await page.evaluate(() => {
      try {probe.publish('["2026-02-30","2026-03-02"]'); return false;} catch (error) {return error.message === 'Invalid calendar range value';}
    }), true);
    await page.evaluate(() => probe.publish('["2026-10-18","2026-10-22"]'));
    await day(page, '2026-10-16').click();
    await expect(day(page, '2026-10-16')).toHaveAttribute('data-range-start', '');
    await page.evaluate(() => probe.publish('["2026-10-19","2026-10-23"]'));
    await expect(day(page, '2026-10-23')).toHaveAttribute('data-range-end', '');
    await expect(page.locator('[data-preview]')).toHaveCount(0);
    await day(page, '2026-10-16').click();
    await expect(day(page, '2026-10-16')).toHaveAttribute('data-range-start', '');
    await page.evaluate(() => {probe.previousDispose = probe.dispose; probe.controller.abort(); probe.mount();});
    await expect(page.locator('[data-preview]')).toHaveCount(0);
    await expect(day(page, '2026-10-23')).toHaveAttribute('data-range-end', '');
    assert.equal(await page.evaluate(() => probe.state.subscribers.size), 1);
    await day(page, '2026-10-16').click();
    await page.evaluate(() => probe.previousDispose());
    await expect(day(page, '2026-10-16')).toHaveAttribute('data-range-start', '');
    assert.equal(await page.evaluate(() => probe.state.commits.length), 1);
    await page.evaluate(() => probe.publish('["2026-10-18","2026-10-22"]'));
    await day(page, '2026-10-22').focus();
    await page.keyboard.press('PageDown');
    await expect(page.locator('ui-calendar-heading')).toHaveText('November 2026');
    await expect(day(page, '2026-11-22')).toBeFocused();
    await page.locator('ui-calendar-previous button').click();
    await expect(page.locator('ui-calendar-heading')).toHaveText('Oktober 2026');
    const aborted = await page.evaluate(async () => {
      const calendar = document.querySelector('#calendar');
      calendar.dispatchEvent(new CustomEvent('valuechange', {cancelable: true, detail: {value: ['2026-10-19', '2026-10-22']}}));
      probe.controller.abort();
      calendar.dispatchEvent(new CustomEvent('valuechange', {cancelable: true, detail: {value: null}}));
      await Promise.resolve();
      return {commits: probe.state.commits.length, subscriptions: probe.state.subscribers.size, ready: calendar.dataset.packageReady};
    });
    assert.deepEqual(aborted, {commits: 1, subscriptions: 0, ready: undefined});
    await page.evaluate(() => {
      const old = document.querySelector('#calendar');
      const fresh = document.createElement('ui-calendar');
      fresh.id = 'calendar';
      fresh.setAttribute('data-ui-sdk-style', '');
      old.replaceWith(fresh);
      probe.mount();
    });
    await expect(day(page, '2026-10-22')).toHaveAttribute('data-range-end', '');
    assert.equal(await page.evaluate(() => probe.state.subscribers.size), 1);
    await page.locator('#outside').focus();
    await expect(page.locator('#outside')).toBeFocused();
    for (const [mode, initial, expected] of [['single', 'null', '"2026-10-17"'], ['multiple', '[]', '["2026-10-17"]']]) {
      await page.evaluate(({mode, initial}) => {
        probe.dispose();
        delete probe.spec.calendar.maxDays;
        probe.spec.calendar.mode = mode;
        probe.state.value = initial;
        probe.mount();
      }, {mode, initial});
      await day(page, '2026-10-17').click();
      await expect.poll(() => page.evaluate(() => probe.state.value)).toBe(expected);
    }
    await day(page, '2026-10-17').click();
    await expect.poll(() => page.evaluate(() => probe.state.value)).toBe('[]');
    await page.evaluate(() => {
      probe.dispose();
      probe.spec.calendar.mode = 'range';
      Object.assign(probe.spec.calendar, {min: '2026-10-15', max: '2026-10-22', minDays: 2, maxDays: 7});
      probe.state.value = 'null';
      probe.mount();
      probe.dispose();
      for (const key of ['min', 'max', 'minDays', 'maxDays']) delete probe.spec.calendar[key];
      probe.mount();
    });
    await day(page, '2026-10-12').click();
    await day(page, '2026-10-27').click();
    await expect.poll(() => page.evaluate(() => probe.state.value)).toBe('["2026-10-12","2026-10-27"]');
    await page.evaluate(() => probe.dispose());
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
