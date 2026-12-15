import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {build} from 'esbuild';
import {chromium, expect} from '@playwright/test';
import {parseHTML} from 'linkedom';
import {ownsHostDomAttribute, prepareHostDomOwnership} from '../../../interpreter/dom-ownership.js';
import {validateControlStructure} from '../src/controls.js';
import {carouselProfile as profile} from '../src/carousel-profile.js';

const componentRoot = fileURLToPath(new URL('..', import.meta.url));
const bundle = await build({
  stdin: {contents: `import {createCarouselController} from '@ui-sdk/web/carousel';import {mountPackage} from './src/control-package.js';import {carouselProfile} from './src/carousel-profile.js';import {prepareHostDomOwnership} from '../../interpreter/dom-ownership.js';import {morphScreen} from '../../interpreter/screen.js';window.carousel={createCarouselController,mountPackage,carouselProfile,prepareHostDomOwnership,morphScreen};`, resolveDir: componentRoot},
  bundle: true, format: 'esm', platform: 'browser', target: 'es2022', write: false, minify: true,

});

const markup = `<section class="screen" id="screen"><ui-carousel id="gallery" aria-label="Featured"><ui-carousel-viewport id="viewport"><ui-carousel-content id="content"><ui-carousel-item id="slide-one"><span>Slide one</span></ui-carousel-item><ui-carousel-item id="slide-two"><span>Slide two</span></ui-carousel-item><ui-carousel-item id="slide-three"><span>Slide three</span></ui-carousel-item></ui-carousel-content></ui-carousel-viewport><ui-carousel-previous><button id="previous" aria-label="Previous"></button></ui-carousel-previous><ui-carousel-next><button id="next" aria-label="Next"></button></ui-carousel-next></ui-carousel><input hidden id="interaction-gallery-commit"></section>`;
const declaration = {gallery: {dom: {profile: 'ui-sdk/carousel-v1', opaque: [], effects: {
  presentation: profile.dom.presentation.map(target => ({root: 'gallery', ...target})),
  focus: profile.dom.focus.map(target => ({root: 'gallery', ...target})),
  selection: [], scroll: profile.dom.scroll.map(target => ({root: 'gallery', ...target})),
}, document: profile.dom.document}}};
const app = `<!doctype html><style>#viewport{width:240px;height:72px}#content>ui-carousel-item{width:240px;min-width:240px;height:72px}</style>${markup}<script type="module">import '/app.js';const screen=document.getElementById('screen'),declaration=${JSON.stringify(declaration)};carousel.prepareHostDomOwnership(screen,declaration,{authored:false});const row={id:'main',page:'1'},subscribers=new Set(),commits=[];const store={answer:()=>[row],subscribe:(_table,listener)=>{subscribers.add(listener);return()=>subscribers.delete(listener)}};const spec={version:1,kind:'sdk-control',control:'carousel',name:'gallery',element:'gallery',static:{},binding:{table:'draft',key:'main',field:'page'}};let controller,stop;const mount=()=>{controller=new AbortController();stop=carousel.mountPackage(screen,{store,signal:controller.signal,createCarouselController:carousel.createCarouselController},spec)};document.getElementById('interaction-gallery-commit').addEventListener('change',event=>{row.page=event.target.value;commits.push(JSON.parse(event.target.value));for(const listener of subscribers)listener()});mount();window.probe={screen,declaration,row,subscribers,commits,spec,mount,get controller(){return controller},get stop(){return stop},patch(page){row.page=JSON.stringify(page);for(const listener of subscribers)listener()}};</script>`;

async function fixture(run, source = app, expectedErrors = [], waitForReady = true) {
  const server = createServer((request, response) => {
    response.writeHead(200, {'content-type': request.url === '/app.js' ? 'text/javascript' : 'text/html'});
    response.end(request.url === '/app.js' ? bundle.outputFiles[0].text : source);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    if (waitForReady) await page.locator('#gallery[data-package-ready]').waitFor();
    await run(page);
    assert.deepEqual(errors, expectedErrors);
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test('carousel profile limits initial behavior to static authored slides and source-written state', () => {
  assert.deepEqual(profile.state, {property: 'page', event: 'pagechange', codec: 'number'});
  assert.deepEqual(profile.defaults, {playing: false, orientation: 'horizontal', align: 'start', 'slides-per-page': 1, loop: false, 'skip-snaps': false, 'drag-free': false, drag: false});
  assert.deepEqual(profile.interactiveParts, ['ui-carousel-previous button', 'ui-carousel-next button', 'ui-carousel-indicator button']);
  const {document} = parseHTML(markup);
  const root = document.querySelector('#gallery');
  validateControlStructure(root, profile);
  prepareHostDomOwnership(document.querySelector('#screen'), declaration);
  assert.equal(ownsHostDomAttribute(root, 'page'), true);
  assert.ok(profile.dom.presentation.find(target => target.part === 'ui-carousel-viewport').styles.includes('scroll-snap-type'));
  assert.equal(ownsHostDomAttribute(document.querySelector('#content'), 'aria-live'), true);
  assert.equal(ownsHostDomAttribute(document.querySelector('#slide-one'), 'aria-hidden'), true);
  assert.equal(ownsHostDomAttribute(document.querySelector('#next'), 'aria-controls'), true);
  for (const source of [
    markup.replace(/<ui-carousel-item[^]*?<\/ui-carousel-item>/g, ''),
    markup.replace('</ui-carousel>', '<ui-carousel-play-toggle><button></button></ui-carousel-play-toggle></ui-carousel>'),
    markup.replace('<ui-carousel-viewport', '<ui-carousel-viewport as-child'),
    markup.replace('<ui-carousel-item id="slide-one">', '<ui-carousel-item id="slide-one"><template><span>late</span></template>'),
  ]) assert.throws(() => validateControlStructure(parseHTML(source).document.querySelector('#gallery'), profile), /does not support|at least one/);
});

test('carousel commits buttons and keys once, admits external pages, and preserves authored slide identity through morph and reconnect', async () => fixture(async page => {
  await page.waitForFunction(() => document.querySelector('#gallery').api.getPageCount() === 3);
  await expect(page.locator('#gallery')).toHaveJSProperty('playing', false);
  await expect(page.locator('#gallery')).toHaveJSProperty('page', 1);
  await expect(page.locator('#viewport')).toHaveCSS('scroll-snap-type', 'x mandatory');
  await page.locator('#next').click();
  await expect.poll(() => page.evaluate(() => [probe.row.page, probe.commits])).toEqual(['2', [2]]);
  await expect(page.locator('#gallery')).toHaveJSProperty('page', 2);
  await page.locator('#viewport').focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => page.evaluate(() => [probe.row.page, probe.commits])).toEqual(['3', [2, 3]]);
  await page.evaluate(async source => {
    const template = document.createElement('template');
    template.innerHTML = source;
    template.content.querySelector('#slide-three').remove();
    carousel.prepareHostDomOwnership(template.content.firstElementChild, probe.declaration);
    await carousel.morphScreen(probe.screen, template.content.firstElementChild);
  }, markup);
  await page.waitForFunction(() => document.querySelector('#gallery').api.getPageCount() === 2 && probe.row.page === '2');
  assert.deepEqual(await page.evaluate(() => probe.commits), [2, 3, 2]);
  await page.evaluate(() => probe.patch(1));
  await expect(page.locator('#gallery')).toHaveJSProperty('page', 1);
  await page.evaluate(() => probe.patch(2));
  await expect(page.locator('#gallery')).toHaveJSProperty('page', 2);
  assert.deepEqual(await page.evaluate(() => probe.commits), [2, 3, 2]);

  const result = await page.evaluate(async source => {
    const root = document.querySelector('#gallery');
    const viewport = document.querySelector('#viewport');
    const two = document.querySelector('#slide-two');
    const next = document.querySelector('#next');
    const template = document.createElement('template');
    template.innerHTML = source.replace('Slide two', 'Updated slide two');
    carousel.prepareHostDomOwnership(template.content.firstElementChild, probe.declaration);
    await carousel.morphScreen(probe.screen, template.content.firstElementChild);
    await new Promise(resolve => setTimeout(resolve, 100));
    return {
      root: root === document.querySelector('#gallery'), viewport: viewport === document.querySelector('#viewport'), slide: two === document.querySelector('#slide-two'), next: next === document.querySelector('#next'),
      text: document.querySelector('#slide-two span').textContent, page: root.page,
      role: root.getAttribute('role'), controls: next.getAttribute('aria-controls'),
    };
  }, markup);
  assert.deepEqual(result, {root: true, viewport: true, slide: true, next: true, text: 'Updated slide two', page: 2, role: 'region', controls: 'content'});

  const reordered = await page.evaluate(async source => {
    const one = document.querySelector('#slide-one');
    const three = document.querySelector('#slide-three');
    const template = document.createElement('template');
    template.innerHTML = source;
    const content = template.content.querySelector('#content');
    content.insertBefore(content.querySelector('#slide-three'), content.firstElementChild);
    carousel.prepareHostDomOwnership(template.content.firstElementChild, probe.declaration);
    await carousel.morphScreen(probe.screen, template.content.firstElementChild);
    return {one: one === document.querySelector('#slide-one'), three: three === document.querySelector('#slide-three'), order: [...document.querySelectorAll('#content > ui-carousel-item')].map(item => item.id).join(','), page: document.querySelector('#gallery').page};
  }, markup);
  assert.deepEqual(reordered, {one: true, three: true, order: 'slide-three,slide-one,slide-two', page: 2});

  await page.evaluate(() => {probe.controller.abort();const root = document.querySelector('#gallery');root.remove();probe.screen.append(root);probe.patch(1);probe.mount()});
  await page.locator('#gallery[data-package-ready]').waitFor();
  await expect(page.locator('#gallery')).toHaveJSProperty('page', 1);
  assert.equal(await page.evaluate(() => probe.subscribers.size), 1);
  await page.locator('#next').click();
  await expect.poll(() => page.evaluate(() => probe.commits.at(-1))).toBe(2);
  await page.evaluate(() => probe.stop());
  assert.equal(await page.evaluate(() => probe.subscribers.size), 0);
}));

test('screen abort releases a connected carousel and restart replays the current row once', async () => fixture(async page => {
  const stopped = await page.evaluate(() => {
    const root = document.querySelector('#gallery');
    probe.controller.abort();
    probe.patch(2);
    document.querySelector('#viewport').style.width = '480px';
    return [root.isConnected, root.controller == null, probe.subscribers.size, root.page];
  });
  assert.deepEqual(stopped, [true, true, 0, 1]);
  await page.waitForFunction(() => document.querySelector('#gallery').api.getPageCount() === 2);
  await page.evaluate(() => probe.mount());
  await expect(page.locator('#gallery')).toHaveJSProperty('page', 2);
  assert.deepEqual(await page.evaluate(() => [probe.subscribers.size, probe.commits]), [1, []]);
  await page.locator('#viewport').focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => page.evaluate(() => probe.commits)).toEqual([1]);
}));

test('pinned carousel clamps integral pages to measured bounds but does not make fractional pages representable', async () => fixture(async page => {
  await page.waitForFunction(() => document.querySelector('#gallery').api.getPageCount() === 3);
  const result = await page.evaluate(() => {
    probe.stop();
    const root = document.querySelector('#gallery');
    root.page = 1;
    root.page = 0;
    const minimum = root.page;
    root.page = 99;
    const maximum = root.page;
    root.page = 1.5;
    return {minimum, maximum, fractional: root.page};
  });
  assert.deepEqual(result, {minimum: 1, maximum: 3, fractional: 3});
}));

test('an out-of-range initial row stays inert and never becomes ready after measurement', async () => fixture(async page => {
  await page.waitForFunction(() => document.querySelector('#gallery').hasAttribute('inert') && !document.querySelector('#gallery').dataset.packageReady);
  assert.equal(await page.evaluate(() => probe.subscribers.size), 0);
}, app.replace("page:'1'", "page:'99'"), ['Control binding value does not match its structure'], false));
