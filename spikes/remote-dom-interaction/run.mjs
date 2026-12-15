import {build} from 'esbuild';
import {chromium} from '@playwright/test';
import {createServer} from 'node:http';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';

await mkdir('dist', {recursive: true});
await build({entryPoints: ['host.jsx', 'worker.js'], outdir: 'dist', bundle: true, minify: true, format: 'esm', define: {'process.env.NODE_ENV': '"production"'}});
let forbiddenRequests = 0;
const server = createServer(async (request, response) => {
  if (request.url === '/forbidden') {forbiddenRequests++; response.writeHead(403).end(); return;}
  if (request.url === '/') {
    response.setHeader('Content-Type', 'text/html');
    response.end('<!doctype html><title>Remote interaction boundary</title><p id="host-secret">host-only</p><button id="before">Before</button><div id="island"></div><button id="after">After</button><script type="module" src="/host.js"></script>');
    return;
  }
  if (!['/host.js', '/worker.js'].includes(request.url)) {response.writeHead(404).end(); return;}
  response.setHeader('Content-Type', 'application/javascript');
  if (request.url === '/worker.js') response.setHeader('Content-Security-Policy', "default-src 'none'; connect-src 'none'");
  response.end(await readFile(`dist${request.url}`));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch();
const results = {versions: {react: '18.3.1', remoteCore: '1.12.1', remoteReact: '1.2.3', threads: '4.1.0'}, cases: []};
try {
  for (const scenario of ['interaction', 'commit-rejection', 'dispose', 'forbidden-element', 'forbidden-property', 'unadmitted-property', 'invalid-label', 'method', 'invalid-output', 'network']) {
    console.log(scenario);
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(() => window.spike);
    const realm = await page.evaluate(() => Promise.race([spike.ready, new Promise((_, reject) => setTimeout(() => reject(new Error('Worker start did not settle')), 5000))]));
    await page.waitForFunction(() => document.querySelector('input') || spike.errors.length);
    assert.deepEqual(await page.evaluate(() => spike.errors), []);
    assert.equal(realm.hostMarker, false);
    let extra;
    if (scenario === 'interaction') {
      const beforeTyping = await page.evaluate(() => spike.snapshot().received);
      await page.locator('input').fill('cirrus');
      await page.locator('input').evaluate(el => el.setSelectionRange(1, 3));
      assert.equal(await page.evaluate(() => spike.snapshot().received), beforeTyping);
      await page.evaluate(() => spike.api.admit('Updated label', ''));
      await page.getByText('Updated label', {exact: false}).waitFor();
      extra = await page.locator('input').evaluate(el => ({value: el.value, start: el.selectionStart, end: el.selectionEnd, focused: document.activeElement === el}));
      assert.deepEqual(extra, {value: 'cirrus', start: 1, end: 3, focused: true});
      assert.equal((await page.evaluate(() => spike.writes)).length, 0);
      await page.locator('input').press('Enter');
      await page.waitForFunction(() => spike.writes.length === 1);
      await page.waitForFunction(() => spike.snapshot().acknowledged === 1);
      await page.evaluate(() => spike.api.admit('Updated label', 'boreal'));
      await page.waitForFunction(() => document.querySelector('input').value === 'boreal');
      assert.deepEqual(await page.evaluate(() => spike.writes), [{row: 'host-owned-row', code: 'cirrus'}]);
      await page.locator('input').press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'after');
    } else if (scenario === 'commit-rejection') {
      await page.evaluate(() => spike.api.rejectNextCommit());
      await page.locator('input').fill('cirrus');
      await page.locator('input').press('Enter');
      await page.waitForFunction(() => spike.errors.length === 1);
      extra = await page.evaluate(() => spike.snapshot());
      assert.deepEqual(extra.writes, []);
      assert.equal(extra.acknowledged, 0);
      assert.equal(extra.elements, 0);
      assert.deepEqual(extra.errors, ['Invalid semantic output']);
    } else if (scenario === 'dispose') {
      await page.locator('input').fill('cirrus');
      await page.evaluate(async () => {await spike.api.late(); spike.stop(); document.querySelector('#before').focus();});
      const stopped = await page.evaluate(() => spike.snapshot());
      await page.waitForTimeout(180);
      extra = await page.evaluate(() => spike.snapshot());
      assert.deepEqual(extra, stopped);
      assert.equal(extra.focus, 'before');
      assert.equal(extra.elements, 0);
    } else if (scenario === 'method') {
      extra = await page.evaluate(async () => {try {await spike.api.focus(); return 'allowed';} catch (error) {return error.message;}});
      assert.match(extra, /method|implement/i);
    } else if (scenario === 'network') {
      extra = await page.evaluate(() => spike.api.network());
      assert.equal(extra, 'TypeError');
      assert.equal(forbiddenRequests, 0);
    } else if (scenario === 'invalid-output') {
      extra = await page.evaluate(async () => {try {await spike.api.badOutput(); return 'allowed';} catch (error) {return error.message;}});
      assert.equal(extra, 'Invalid semantic output');
      assert.deepEqual(await page.evaluate(() => spike.writes), []);
    } else if (scenario === 'forbidden-property') {
      await page.evaluate(() => spike.api.badProperty());
      await page.waitForFunction(() => spike.remoteProps().dangerouslySetInnerHTML);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      extra = await page.evaluate(() => spike.snapshot());
      assert.equal(extra.escaped, false);
      assert.equal(extra.errors.length, 0);
      assert.equal(await page.locator('#island img').count(), 0);
      assert.equal(await page.locator('input').count(), 1);
    } else {
      await page.evaluate(async scenario => {
        if (scenario === 'forbidden-element') await spike.api.insertForbidden();
        if (scenario === 'unadmitted-property') await spike.api.extraProperty();
        if (scenario === 'invalid-label') await spike.api.badLabel();
      }, scenario);
      await page.getByRole('alert').waitFor();
      extra = await page.evaluate(() => spike.snapshot());
      assert.equal(extra.escaped, false);
      assert.equal(await page.locator('#island iframe, #island img').count(), 0);
      assert.equal(extra.errors.length, 1);
    }
    results.cases.push({scenario, realm, extra, pageErrors, final: await page.evaluate(() => spike.snapshot())});
    assert.deepEqual(pageErrors, scenario === 'commit-rejection' ? ['Invalid semantic output'] : []);
    await page.close();
  }
  results.forbiddenRequests = forbiddenRequests;
  results.browser = browser.version();
  results.bundles = {};
  for (const name of ['host', 'worker']) {
    const bytes = await readFile(`dist/${name}.js`);
    results.bundles[name] = {bytes: bytes.length, gzip: gzipSync(bytes).length};
  }
  await writeFile('results.json', JSON.stringify(results, null, 2) + '\n');
  console.log(JSON.stringify({cases: results.cases.length, bundles: results.bundles, forbiddenRequests}));
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
