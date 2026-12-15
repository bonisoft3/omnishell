import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {chromium} from '@playwright/test';
import {serveSDKAsset} from './serve-runtime.mjs';

const html = `<!doctype html><section id="screen"><ui-slider id="volume"><ui-slider-value></ui-slider-value><ui-slider-control><ui-slider-track><ui-slider-range></ui-slider-range></ui-slider-track><ui-slider-thumb></ui-slider-thumb></ui-slider-control></ui-slider><input hidden id="interaction-volume-commit"></section><script type="module">
import '/ui-sdk/controls/slider.js';
import {mountPackage} from '/control-runtime.js';
let value = '45'; const callbacks = new Set(), commits = [];
const store = {answer: () => [{id:'main',value}], subscribe: (_table,callback) => {callbacks.add(callback); return () => callbacks.delete(callback);}};
const screen = document.querySelector('#screen');
document.querySelector('#interaction-volume-commit').addEventListener('change', event => {value = event.target.value; commits.push(JSON.parse(value));});
mountPackage(screen,{store,signal:new AbortController().signal},{version:1,kind:'sdk-control',name:'volume',control:'slider',element:'volume',config:{min:0,max:100,step:5},binding:{table:'draft',key:'main',field:'value'}});
window.probe = {flush(){for(const callback of callbacks) callback();}, patch(next){value=JSON.stringify(next);}, snapshot(){return {row:JSON.parse(value),sdk:document.querySelector('#volume').value,commits:[...commits]};}};
</script>`;

test('delayed slider row acknowledgment cannot overwrite the next keyboard adjustment', async () => {
  const server = createServer((request, response) => {
    if (serveSDKAsset(request, response)) return;
    response.writeHead(200, {'content-type':'text/html'});
    response.end(html);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({headless:true});
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.locator('[data-package-ready="true"]').waitFor();
    const thumb = page.locator('ui-slider-thumb input');
    await thumb.focus();
    await thumb.press('ArrowRight');
    for (const value of [55,60]) {
      await page.keyboard.down('ArrowRight');
      await page.evaluate(() => probe.flush());
      assert.equal((await page.evaluate(() => probe.snapshot())).sdk, value);
      await page.keyboard.up('ArrowRight');
    }
    assert.deepEqual(await page.evaluate(() => probe.snapshot()), {row:60,sdk:60,commits:[50,55,60]});
    await page.evaluate(() => {probe.patch(45);probe.flush();});
    assert.deepEqual(await page.evaluate(() => probe.snapshot()), {row:45,sdk:45,commits:[50,55,60]});
    await thumb.press('ArrowRight');
    await page.evaluate(() => {probe.patch(45);probe.flush();});
    assert.deepEqual(await page.evaluate(() => probe.snapshot()), {row:45,sdk:45,commits:[50,55,60,50]});
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise((resolve,reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
