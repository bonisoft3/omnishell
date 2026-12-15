import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {chromium, expect} from '@playwright/test';

const names = ['button','avatar','separator','toolbar','scroll-area'];
const markup = `<section id="screen" class="screen" data-screen="passive">
<ui-button id="button"><button id="action">Action</button></ui-button>
<ui-avatar id="avatar"><img id="photo" alt="Portrait"><ui-avatar-fallback id="fallback">AB</ui-avatar-fallback></ui-avatar>
<ui-separator id="separator"></ui-separator>
<ui-toolbar id="toolbar" aria-label="Tools"><ui-toolbar-button id="first-wrapper"><button id="first">First</button></ui-toolbar-button><ui-toolbar-input id="editor-wrapper"><input id="editor" value="word"></ui-toolbar-input><ui-toolbar-button id="last-wrapper"><button id="last">Last</button></ui-toolbar-button><ui-toolbar-separator id="tool-separator"></ui-toolbar-separator></ui-toolbar>
<ui-scroll-area id="scroll-area"><ui-scroll-area-viewport id="viewport" tabindex="0" style="height:80px;width:200px"><ui-scroll-area-content id="scroll-content"><span id="scroll-label">Scroll label</span><p id="scroll-row" data-text="{label}" style="height:400px">Authored content</p></ui-scroll-area-content></ui-scroll-area-viewport><ui-scroll-area-scrollbar id="scrollbar" orientation="vertical" style="width:8px"><ui-scroll-area-thumb id="thumb"></ui-scroll-area-thumb></ui-scroll-area-scrollbar><ui-scroll-area-scroll-to-end id="end-wrapper"><button id="end">Latest</button></ui-scroll-area-scroll-to-end></ui-scroll-area>
</section>`;
const entry = await build({stdin:{contents:`${[...names,'toggle'].map(name=>`import '@ui-sdk/web/${name}';`).join('')} import {mountControl} from './src/controls.js'; import {controlProfiles} from './src/control-profiles.js'; import {prepareHostDomOwnership} from '../../interpreter/dom-ownership.js'; import {morphScreen} from '../../interpreter/screen.js'; import {parseMarkup} from '../../interpreter/markup.js'; window.passive={mountControl,controlProfiles,prepareHostDomOwnership,morphScreen,parseMarkup};`,resolveDir:new URL('..',import.meta.url).pathname},bundle:true,format:'esm',platform:'browser',write:false,target:'es2022',minify:true});
const app=entry.outputFiles[0].text;
const html=`<!doctype html>${markup}<script type="module">import '/app.js'; const names=${JSON.stringify(names)}; const screen=document.getElementById('screen'); const specs=Object.fromEntries(names.map(name=>[name,{family:name,name,element:name,static:{}}])); const declarations=Object.fromEntries(names.map(name=>{const p=passive.controlProfiles[name];return [name,{dom:{profile:'ui-sdk/control-'+name+'-v1',opaque:p.dom.opaque.map(target=>({root:name,...target})),effects:Object.fromEntries(['presentation','focus','selection','scroll'].map(key=>[key,p.dom[key].map(target=>({root:name,...target}))]))}}]})); passive.prepareHostDomOwnership(screen,declarations); let controller; const stops=[]; const store={answer(){throw Error('Passive component read a row');},subscribe(){throw Error('Passive component subscribed to rows');}}; const mount=()=>{controller=new AbortController();for(const name of names)stops.push(passive.mountControl(screen,{store,signal:controller.signal},specs[name]));};mount();let actions=0;document.getElementById('button').addEventListener('action',()=>actions++);window.probe={screen,declarations,specs,mount,get controller(){return controller;},stops,get actions(){return actions;}};</script>`;

async function fixture(run) {
  const server=createServer((request,response)=>{
    if(request.url==='/app.js'){response.writeHead(200,{'content-type':'text/javascript'});response.end(app);return;}
    if(request.url==='/photo.svg'){response.writeHead(200,{'content-type':'image/svg+xml'});response.end('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="blue"/></svg>');return;}
    if(request.url==='/broken.svg'){response.writeHead(200,{'content-type':'image/svg+xml'});response.end('invalid image');return;}
    response.writeHead(200,{'content-type':'text/html'});response.end(html);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({headless:true});
  try {
    const page=await browser.newPage();page.setDefaultTimeout(5000);
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(()=>document.querySelectorAll('[data-package-ready="true"]').length===5);
    await run(page);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
}

test('passive controls execute native actions, roving focus, scrolling, and image fallback without row bindings', async()=>fixture(async page=>{
  await page.locator('#action').click();
  assert.equal(await page.evaluate(()=>probe.actions),1);
  await expect(page.locator('#separator')).toHaveAttribute('role','separator');
  await expect(page.locator('#separator')).toHaveAttribute('aria-orientation','horizontal');
  await page.locator('#first').focus();await page.keyboard.press('ArrowRight');
  await expect(page.locator('#editor')).toBeFocused();
  await page.locator('#editor').evaluate(input=>input.setSelectionRange(1,1));
  await page.keyboard.press('ArrowRight');await expect(page.locator('#editor')).toBeFocused();
  await page.locator('#editor').evaluate(input=>input.setSelectionRange(4,4));
  await page.keyboard.press('ArrowRight');await expect(page.locator('#last')).toBeFocused();
  await page.keyboard.press('ArrowRight');await expect(page.locator('#first')).toBeFocused();
  await expect(page.locator('#fallback')).toBeVisible();
  await page.locator('#photo').evaluate(img=>img.src='/photo.svg');
  await expect(page.locator('#avatar')).toHaveAttribute('data-loading-status','loaded');
  await expect(page.locator('#fallback')).toBeHidden();
  await page.locator('#photo').evaluate(img=>img.src='/broken.svg');
  await expect(page.locator('#avatar')).toHaveAttribute('data-loading-status','error');
  await expect(page.locator('#fallback')).toBeVisible();
  await page.locator('#end').click();
  await expect.poll(()=>page.locator('#viewport').evaluate(el=>el.scrollTop)).toBeGreaterThan(300);
  await expect(page.locator('#scroll-area')).toHaveAttribute('data-at-end','');
  await page.locator('#viewport').focus();await page.keyboard.press('Home');
  await expect.poll(()=>page.locator('#viewport').evaluate(el=>el.scrollTop)).toBe(0);
}));

test('passive ownership preserves SDK presentation and native interaction through morph and same-root remount', async()=>fixture(async page=>{
  await page.locator('#last').focus();
  await page.locator('#viewport').evaluate(el=>el.scrollTop=120);
  const result=await page.evaluate(async markup=>{
    const held=[...probe.screen.querySelectorAll('[id]')];const beforeScroll=document.getElementById('viewport').scrollTop;
    const target=passive.parseMarkup(document,markup.replace('Scroll label','Changed label').replace('width:200px','width:240px')).firstElementChild;
    passive.prepareHostDomOwnership(target,probe.declarations);
    await passive.morphScreen(probe.screen,target);
    return {identical:held.every(el=>el.isConnected&&document.getElementById(el.id)===el),focus:document.activeElement.id,scroll:document.getElementById('viewport').scrollTop,beforeScroll,width:document.getElementById('viewport').clientWidth,text:document.getElementById('scroll-label').textContent,boundText:document.getElementById('scroll-row').textContent,role:document.getElementById('separator').getAttribute('role')};
  },markup);
  assert.deepEqual(result,{identical:true,focus:'last',scroll:120,beforeScroll:120,width:240,text:'Changed label',boundText:'Authored content',role:'separator'});
  await page.evaluate(()=>{probe.controller.abort();for(const stop of probe.stops)stop();});
  assert.equal(await page.locator('[data-package-ready]').count(),0);
  await page.evaluate(()=>probe.mount());
  assert.equal(await page.locator('[data-package-ready="true"]').count(),5);
  await page.locator('#action').click();assert.equal(await page.evaluate(()=>probe.actions),1);
  await page.locator('#first').focus();await page.keyboard.press('End');await expect(page.locator('#last')).toBeFocused();
}));

test('stateless lifecycle rejects bindings and resets omitted static configuration on retained roots', async()=>fixture(async page=>{
  const result=await page.evaluate(()=>{
    probe.controller.abort();
    const signal=new AbortController().signal;
    let refused=false;
    try{passive.mountControl(probe.screen,{signal},{...probe.specs.separator,binding:{table:'x',key:'x',field:'x'}});}catch(error){refused=/no bindable state/.test(error.message);}
    const stop=passive.mountControl(probe.screen,{signal},{...probe.specs.separator,static:{orientation:'vertical',decorative:true}});
    const root=document.getElementById('separator');
    const before=[root.getAttribute('role'),root.getAttribute('data-orientation')];
    stop();passive.mountControl(probe.screen,{signal},probe.specs.separator);
    const after=[root.getAttribute('role'),root.getAttribute('data-orientation')];
    const aborted=new AbortController();aborted.abort();
    passive.mountControl(probe.screen,{signal:aborted.signal},probe.specs.avatar);
    return {refused,before,after,aborted:document.getElementById('avatar').hasAttribute('data-package-ready')};
  });
  assert.deepEqual(result,{refused:true,before:['none','vertical'],after:['separator','horizontal'],aborted:false});
}));


test('toolbar composes with a separately bound toggle without taking its state or children', async()=>fixture(async page=>{
  await page.evaluate(()=>{
    const toolbar=document.getElementById('toolbar');
    toolbar.insertAdjacentHTML('beforeend','<ui-toggle id="nested-toggle"><button id="nested-toggle-button">Nested</button></ui-toggle>');
    probe.screen.insertAdjacentHTML('beforeend','<input hidden id="interaction-nested-toggle-commit">');
    const profile=passive.controlProfiles.toggle;
    probe.declarations['nested-toggle']={dom:{profile:'ui-sdk/control-toggle-v1',opaque:[],effects:Object.fromEntries(['presentation','focus','selection','scroll'].map(key=>[key,profile.dom[key].map(target=>({root:'nested-toggle',...target}))]))}};
    passive.prepareHostDomOwnership(probe.screen,probe.declarations,{authored:false});
    const row={id:'main',value:'false'};let admit;
    const store={answer:()=>[row],subscribe:(_table,callback)=>{admit=callback;return()=>{};}};
    document.getElementById('interaction-nested-toggle-commit').addEventListener('change',event=>{row.value=event.target.value;admit();});
    passive.mountControl(probe.screen,{store,signal:probe.controller.signal},{family:'toggle',name:'nested-toggle',element:'nested-toggle',binding:{table:'state',key:'main',field:'value'},static:{}});
    probe.toggleRow=row;
  });
  await page.locator('#first').focus();await page.keyboard.press('End');
  await expect(page.locator('#nested-toggle-button')).toBeFocused();
  await page.keyboard.press('Space');
  assert.equal(await page.evaluate(()=>probe.toggleRow.value),'true');
  await expect(page.locator('#nested-toggle-button')).toHaveAttribute('aria-pressed','true');
  await page.keyboard.press('ArrowLeft');await expect(page.locator('#last')).toBeFocused();
  const source=markup.replace('</ui-toolbar>','<ui-toggle id="nested-toggle"><button id="nested-toggle-button">Nested updated</button></ui-toggle></ui-toolbar>').replace('</section>','<input hidden id="interaction-nested-toggle-commit"></section>');
  const result=await page.evaluate(async source=>{
    const root=document.getElementById('nested-toggle');const button=document.getElementById('nested-toggle-button');
    const target=passive.parseMarkup(document,source).firstElementChild;
    passive.prepareHostDomOwnership(target,probe.declarations);
    await passive.morphScreen(probe.screen,target);
    return {same:root===document.getElementById('nested-toggle')&&button===document.getElementById('nested-toggle-button'),value:root.pressed,text:button.textContent};
  },source);
  assert.deepEqual(result,{same:true,value:true,text:'Nested updated'});
  await page.locator('#nested-toggle-button').click();
  assert.equal(await page.evaluate(()=>probe.toggleRow.value),'false');
}));

test('button disabled keyboard behavior survives retained-root configuration changes', async()=>fixture(async page=>{
  await page.evaluate(()=>{
    probe.controller.abort();
    probe.buttonStop=passive.mountControl(probe.screen,{signal:new AbortController().signal},{...probe.specs.button,static:{disabled:true,'focusable-when-disabled':true}});
  });
  await expect(page.locator('#action')).toHaveAttribute('aria-disabled','true');
  await page.locator('#action').focus();await expect(page.locator('#action')).toBeFocused();
  await page.keyboard.press('Space');assert.equal(await page.evaluate(()=>probe.actions),0);
  await page.evaluate(()=>{probe.buttonStop();passive.mountControl(probe.screen,{signal:new AbortController().signal},probe.specs.button);});
  await page.locator('#action').click();assert.equal(await page.evaluate(()=>probe.actions),1);
  await expect(page.locator('#action')).not.toHaveAttribute('aria-disabled','true');
}));

test('scroll-area follows appended host content only while stick-to-end is active', async()=>fixture(async page=>{
  await page.evaluate(()=>{
    probe.controller.abort();
    probe.scrollStop=passive.mountControl(probe.screen,{signal:new AbortController().signal},{...probe.specs['scroll-area'],static:{'stick-to-end':true}});
  });
  await expect(page.locator('#scroll-area')).toHaveAttribute('data-at-end','');
  const previous=await page.locator('#viewport').evaluate(el=>el.scrollTop);
  await page.locator('#scroll-content').evaluate(el=>el.insertAdjacentHTML('beforeend','<p style="height:100px">New host row</p>'));
  await expect.poll(()=>page.locator('#viewport').evaluate(el=>el.scrollTop)).toBeGreaterThan(previous);
  await expect(page.locator('#scroll-area')).toHaveAttribute('data-at-end','');
  await page.evaluate(()=>{probe.scrollStop();passive.mountControl(probe.screen,{signal:new AbortController().signal},probe.specs['scroll-area']);});
  await page.locator('#viewport').evaluate(el=>el.scrollTop=100);
  await page.locator('#scroll-content').evaluate(el=>el.insertAdjacentHTML('beforeend','<p style="height:100px">Another host row</p>'));
  await expect.poll(()=>page.locator('#viewport').evaluate(el=>el.scrollHeight)).toBeGreaterThan(550);
  assert.equal(await page.locator('#viewport').evaluate(el=>el.scrollTop),100);
}));
