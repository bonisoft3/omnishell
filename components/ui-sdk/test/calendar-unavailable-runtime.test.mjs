import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {chromium, expect} from '@playwright/test';
import {serveSDKAsset} from './serve-runtime.mjs';

const entry = await build({
  stdin: {contents: `import {mountPackage} from './src/runtime.js';window.mountPackage=mountPackage;`, resolveDir: new URL('..', import.meta.url).pathname},
  bundle: true, format: 'esm', platform: 'browser', target: 'es2022', write: false, minify: true,
});
const runtime = entry.outputFiles[0].text;
const html = `<!doctype html><link rel="stylesheet" href="/runtime.css"><section id="screen"><ui-calendar id="calendar" data-ui-sdk-style aria-label="Travel dates"></ui-calendar><input id="interaction-travel-commit" hidden><p id="interaction-travel-error" hidden></p></section><script type="module">import '/runtime.js';const screen=document.querySelector('#screen');const state={value:'"2026-10-17"',commits:[],subscribers:new Set(),calls:[]};const store={answer:()=>[{id:'main',dates:state.value}],subscribe:(_table,callback)=>{state.subscribers.add(callback);return()=>state.subscribers.delete(callback)}};const callbacks={booked:(...args)=>{const [date]=args;state.calls.push([date,typeof date,args.length]);return date==='2026-10-19'}};const spec={version:1,kind:'sdk-calendar',name:'travel',element:'calendar',binding:{table:'draft',key:'main',field:'dates'},calendar:{mode:'single',today:'2026-10-17',month:'2026-10',locale:'en-US',timeZone:'UTC',weekStartsOn:0,unavailable:{callback:'booked',inputs:[]}}};const publish=value=>{state.value=value;for(const callback of state.subscribers)callback()};screen.querySelector('#interaction-travel-commit').addEventListener('change',event=>{state.commits.push(event.target.value);publish(event.target.value)});let controller,dispose;const mount=()=>{controller=new AbortController();dispose=window.mountPackage(screen,{store,signal:controller.signal,callbacks},spec)};mount();window.probe={state,spec,publish,mount,get controller(){return controller},get dispose(){return dispose}};</script>`;
const day = (page, value) => page.locator(`ui-calendar-day[value="${value}"]`);

test('pinned calendar blocks callback-unavailable presses while preserving externally authored selections', async () => {
  const server = createServer((request, response) => {
    if (request.url === '/runtime.js') { response.writeHead(200, {'content-type': 'text/javascript'}); response.end(runtime); return; }
    if (serveSDKAsset(request, response)) return;
    response.writeHead(200, {'content-type': 'text/html'}); response.end(html);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage(); page.setDefaultTimeout(5_000);
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.locator('#calendar[data-package-ready="true"]').waitFor();
    await expect(day(page, '2026-10-19')).toHaveAttribute('data-unavailable', '');
    await expect(day(page, '2026-10-19')).toHaveAttribute('aria-disabled', 'true');
    assert.deepEqual(await page.evaluate(() => window.probe.state.commits), []);
    await day(page, '2026-10-18').click();
    await expect.poll(() => page.evaluate(() => window.probe.state.value)).toBe('"2026-10-18"');
    await page.evaluate(() => window.probe.publish('"2026-10-19"'));
    await expect(day(page, '2026-10-19')).toHaveAttribute('data-selected', '');
    await expect(day(page, '2026-10-19')).toHaveAttribute('data-unavailable', '');
    assert.equal(await page.evaluate(() => window.probe.state.commits.length), 1);
    assert.equal(await page.evaluate(() => window.probe.state.calls.every(([date, type, count]) => /^\d{4}-\d{2}-\d{2}$/.test(date) && type === 'string' && count === 1)), true);
    const stopped = await page.evaluate(() => { window.probe.controller.abort(); return {matcherCleared: document.querySelector('#calendar').unavailable === undefined, subscribers: window.probe.state.subscribers.size, ready: document.querySelector('#calendar').dataset.packageReady}; });
    assert.deepEqual(JSON.parse(JSON.stringify(stopped)), {matcherCleared: true, subscribers: 0});
    await page.evaluate(() => window.probe.mount());
    await expect(day(page, '2026-10-19')).toHaveAttribute('data-unavailable', '');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
