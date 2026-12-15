import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {chromium} from '@playwright/test';
import {parseHTML} from 'linkedom';
import {ownsHostDomAttribute, prepareHostDomOwnership} from '../../../interpreter/dom-ownership.js';
import {validateControlStructure} from '../src/controls.js';
import {timelineProfile} from '../src/timeline-profile.js';

const bundle = await build({
  stdin: {contents: `import {timelineProfile} from './src/timeline-profile.js';import {mountControl} from './src/controls.js';import {prepareHostDomOwnership} from '../../interpreter/dom-ownership.js';import {morphScreen} from '../../interpreter/screen.js';window.host={timelineProfile,mountControl,prepareHostDomOwnership,morphScreen,load:()=>import("@ui-sdk/web/timeline")};`, resolveDir: new URL('..', import.meta.url).pathname},
  bundle: true, format: 'esm', platform: 'browser', write: false,

});
const markup = `<section class="screen" id="screen"><ui-timeline id="activity" aria-label="Activity">${['one','two','three'].map((key,index) => `<ui-timeline-item id="event-${key}" value="${key}"${index===1?' status="current"':''}><ui-timeline-marker></ui-timeline-marker><ui-timeline-connector></ui-timeline-connector><ui-timeline-title id="title-${key}">Event ${key}</ui-timeline-title><ui-timeline-time><time id="time-${key}" datetime="2026-11-30">Today</time></ui-timeline-time><ui-timeline-description id="description-${key}">Details ${key}</ui-timeline-description></ui-timeline-item>`).join('')}</ui-timeline></section>`;

test('timeline time target is accepted by the compiler ownership selector engine', () => {
  const {document} = parseHTML('<section id="screen"><ui-timeline id="activity"><ui-timeline-item><ui-timeline-time id="plain"></ui-timeline-time><ui-timeline-time id="wrapped"><time id="machine-time"></time></ui-timeline-time></ui-timeline-item></ui-timeline></section>');
  const target = timelineProfile.dom.presentation.find(target => target.part?.includes('ui-timeline-time'));
  const screen = document.querySelector('#screen');
  prepareHostDomOwnership(screen, {timeline: {dom: {profile: 'ui-sdk/timeline-v1', opaque: [], effects: {presentation: [{root: 'activity', ...target}], focus: []}}}});
  assert.equal(ownsHostDomAttribute(document.querySelector('#plain'), 'id'), true);
  assert.equal(ownsHostDomAttribute(document.querySelector('#machine-time'), 'id'), true);
  assert.equal(ownsHostDomAttribute(document.querySelector('#wrapped'), 'id'), false);
  assert.deepEqual(timelineProfile.forbiddenParts, [
    'ui-timeline-item[as-child], ui-timeline-marker[as-child], ui-timeline-connector[as-child], ui-timeline-title[as-child], ui-timeline-description[as-child]',
    'ui-timeline-item[for], ui-timeline-marker[for], ui-timeline-connector[for], ui-timeline-time[for], ui-timeline-title[for], ui-timeline-description[for]',
  ]);
  const escaped = parseHTML('<ui-timeline><ui-timeline-item as-child><a>Event</a></ui-timeline-item></ui-timeline>');
  assert.throws(() => validateControlStructure(escaped.document.firstElementChild, timelineProfile), /does not support.*as-child/);
  const detached = parseHTML('<ui-timeline><ui-timeline-time for="outside"></ui-timeline-time></ui-timeline>');
  assert.throws(() => validateControlStructure(detached.document.firstElementChild, timelineProfile), /does not support.*\[for\]/);
});

test('timeline keyboard, feed metadata and authored rows survive renderer morph and reconnect', async () => {
  const server = createServer((request,response) => {response.writeHead(200,{'content-type':request.url==='/app.js'?'text/javascript':'text/html'});response.end(request.url==='/app.js'?bundle.outputFiles[0].text:`<!doctype html>${markup}<script type="module" src="/app.js"></script>`);});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch();
  try {
    const page=await browser.newPage();page.setDefaultTimeout(5000);
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(()=>window.host);
    await page.evaluate(async ()=>{
      const {timelineProfile:profile}=host;
      const declarations={timeline:{dom:{profile:'ui-sdk/timeline-v1',opaque:[],effects:{presentation:profile.dom.presentation.map(target=>({root:'activity',...target})),focus:[{root:'activity',restore:'previous-connected'}]}}}};
      const screen=document.querySelector('#screen');
      host.prepareHostDomOwnership(screen,declarations);
      await host.load();
      let controller;
      const mount=()=>{controller=new AbortController();host.mountControl(screen,{signal:controller.signal},{family:'timeline',name:'activity',element:'activity',static:{feed:true}});};
      mount();window.probe={screen,declarations,mount,abort:()=>controller.abort()};
    });
    await page.waitForFunction(()=>document.querySelector('#event-two').getAttribute('tabindex')==='0');
    await page.locator('#event-two').focus();await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'event-three');
    await page.keyboard.press('Home');assert.equal(await page.evaluate(()=>document.activeElement.id),'event-one');
    await page.keyboard.press('PageDown');assert.equal(await page.evaluate(()=>document.activeElement.id),'event-two');
    const result=await page.evaluate(async source=>{
      const item=document.querySelector('#event-two');
      const snapshot=()=>({label:item.getAttribute('aria-labelledby'),description:item.getAttribute('aria-describedby'),role:item.getAttribute('role'),position:item.getAttribute('aria-posinset'),size:item.getAttribute('aria-setsize'),index:item.style.getPropertyValue('--timeline-index')});
      const before=snapshot();
      const template=document.createElement('template');template.innerHTML=source.replace('Event two','Updated event');
      host.prepareHostDomOwnership(template.content.firstElementChild,probe.declarations);
      await host.morphScreen(probe.screen,template.content.firstElementChild);
      const after=snapshot();
      return {before,after,same:item===document.querySelector('#event-two'),text:document.querySelector('#title-two')?.textContent,focus:document.activeElement.id};
    },markup);
    assert.equal(result.same,true);assert.equal(result.focus,'event-two');assert.deepEqual(result.after,result.before);
    assert.equal(result.before.role,'article');assert.equal(result.before.position,'2');assert.equal(result.before.size,'3');assert.equal(result.before.index,'1');
    assert.equal(result.text,'Updated event');assert.ok(result.before.label);assert.ok(result.before.description);
    await page.evaluate(async source=>{
      const template=document.createElement('template');template.innerHTML=source;
      template.content.querySelector('#event-one').remove();
      const fourth=template.content.querySelector('#event-three').cloneNode(true);
      for(const node of [fourth,...fourth.querySelectorAll('[id]')])node.id=node.id.replace('three','four');
      fourth.setAttribute('value','four');
      template.content.querySelector('#activity').append(fourth);
      host.prepareHostDomOwnership(template.content.firstElementChild,probe.declarations);
      await host.morphScreen(probe.screen,template.content.firstElementChild);
    },markup);
    await page.waitForFunction(()=>document.querySelector('#event-four')?.getAttribute('aria-posinset')==='3'&&document.querySelector('#event-two')?.getAttribute('aria-posinset')==='1');
    assert.equal(await page.locator('#event-one').count(),0);
    assert.equal(await page.locator('#event-four').getAttribute('aria-setsize'),'3');
    assert.equal(await page.locator('#event-two').getAttribute('data-first'),'');
    await page.locator('#event-two').focus();await page.keyboard.press('End');assert.equal(await page.evaluate(()=>document.activeElement.id),'event-four');
    await page.evaluate(()=>{probe.abort();const root=document.querySelector('#activity');root.remove();probe.screen.append(root);probe.mount();});
    await page.waitForFunction(()=>document.querySelector('#activity').dataset.packageReady==='true');
    await page.locator('#event-two').focus();await page.keyboard.press('ArrowDown');assert.equal(await page.evaluate(()=>document.activeElement.id),'event-three');
    await page.evaluate(()=>probe.abort());assert.equal(await page.locator('#activity').getAttribute('data-package-ready'),null);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
});
