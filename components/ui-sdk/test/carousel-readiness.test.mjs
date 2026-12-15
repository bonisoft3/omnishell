import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {parseHTML} from 'linkedom';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
import {acceptsCarouselPage, beginCarouselPageAdmission, carouselPageBound, validateCarouselStaticItems, writeCarouselPage} from '../src/carousel-readiness.js';

const browserBundle = await build({
  stdin: {contents: `import {createCarouselController} from '@ui-sdk/web/carousel';import {beginCarouselPageAdmission,observePageCount} from './src/carousel-readiness.js';window.carouselReadiness={createCarouselController,beginCarouselPageAdmission,observePageCount};`, resolveDir: new URL('..', import.meta.url).pathname},
  bundle: true, format: 'esm', platform: 'browser', target: 'es2022', write: false, minify: true,
});

async function browserFixture(run) {
  const server = createServer((request, response) => {
    response.writeHead(200, {'content-type': request.url === '/app.js' ? 'text/javascript' : 'text/html'});
    response.end(request.url === '/app.js' ? browserBundle.outputFiles[0].text : '<!doctype html><script type="module" src="/app.js"></script>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(() => window.carouselReadiness);
    await run(page);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

function pageCountSource(initial) {
  let count = initial;
  let subscriptions = 0;
  const listeners = new Set();
  const attributes = new Map();
  const root = {page: 1, dataset: {}, getAttribute: name => attributes.get(name) ?? null, hasAttribute: name => attributes.has(name), setAttribute: (name, value) => attributes.set(name, String(value)), removeAttribute: name => attributes.delete(name), controller: {
    getPageCount: () => count,
    subscribe(listener) {
      subscriptions++;
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  }};
  return {
    root,
    get subscriptions() { return subscriptions; },
    get listenerCount() { return listeners.size; },
    emit(next) {
      count = next;
      for (const listener of [...listeners]) {
        try {
          listener(next);
        } catch (error) {
          listeners.delete(listener);
          throw error;
        }
      }
    },
  };
}

test('carousel readiness metadata is serializable and requires direct static items', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(carouselPageBound)), {
    kind: 'sdk-page-count-bound-v1', observer: 'subscribe', codec: 'positive-integer', min: 1,
    staticItems: {part: 'ui-carousel-content > ui-carousel-item', min: 1},
  });
  const root = source => parseHTML(source).document.firstElementChild;
  assert.doesNotThrow(() => validateCarouselStaticItems(root('<ui-carousel><ui-carousel-viewport><ui-carousel-content><ui-carousel-item></ui-carousel-item></ui-carousel-content></ui-carousel-viewport></ui-carousel>')));
  for (const source of [
    '<ui-carousel><ui-carousel-viewport><ui-carousel-content></ui-carousel-content></ui-carousel-viewport></ui-carousel>',
    '<ui-carousel><ui-carousel-viewport><ui-carousel-content><section data-live><ui-carousel-item></ui-carousel-item></section></ui-carousel-content></ui-carousel-viewport></ui-carousel>',
    '<ui-carousel><ui-carousel-viewport><ui-carousel-content><template><ui-carousel-item></ui-carousel-item></template></ui-carousel-content></ui-carousel-viewport></ui-carousel>',
  ]) assert.throws(() => validateCarouselStaticItems(root(source)), /static (content part|item)/);
});

test('page admission starts only from an observed SDK count and tracks synchronous count updates', () => {
  const source = pageCountSource(3);
  const controller = new AbortController();
  const trace = [];
  const dispose = beginCarouselPageAdmission(source.root, controller.signal, bound => {
    assert.equal(source.root.hasAttribute('inert'), true);
    trace.push(['start', bound.count, bound.accepts(1), bound.accepts(3), bound.accepts(4), bound.accepts(1.5)]);
    source.emit(2);
    trace.push(['after-inline-update', bound.count, bound.accepts(2), bound.accepts(3)]);
    return () => trace.push(['stop']);
  });
  assert.deepEqual(trace, [
    ['start', 3, true, true, false, false],
    ['after-inline-update', 2, true, false],
  ]);
  assert.equal(source.listenerCount, 1);
  dispose();
  assert.deepEqual(trace.at(-1), ['stop']);
  assert.equal(source.listenerCount, 0);
  dispose();
  assert.equal(trace.filter(entry => entry[0] === 'stop').length, 1);
});

test('a null initial snapshot waits without polling, then starts once and abort releases both layers', () => {
  const source = pageCountSource(null);
  const controller = new AbortController();
  let starts = 0;
  let stops = 0;
  beginCarouselPageAdmission(source.root, controller.signal, bound => {
    starts++;
    assert.equal(bound.count, 3);
    return () => { stops++; };
  });
  assert.equal(starts, 0);
  assert.equal(source.root.hasAttribute('inert'), true);
  assert.equal(source.listenerCount, 1);
  source.emit(3);
  source.emit(2);
  assert.equal(starts, 1);
  assert.equal(source.root.hasAttribute('inert'), false);
  controller.abort();
  assert.equal(stops, 1);
  assert.equal(source.listenerCount, 0);
  controller.abort();
  assert.equal(stops, 1);
});

test('readiness restores an authored inert value when it binds or aborts', () => {
  const source = pageCountSource(null);
  source.root.setAttribute('inert', 'until-authorized');
  const controller = new AbortController();
  beginCarouselPageAdmission(source.root, controller.signal, () => () => {});
  assert.equal(source.root.getAttribute('inert'), '');
  controller.abort();
  assert.equal(source.root.getAttribute('inert'), 'until-authorized');
});

test('an already aborted signal never observes or changes the root', () => {
  const source = pageCountSource(null);
  const controller = new AbortController();
  controller.abort();
  const stop = beginCarouselPageAdmission(source.root, controller.signal, () => { throw Error('must not start'); });
  assert.equal(source.subscriptions, 0);
  assert.equal(source.root.hasAttribute('inert'), false);
  assert.doesNotThrow(stop);
});

test('an abort during synchronous start releases the returned binding without publishing readiness', () => {
  const source = pageCountSource(3);
  const controller = new AbortController();
  let stopped = 0;
  let ready = 0;
  beginCarouselPageAdmission(source.root, controller.signal, () => {
    controller.abort();
    return () => { stopped++; };
  }, () => { ready++; });
  assert.equal(stopped, 1);
  assert.equal(ready, 0);
  assert.equal(source.listenerCount, 0);
  assert.equal(source.root.hasAttribute('inert'), false);
});

test('an abort followed by a synchronous start failure restores the authored root state', () => {
  const source = pageCountSource(3);
  const controller = new AbortController();
  assert.throws(() => beginCarouselPageAdmission(source.root, controller.signal, () => {
    controller.abort();
    throw Error('aborted start failure');
  }), /aborted start failure/);
  assert.equal(source.listenerCount, 0);
  assert.equal(source.root.hasAttribute('inert'), false);
});

test('page admission rejects invalid values before write and verifies the public property result', () => {
  assert.equal(acceptsCarouselPage(1, 3), true);
  for (const value of [0, -1, 1.5, 4, Number.NaN]) assert.equal(acceptsCarouselPage(value, 3), false);
  const root = {page: 1};
  writeCarouselPage(root, 3, 3);
  assert.equal(root.page, 3);
  assert.throws(() => writeCarouselPage(root, 4, 3), /outside its measured bounds/);
  const normalized = {get page() { return 1; }, set page(_value) {}};
  assert.throws(() => writeCarouselPage(normalized, 2, 3), /cannot represent/);
});

test('subscriber callback failure releases observation and later unavailable or invalid counts revoke readiness', () => {
  const callbackFailure = pageCountSource(3);
  assert.throws(() => beginCarouselPageAdmission(callbackFailure.root, new AbortController().signal, () => { throw Error('start failed'); }), /start failed/);
  assert.equal(callbackFailure.listenerCount, 0);

  const source = pageCountSource(3);
  let stopped = 0;
  beginCarouselPageAdmission(source.root, new AbortController().signal, () => () => { stopped++; }, () => { source.root.dataset.packageReady = 'true'; });
  assert.equal(source.root.dataset.packageReady, 'true');
  assert.throws(() => source.emit(null), /became unavailable/);
  assert.equal(stopped, 1);
  assert.equal(source.listenerCount, 0);
  assert.equal(source.root.hasAttribute('inert'), true);
  assert.equal(source.root.dataset.packageReady, undefined);

  const invalid = pageCountSource(3);
  beginCarouselPageAdmission(invalid.root, new AbortController().signal, () => () => {}, () => { invalid.root.dataset.packageReady = 'true'; });
  assert.throws(() => invalid.emit(0), /invalid page count/);
  assert.equal(invalid.root.dataset.packageReady, undefined);
  assert.equal(invalid.root.hasAttribute('inert'), true);
});

test('an asynchronous initial binding failure stays inert until abort restores authored state', () => {
  const source = pageCountSource(null);
  source.root.setAttribute('inert', 'authored');
  const controller = new AbortController();
  beginCarouselPageAdmission(source.root, controller.signal, () => { throw Error('invalid stored page'); });
  assert.throws(() => source.emit(3), /invalid stored page/);
  assert.equal(source.listenerCount, 0);
  assert.equal(source.root.getAttribute('inert'), '');
  controller.abort();
  assert.equal(source.root.getAttribute('inert'), 'authored');
});

test('the pinned observer gives null before measurement, observes count changes, and unsubscribes cleanly', async () => browserFixture(async page => {
  const initial = await page.evaluate(() => {
    const style = document.head.appendChild(document.createElement('style'));
    style.textContent = '#actual-viewport{width:240px;height:72px}#actual-content>ui-carousel-item{width:240px;min-width:240px;height:72px}';
    const root = document.body.appendChild(document.createElement('ui-carousel'));
    root.id = 'actual-carousel';
    root.innerHTML = '<ui-carousel-viewport id="actual-viewport"><ui-carousel-content id="actual-content"><ui-carousel-item>One</ui-carousel-item><ui-carousel-item>Two</ui-carousel-item><ui-carousel-item>Three</ui-carousel-item></ui-carousel-content></ui-carousel-viewport>';
    const counts = [];
    const pages = [];
    root.addEventListener('pagechange', event => pages.push(event.detail.value));
    const controller = new AbortController();
    const starts = [];
    carouselReadiness.beginCarouselPageAdmission(root, controller.signal, bound => {
      starts.push(bound.count);
      return () => starts.push('stopped');
    }, undefined, carouselReadiness.createCarouselController);
    const stop = carouselReadiness.observePageCount(root.controller, value => counts.push(value));
    window.actualCarousel = {root, counts, pages, stop, controller, starts};
    if (typeof root.api.subscribe === 'function') throw Error('Test requires upstream carousel API');
    return {counts, pages, starts, inert: root.hasAttribute('inert')};
  });
  assert.deepEqual(initial, {counts: [null], pages: [], starts: [], inert: true});
  await page.waitForFunction(() => actualCarousel.counts.at(-1) === 3 && actualCarousel.starts[0] === 3 && !actualCarousel.root.hasAttribute('inert'));
  await page.evaluate(() => {document.querySelector('#actual-viewport').style.width = '480px';});
  await page.waitForFunction(() => actualCarousel.counts.at(-1) === 2);
  const observed = await page.evaluate(() => ({counts: actualCarousel.counts, pages: actualCarousel.pages, starts: actualCarousel.starts}));
  assert.deepEqual(observed.counts.slice(0, 3), [null, 3, 2]);
  assert.deepEqual(observed.pages, []);
  assert.deepEqual(observed.starts, [3]);
  const stopped = await page.evaluate(() => {
    actualCarousel.stop();
    actualCarousel.controller.abort();
    if (!actualCarousel.root.isConnected || actualCarousel.root.controller != null) throw Error('Screen stop must release the connected root');
    const count = actualCarousel.counts.length;
    document.querySelector('#actual-viewport').style.width = '240px';
    return {count, starts: actualCarousel.starts};
  });
  await page.waitForTimeout(100);
  assert.deepEqual(await page.evaluate(() => ({count: actualCarousel.counts.length, starts: actualCarousel.starts})), stopped);
  const thrown = await page.evaluate(() => {
    const root = actualCarousel.root;
    try {
      carouselReadiness.beginCarouselPageAdmission(root, new AbortController().signal, () => { throw Error('initial observer failure'); }, undefined, carouselReadiness.createCarouselController);
    } catch (error) {
      if (root.controller != null) throw Error('Failed start retained its controller');
      return error.message;
    }
  });
  assert.equal(thrown, 'initial observer failure');
  await page.evaluate(() => {document.querySelector('#actual-viewport').style.width = '480px';});
  await page.waitForTimeout(100);
}));
