import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {chromium} from '@playwright/test';

const bundle = await build({
  stdin: {contents: `import {createCalendarController} from '@ui-sdk/web/calendar';document.querySelector('#calendar').controller=createCalendarController();window.sdkReady=true;`, resolveDir: new URL('..', import.meta.url).pathname},
  bundle: true, format: 'esm', platform: 'browser', write: false,
});
const html = `<!doctype html><ui-calendar id="calendar" today="2026-10-16" month="2026-10"><ui-calendar-grid><ui-calendar-weekdays><template><ui-calendar-weekday></ui-calendar-weekday></template></ui-calendar-weekdays><ui-calendar-weeks><template><ui-calendar-day></ui-calendar-day></template></ui-calendar-weeks></ui-calendar-grid></ui-calendar><button id="outside">Next screen</button><script type="module" src="/app.js"></script>`;

test('calendar disposal reset cancels focus awaiting a newly rendered month', async () => {
  const server = createServer((request, response) => {
    response.writeHead(200, {'content-type': request.url === '/app.js' ? 'text/javascript' : 'text/html'});
    response.end(request.url === '/app.js' ? bundle.outputFiles[0].text : html);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(() => window.sdkReady && document.querySelector('ui-calendar-day'));
    const result = await page.evaluate(async () => {
      const calendar = document.querySelector('#calendar');
      const outside = document.querySelector('#outside');
      outside.focus();
      calendar.api.focus('2026-12-25');
      calendar.controller.resetTransient();
      const immediate = document.activeElement.id;
      // Drain both the SDK's post-bind microtasks and its pending focus timeout.
      await new Promise(resolve => setTimeout(resolve, 100));
      return {immediate, after: document.activeElement.id, rendered: !!calendar.querySelector('ui-calendar-day[data-value="2026-12-25"]')};
    });
    assert.equal(result.immediate, 'outside');
    assert.equal(result.rendered, true);
    assert.equal(result.after, 'outside', 'a retired interaction must not focus its later-rendered day');
    await page.evaluate(() => document.querySelector('#calendar').api.focus('2027-01-10'));
    await page.waitForFunction(() => document.activeElement.getAttribute('data-value') === '2027-01-10');
    await page.evaluate(() => document.querySelector('#calendar').controller.resetTransient());
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-value')), '2027-01-10');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
