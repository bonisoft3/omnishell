import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {build} from 'esbuild';
import {chromium, expect} from '@playwright/test';
import {parseHTML} from 'linkedom';
import {ownsHostDomAttribute, prepareHostDomOwnership} from '../../../interpreter/dom-ownership.js';
import {parseControlValue, validateControlAdmission, validateControlStructure} from '../src/controls.js';
import {resizableProfile as profile} from '../src/resizable-profile.js';

const componentRoot = fileURLToPath(new URL('..', import.meta.url));
const bundle = await build({
  stdin: {contents: `import {createResizableController} from '@ui-sdk/web/resizable';import {mountControl} from './src/controls.js';import {resizableProfile} from './src/resizable-profile.js';import {prepareHostDomOwnership} from '../../interpreter/dom-ownership.js';import {morphScreen} from '../../interpreter/screen.js';window.resizable={createResizableController,mountControl,resizableProfile,prepareHostDomOwnership,morphScreen};`, resolveDir: componentRoot},
  bundle: true, format: 'esm', platform: 'browser', target: 'es2022', write: false, minify: true,
});

const markup = `<section id="screen"><ui-resizable id="split" aria-label="Workspace"><ui-resizable-panel id="files" default-size="50" min-size="20" max-size="80"><span id="files-label">Files</span></ui-resizable-panel><ui-resizable-handle id="divider" aria-label="Resize files"></ui-resizable-handle><ui-resizable-panel id="editor" default-size="50" min-size="20"><span id="editor-label">Editor</span></ui-resizable-panel></ui-resizable><input hidden id="interaction-split-commit"></section>`;
const declaration = {split: {dom: {profile: 'ui-sdk/resizable-v1', opaque: [], effects: {
  presentation: profile.dom.presentation.map(target => ({root: 'split', ...target})),
  focus: profile.dom.focus.map(target => ({root: 'split', ...target})),
}, document: profile.dom.document}}};
const application = `<!doctype html><style>#split{width:400px;height:120px}ui-resizable-panel{height:120px;overflow:hidden}#divider{display:block;width:8px;height:120px}</style>${markup}<script type="module">import '/app.js';const screen=document.querySelector('#screen'),declaration=${JSON.stringify(declaration)},root=document.querySelector('#split');resizable.prepareHostDomOwnership(screen,declaration,{authored:false});const row={id:'main',layout:'[50,50]'},subscribers=new Set(),commits=[];const store={answer:()=>[row],subscribe:(_table,listener)=>{subscribers.add(listener);return()=>subscribers.delete(listener)}};document.getElementById('interaction-split-commit').addEventListener('change',event=>{row.layout=event.target.value;commits.push(JSON.parse(row.layout));for(const listener of subscribers)listener();});const readiness=[];root.controller=resizable.createResizableController();const stopObservation=root.controller.subscribePanelCount(count=>readiness.push(count));let controller,stop;const mount=(config={})=>{controller=new AbortController();stop=resizable.mountControl(screen,{store,signal:controller.signal},{family:'resizable',name:'split',element:'split',static:config,binding:{table:'state',key:'main',field:'layout'}})};mount();window.probe={screen,declaration,row,subscribers,commits,root,mount,readiness,stopObservation,get controller(){return controller},get stop(){return stop},patch(value){row.layout=JSON.stringify(value);for(const listener of subscribers)listener()}};</script>`;

async function fixture(run, {initial=[50,50], abortImmediately=false, expectedError}={}) {
  const fixtureHtml=application.replace("layout:'[50,50]'",`layout:${JSON.stringify(JSON.stringify(initial))}`).replace('mount();window.probe=',abortImmediately?'mount();controller.abort();window.probe=':'mount();window.probe=');
  const server = createServer((request, response) => {
    response.writeHead(200, {'content-type': request.url === '/app.js' ? 'text/javascript' : 'text/html'});
    response.end(request.url === '/app.js' ? bundle.outputFiles[0].text : fixtureHtml);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    if(expectedError) await expect.poll(()=>errors.join(' ')).toMatch(expectedError);
    else assert.deepEqual(errors, []);
    if(!abortImmediately&&!expectedError) await page.locator('#split[data-package-ready]').waitFor();
    await run(page);
    if(expectedError){assert.equal(errors.length,1);assert.match(errors[0],expectedError)}
    else assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test('resizable profile confines persistence and names every vendor-written node and document effect', () => {
  assert.deepEqual(profile.state, {property: 'layout', event: 'layoutchange', commit: 'layoutcommit', codec: 'finite-number-array'});
  assert.deepEqual(profile.forbiddenRootAttributes, ['auto-save-id', 'default-layout', 'debug', 'as-child', 'controller', 'storage']);
  assert.deepEqual(profile.dom.document, ['ui-sdk-shared-styles', 'ui-sdk-resizable-cursor']);
  assert.match(profile.limitations.join(' '), /exact engine setter readback/);
  assert.match(profile.limitations.join(' '), /static alternating direct children/);
  assert.match(profile.limitations.join(' '), /auto-save-id, storage, controllers/);
  assert.match(profile.limitations.join(' '), /layout change and commit callbacks/);
  const {document} = parseHTML(markup);
  prepareHostDomOwnership(document.querySelector('#screen'), declaration);
  for (const [selector, attribute] of [['#split', 'data-dragging'], ['#files', 'data-collapsed'], ['#divider', 'aria-valuenow'], ['#divider', 'aria-controls']]) {
    assert.equal(ownsHostDomAttribute(document.querySelector(selector), attribute), true);
  }
});

test('pinned resizable engine commits only completed interactions, normalizes through its own layout engine, cleans cursor effects, and survives morph/reconnect', async () => fixture(async page => {
  await expect(page.locator('#split')).toHaveJSProperty('layout', [50, 50]);
  await expect(page.locator('#divider')).toHaveAttribute('aria-orientation', 'vertical');

  await page.locator('#divider').focus();
  await page.keyboard.down('ArrowRight');
  assert.equal(await page.evaluate(() => probe.commits.length), 0);
  await page.keyboard.up('ArrowRight');
  await expect.poll(() => page.evaluate(() => probe.commits.length)).toBe(1);
  assert.equal(await page.evaluate(() => JSON.parse(probe.row.layout).length), 2);

  const beforeExternal = await page.evaluate(() => probe.commits.length);
  const rejected=await page.evaluate(()=>{try{probe.patch([99,1]);return null}catch(error){return error.message}});
  assert.match(rejected,/cannot represent/);
  await expect.poll(() => page.evaluate(() => probe.root.layout)).toEqual([80, 20]);
  assert.equal(await page.evaluate(() => probe.commits.length), beforeExternal);
  await page.evaluate(()=>probe.patch([80,20]));

  const box = await page.locator('#divider').boundingBox();
  assert.ok(box);
  const committed = await page.evaluate(() => probe.commits.length);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 50, box.y + box.height / 2, {steps: 3});
  assert.equal(await page.evaluate(() => probe.commits.length), committed);
  await expect.poll(() => page.evaluate(() => [...document.adoptedStyleSheets].flatMap(sheet => [...sheet.cssRules].map(rule => rule.cssText)).join('\n'))).toMatch(/user-select\s*:\s*none/i);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => [...document.adoptedStyleSheets].flatMap(sheet => [...sheet.cssRules].map(rule => rule.cssText)).join('\n'))).not.toMatch(/iframe\s*\{\s*pointer-events\s*:\s*none/i);
  assert.equal(await page.evaluate(() => probe.commits.length), committed);

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 35, box.y + box.height / 2, {steps: 3});
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => probe.commits.length)).toBe(committed + 1);

  const result = await page.evaluate(async source => {
    const root = document.querySelector('#split');
    const files = document.querySelector('#files');
    const handle = document.querySelector('#divider');
    handle.focus();
    const template = document.createElement('template');
    template.innerHTML = source.replace('Files</span>', 'Updated files</span>');
    resizable.prepareHostDomOwnership(template.content.firstElementChild, probe.declaration);
    await resizable.morphScreen(probe.screen, template.content.firstElementChild);
    return {root: root === document.querySelector('#split'), files: files === document.querySelector('#files'), handle: handle === document.querySelector('#divider'), focus: document.activeElement === handle, text: document.querySelector('#files-label').textContent, layout: root.layout, now: handle.getAttribute('aria-valuenow'), controls: handle.getAttribute('aria-controls')};
  }, markup);
  assert.equal(result.root, true);
  assert.equal(result.files, true);
  assert.equal(result.handle, true);
  assert.equal(result.focus, true);
  assert.equal(result.text, 'Updated files');
  assert.equal(result.layout.length, 2);
  assert.ok(result.now);
  assert.equal(result.controls, 'files');

  const beforeRemount=await page.evaluate(()=>probe.commits.length);
  await page.evaluate(() => {probe.controller.abort();const root=document.querySelector('#split');root.remove();probe.screen.append(root);probe.mount();});
  await page.locator('#divider[role="separator"][tabindex="0"]').waitFor();
  await page.locator('#divider').focus();
  await page.keyboard.down('ArrowLeft');
  await page.keyboard.up('ArrowLeft');
  assert.equal(await page.evaluate(() => probe.subscribers.size), 1);
  await expect.poll(()=>page.evaluate(()=>probe.commits.length)).toBe(beforeRemount+1);
}));

test('exact external layout admission uses the pinned engine readback without duplicating sizing rules', async () => fixture(async page => {
  const result = await page.evaluate(() => {
    const admit = value => {
      probe.root.layout = value;
      const actual = probe.root.layout;
      if (actual.length !== value.length || !actual.every((size, index) => Object.is(size, value[index]))) throw Error('Resizable cannot represent its declared layout');
    };
    admit([60, 40]);
    const valid = probe.root.layout;
    let refusal;
    try { admit([99, 1]); } catch (error) { refusal = error.message; }
    const normalized = probe.root.layout;
    admit([50, 50]);
    return {valid, refusal, normalized, commits: probe.commits.length};
  });
  assert.deepEqual(result, {valid: [60, 40], refusal: 'Resizable cannot represent its declared layout', normalized: [80, 20], commits: 0});
}));

test('retained-root abort disables the SDK and releases drag cursor ownership synchronously', async () => fixture(async page => {
  const box = await page.locator('#divider').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 35, box.y + box.height / 2, {steps: 3});
  const result = await page.evaluate(() => {
    const cursorActive = () => [...document.adoptedStyleSheets].flatMap(sheet => [...sheet.cssRules].map(rule => rule.cssText)).some(rule => /iframe\s*\{\s*pointer-events\s*:\s*none/i.test(rule));
    const before = cursorActive();
    probe.controller.abort();
    const afterAbort = cursorActive();
    probe.root.disabled = true;
    return {before, afterAbort, afterDisable: cursorActive(), connected: probe.root.isConnected, subscriptions: probe.subscribers.size, dragging: probe.root.hasAttribute('data-dragging')};
  });
  assert.deepEqual(result, {before: true, afterAbort: false, afterDisable: false, connected: true, subscriptions: 0, dragging: false});
  await page.mouse.up();
  assert.equal(await page.evaluate(() => probe.commits.length), 0);
}));

test('disabling a retained resizable drains keyboard interaction before a new layout is admitted', async () => fixture(async page => {
  await page.locator('#divider').focus();
  await page.keyboard.down('ArrowRight');
  await page.evaluate(() => {
    probe.controller.abort();
    probe.patch([49, 51]);
    probe.mount();
    probe.late = [];
    probe.root.addEventListener('layoutcommit', event => probe.late.push(event.detail.value));
  });
  await page.keyboard.up('ArrowRight');
  assert.deepEqual(await page.evaluate(() => probe.late), []);
  await page.locator('#divider').focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => page.evaluate(() => probe.late)).toEqual([[50, 50]]);
  assert.deepEqual(await page.evaluate(() => probe.commits), [[50, 50]]);
}));

test('resizable shared admission validates finite snapshots and one value per static panel', () => {
  const root=parseHTML(markup).document.querySelector('ui-resizable');
  validateControlStructure(root,profile);
  const value=parseControlValue('resizable','[60,40]');
  assert.equal(Object.isFrozen(value),true);
  validateControlAdmission(root,profile,value);
  for(const source of ['null','60','[60,"40"]','[1e400,0]']) assert.throws(()=>parseControlValue('resizable',source),/codec/);
  assert.throws(()=>validateControlAdmission(root,profile,[100]),/structure/);
  for(const source of [
    markup.replace('<ui-resizable-handle id="divider" aria-label="Resize files"></ui-resizable-handle>',''),
    markup.replace('<ui-resizable-panel id="files"','<ui-resizable-panel data-live="rows" id="files"'),
    markup.replace('</ui-resizable>','<template><ui-resizable-panel></ui-resizable-panel></template></ui-resizable>'),
    markup.replace('<span id="files-label">Files</span>','<ui-resizable-panel></ui-resizable-panel>'),
  ]) assert.throws(()=>validateControlStructure(parseHTML(source).document.querySelector('ui-resizable'),profile),/static|templated/);
  const nested=markup.replace('<span id="files-label">Files</span>','<ui-resizable><ui-resizable-panel></ui-resizable-panel><ui-resizable-handle></ui-resizable-handle><ui-resizable-panel></ui-resizable-panel></ui-resizable>');
  assert.doesNotThrow(()=>validateControlStructure(parseHTML(nested).document.querySelector('ui-resizable'),profile));
});

test('resizable remount restores authored disabled configuration and admits external layout without echo', async () => fixture(async page => {
  await page.evaluate(()=>{probe.controller.abort();probe.mount();});
  await expect(page.locator('#split')).toHaveJSProperty('disabled',false);
  await page.evaluate(()=>probe.patch([60,40]));
  await expect(page.locator('#split')).toHaveJSProperty('layout',[60,40]);
  assert.equal(await page.evaluate(()=>probe.commits.length),0);
  await page.evaluate(()=>{probe.controller.abort();probe.mount({disabled:true});probe.patch([55,45]);});
  await expect(page.locator('#split')).toHaveJSProperty('disabled',true);
  await expect(page.locator('#split')).toHaveJSProperty('layout',[55,45]);
  await page.evaluate(()=>{probe.controller.abort();probe.mount();});
  await expect(page.locator('#split')).toHaveJSProperty('disabled',false);
  assert.equal(await page.evaluate(()=>probe.subscribers.size),1);
  await page.locator('#divider').focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(()=>page.evaluate(()=>probe.commits.length)).toBe(1);
}));

test('resizable observes real initial reconciliation and can abort before it admits a row', async () => fixture(async page => {
  assert.equal(await page.evaluate(()=>probe.readiness[0]),null);
  await expect.poll(()=>page.evaluate(()=>probe.readiness.at(-1))).toBe(2);
  assert.equal(await page.evaluate(()=>probe.root.hasAttribute('data-package-ready')),false);
  assert.equal(await page.evaluate(()=>probe.subscribers.size),0);
  assert.equal(await page.evaluate(()=>probe.root.hasAttribute('inert')),false);
  await page.evaluate(()=>{probe.patch([60,40]);probe.mount();});
  await page.locator('#split[data-package-ready]').waitFor();
  await expect(page.locator('#split')).toHaveJSProperty('layout',[60,40]);
  assert.equal(await page.evaluate(()=>probe.subscribers.size),1);
}, {abortImmediately:true}));

test('resizable initial normalized layout fails closed after real SDK reconciliation', async () => fixture(async page => {
  assert.equal(await page.evaluate(()=>probe.root.hasAttribute('data-package-ready')),false);
  assert.equal(await page.evaluate(()=>probe.root.hasAttribute('inert')),true);
  assert.equal(await page.evaluate(()=>probe.root.disabled),true);
  assert.equal(await page.evaluate(()=>probe.subscribers.size),0);
  await page.evaluate(()=>probe.controller.abort());
  assert.equal(await page.evaluate(()=>probe.root.hasAttribute('inert')),false);
}, {initial:[99,1],expectedError:/cannot represent/}));

test('resizable waits for changed panel structure and constraints on a retained root', async () => fixture(async page => {
  const remount=async(source,layout)=>{
    await page.evaluate(async({source,layout})=>{
      const root=probe.root;probe.controller.abort();
      const template=document.createElement('template');template.innerHTML=source;
      resizable.prepareHostDomOwnership(template.content.firstElementChild,probe.declaration);
      await resizable.morphScreen(probe.screen,template.content.firstElementChild);
      if(root!==document.querySelector('#split'))throw Error('Resizable root replaced');
      probe.patch(layout);probe.mount();
    },{source,layout});
    await page.locator('#split[data-package-ready]').waitFor();
    await expect(page.locator('#split')).toHaveJSProperty('layout',layout);
  };
  const three=markup.replace('</ui-resizable>','<ui-resizable-handle id="second-divider"></ui-resizable-handle><ui-resizable-panel id="preview" min-size="10"><span>Preview</span></ui-resizable-panel></ui-resizable>');
  await remount(three,[40,30,30]);
  await remount(markup,[60,40]);
  await remount(markup.replace('max-size="80"','max-size="60"'),[55,45]);
  assert.equal(await page.evaluate(()=>probe.subscribers.size),1);
  assert.deepEqual(await page.evaluate(()=>probe.commits),[]);
}));

test('resizable panel text and IVM content updates do not invalidate reconciled structure', async () => fixture(async page => {
  const result=await page.evaluate(async()=>{
    const before=probe.readiness.length;const panel=document.getElementById('files');
    const live=document.createElement('div');live.dataset.live='items';panel.append(live);
    for(const text of ['One','Two']){const row=document.createElement('span');row.textContent=text;live.append(row)}
    document.getElementById('files-label').textContent='Updated files';live.firstElementChild.textContent='Changed row';live.lastElementChild.remove();
    await new Promise(resolve=>queueMicrotask(resolve));
    return{ready:probe.root.hasAttribute('data-package-ready'),inert:probe.root.hasAttribute('inert'),notifications:probe.readiness.length-before,subscriptions:probe.subscribers.size,rows:live.textContent};
  });
  assert.deepEqual(result,{ready:true,inert:false,notifications:0,subscriptions:1,rows:'Changed row'});
}));
