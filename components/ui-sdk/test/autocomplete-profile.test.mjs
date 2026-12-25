import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {build} from 'esbuild';
import {chromium, expect} from '@playwright/test';
import {parseHTML} from 'linkedom';
import {autocompleteProfile as profile} from '../src/autocomplete-profile.js';
import {validateControlStructure} from '../src/controls.js';

const bundle = await build({stdin: {contents: `import '@ui-sdk/web/autocomplete';import {mountControl} from './src/controls.js';import {autocompleteProfile} from './src/autocomplete-profile.js';import {prepareHostDomOwnership} from '../../interpreter/dom-ownership.js';import {morphScreen} from '../../interpreter/screen.js';window.sdk={mountControl,autocompleteProfile,prepareHostDomOwnership,morphScreen};`, resolveDir: new URL('..', import.meta.url).pathname}, bundle: true, format: 'esm', platform: 'browser', write: false, minify: true,

});
const markup = `<section id="screen" class="screen"><ui-autocomplete id="search"><ui-autocomplete-label id="label">Destination</ui-autocomplete-label><ui-autocomplete-input id="input-part"><input id="input"></ui-autocomplete-input><ui-autocomplete-trigger id="trigger"><button id="button" aria-label="Suggestions">Show</button></ui-autocomplete-trigger><ui-autocomplete-content id="content"><ui-autocomplete-list id="options" data-live="cities"><template data-item><ui-autocomplete-item value="{id}" label="{label}"><span data-text="label"></span></ui-autocomplete-item></template></ui-autocomplete-list></ui-autocomplete-content></ui-autocomplete><input hidden id="interaction-search-commit"><button id="outside">Outside</button></section>`;
const html = `<!doctype html>${markup}<script type="module">import '/app.js';const screen=document.getElementById('screen'),root=document.getElementById('search'),p=sdk.autocompleteProfile;const declarations={search:{dom:{profile:'ui-sdk/autocomplete-proof',opaque:[],effects:{presentation:p.dom.presentation.map(target=>({root:'search',...target})),selection:p.dom.selection.map(target=>({root:'search',...target})),focus:p.dom.focus.map(target=>({root:'search',...target}))},document:p.dom.document}}};const list=document.getElementById('options');for(const [id,label]of [['oslo','Oslo'],['osaka','Osaka'],['rome','Rome']]){const item=list.querySelector('template').content.cloneNode(true);item.querySelector('ui-autocomplete-item').setAttribute('value',id);item.querySelector('ui-autocomplete-item').setAttribute('label',label);item.querySelector('span').textContent=label;list.append(item);}sdk.prepareHostDomOwnership(screen,declarations,{authored:false});const row={id:'main',value:'""'},listeners=new Set(),commits=[],choices=[];root.addEventListener('valuechange',event=>{if(event.detail.item)choices.push(event.detail.item)});const store={answer:()=>[row],subscribe:(_table,listener)=>{listeners.add(listener);return()=>listeners.delete(listener)}};document.getElementById('interaction-search-commit').addEventListener('change',event=>{row.value=event.target.value;commits.push(JSON.parse(row.value));for(const listener of listeners)listener();});let controller,stop;const mount=(config={})=>{controller=new AbortController();stop=sdk.mountControl(screen,{store,signal:controller.signal},{family:'autocomplete',name:'search',element:'search',static:config,binding:{table:'state',key:'main',field:'value'}})};mount();window.probe={screen,root,list,declarations,row,listeners,commits,choices,mount,get controller(){return controller},get stop(){return stop},patch(value){row.value=JSON.stringify(value);for(const listener of listeners)listener();}};</script>`;
async function fixture(run) {
  const server=createServer((request,response)=>{response.writeHead(200,{'content-type':request.url==='/app.js'?'text/javascript':'text/html'});response.end(request.url==='/app.js'?bundle.outputFiles[0].text:html)});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({headless:true});
  try {const page=await browser.newPage();page.setDefaultTimeout(5000);const errors=[];page.on('pageerror',error=>errors.push(error.message));await page.goto(`http://127.0.0.1:${server.address().port}`);assert.deepEqual(errors,[]);await page.locator('#search[data-package-ready]').waitFor();await run(page);assert.deepEqual(errors,[]);} finally {await browser.close();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
}

test('autocomplete proof is bounded to text state and in-place nonmodal suggestions', () => {
  assert.deepEqual(profile.state,{property:'value',event:'valuechange',codec:'string'});
  assert.deepEqual(profile.static.presentation.values,['popover']);
  assert.deepEqual(profile.static.modal.values,[false]);
  assert.deepEqual(profile.dom.opaque,[{part:'ui-autocomplete-empty',optional:true},{part:'ui-autocomplete-item-text',optional:true,many:true}]);
  const root=parseHTML(markup).document.querySelector('ui-autocomplete');
  validateControlStructure(root,profile);
  const label=root.querySelector('ui-autocomplete-label');
  label.setAttribute('for','outside');
  assert.throws(()=>validateControlStructure(root,profile),/declared control/);
  label.removeAttribute('for');
  root.setAttribute('container','body');
  assert.throws(()=>validateControlStructure(root,profile),/does not support/);
});

test('autocomplete typing, keyboard selection and external rows use one text binding', async () => fixture(async page => {
  await page.locator('ui-autocomplete-input input').fill('Os');
  await expect.poll(()=>page.evaluate(()=>JSON.parse(probe.row.value))).toBe('Os');
  await expect(page.locator('#search')).toHaveJSProperty('open',true);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect.poll(()=>page.evaluate(()=>JSON.parse(probe.row.value))).toMatch(/^Os(lo|aka)$/);
  await expect(page.locator('#search')).toHaveJSProperty('open',false);
  assert.equal(await page.evaluate(()=>probe.choices.length),1);
  const count=await page.evaluate(()=>probe.commits.length);
  await page.evaluate(()=>probe.patch('External text'));
  await expect(page.locator('ui-autocomplete-input input')).toHaveValue('External text');
  assert.equal(await page.evaluate(()=>probe.commits.length),count);
  const invalid=await page.evaluate(()=>{try{probe.patch({key:'oslo'});return null}catch(error){return error.message}});
  assert.match(invalid,/codec/);
}));

test('inline completion preserves its native selected suffix and accepts arbitrary external text', async () => fixture(async page => {
  await page.evaluate(()=>{probe.controller.abort();probe.mount({'inline-complete':true});});
  await page.locator('ui-autocomplete-input input').pressSequentially('Os');
  await expect(page.locator('ui-autocomplete-input input')).toHaveValue('Oslo');
  assert.deepEqual(await page.locator('ui-autocomplete-input input').evaluate(input=>[input.selectionStart,input.selectionEnd]),[2,4]);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Tab');
  await expect(page.locator('#search')).toHaveJSProperty('open',false);
  await page.evaluate(()=>probe.patch('Outside suggestions'));
  await expect(page.locator('ui-autocomplete-input input')).toHaveValue('Outside suggestions');
}));

test('autocomplete retains focused input, open suggestions and IVM rows through morph', async () => fixture(async page => {
  await page.locator('ui-autocomplete-input input').fill('Os');
  const result=await page.evaluate(async source=>{
    const input=document.querySelector('ui-autocomplete-input input'),list=probe.list,items=[...list.querySelectorAll('ui-autocomplete-item')];
    const held=probe.root.querySelectorAll('*');const before=[...held].map(node=>({node,attributes:Object.fromEntries([...node.attributes].filter(a=>a.name.startsWith('aria-')||['role','data-slot','hidden','id'].includes(a.name)).map(a=>[a.name,a.value]))}));
    const template=document.createElement('template');template.innerHTML=source.replace('Destination','Search destination');sdk.prepareHostDomOwnership(template.content.firstElementChild,probe.declarations);await sdk.morphScreen(probe.screen,template.content.firstElementChild);
    return{input:input===document.querySelector('ui-autocomplete-input input'),list:list===document.querySelector('ui-autocomplete-list'),rows:items.every(item=>item.isConnected),focus:document.activeElement===input,value:input.value,open:probe.root.open,lost:before.flatMap(({node,attributes})=>Object.entries(attributes).filter(([name,value])=>node.getAttribute(name)!==value).map(([name])=>node.localName+':'+name))};
  },markup);
  assert.deepEqual(result,{input:true,list:true,rows:true,focus:true,value:'Os',open:true,lost:[]});
}));

test('autocomplete abort closes a retained popup and reconnects with one subscription and commit', async () => fixture(async page => {
  await page.locator('ui-autocomplete-input input').fill('Os');
  await page.evaluate(()=>probe.controller.abort());
  await expect(page.locator('#search')).toHaveJSProperty('open',false);
  assert.equal(await page.evaluate(()=>probe.listeners.size),0);
  await page.locator('#outside').focus();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await expect(page.locator('#outside')).toBeFocused();
  await page.evaluate(()=>{probe.root.remove();probe.screen.prepend(probe.root);probe.patch('Rome');probe.mount();});
  await expect(page.locator('ui-autocomplete-input input')).toHaveValue('Rome');
  assert.equal(await page.evaluate(()=>probe.listeners.size),1);
  const count=await page.evaluate(()=>probe.commits.length);
  await page.locator('ui-autocomplete-input input').fill('New');
  await expect.poll(()=>page.evaluate(()=>probe.commits.length)).toBe(count+1);
}));

test('autocomplete cancellation before deferred popup work cannot move focus after abort', async () => fixture(async page => {
  await page.locator('ui-autocomplete-input input').focus();
  await page.evaluate(()=>{
    probe.root.open=true;
    probe.controller.abort();
    document.getElementById('outside').focus();
  });
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await expect(page.locator('#outside')).toBeFocused();
  await expect(page.locator('#search')).toHaveJSProperty('open',false);
  assert.equal(await page.evaluate(()=>probe.listeners.size),0);
}));


for(const lock of ['disabled','read-only']) test(`autocomplete ${lock} admits external rows quietly and still blocks user edits`, async () => fixture(async page => {
  await page.evaluate(lock=>{probe.controller.abort();probe.patch('Locked initial');probe.mount({[lock]:true});probe.events=[];probe.root.addEventListener('valuechange',event=>{probe.events.push(event.detail);event.preventDefault();},{signal:probe.controller.signal});},lock);
  const input=page.locator('ui-autocomplete-input input');
  await expect(input).toHaveValue('Locked initial');
  if(lock==='disabled') await expect(input).toBeDisabled();
  else await expect(input).toHaveJSProperty('readOnly',true);
  await input.focus();await page.keyboard.type('User edit');
  await expect(input).toHaveValue('Locked initial');
  await page.evaluate(()=>probe.patch('Locked external'));
  await expect(input).toHaveValue('Locked external');
  assert.deepEqual(await page.evaluate(()=>({commits:probe.commits,events:probe.events,open:probe.root.open})),{commits:[],events:[],open:false});
  if(lock==='disabled') await expect(input).toBeDisabled();
  else await expect(input).toHaveJSProperty('readOnly',true);
  await page.evaluate(()=>{probe.controller.abort();probe.mount();});
  await input.fill('Editable again');
  await expect.poll(()=>page.evaluate(()=>probe.commits)).toEqual(['Editable again']);
}));

test('autocomplete public imperative API preserves its reason while property writes stay event-silent', async () => fixture(async page => {
  const result=await page.evaluate(()=>{
    probe.stop();probe.root.disabled=true;const events=[];
    probe.root.addEventListener('valuechange',event=>events.push({value:event.detail.value,reason:event.detail.reason,source:event.detail.source}));
    probe.root.value='Property authority';
    const property={value:probe.root.value,events:events.length,disabled:probe.root.querySelector('input').disabled};
    const changed=probe.root.api.setValue('Controller authority');
    const refused=probe.root.api.setValue('User value',{reason:'input-change'});
    return{property,changed,refused,value:probe.root.value,events,disabled:probe.root.querySelector('input').disabled,open:probe.root.open};
  });
  assert.deepEqual(result,{property:{value:'Property authority',events:0,disabled:true},changed:true,refused:false,value:'Controller authority',events:[{value:'Controller authority',reason:'imperative',source:'programmatic'}],disabled:true,open:false});
}));

test('autocomplete reference labels remain static and confined even inside authored templates', () => {
  for(const source of [
    markup.replace('<ui-autocomplete-label id="label">','<ui-autocomplete-label data-live="labels" id="label">'),
    markup.replace('<ui-autocomplete-label id="label">Destination</ui-autocomplete-label>','<template><ui-autocomplete-label for="outside">Destination</ui-autocomplete-label></template>'),
    markup.replace('<ui-autocomplete-label id="label">Destination</ui-autocomplete-label>','<template><template><ui-autocomplete-label>Destination</ui-autocomplete-label></template></template>'),
  ]) assert.throws(()=>validateControlStructure(parseHTML(source).document.querySelector('ui-autocomplete'),profile),/reference parts must be static/);
  const ownReference=markup.replace('<ui-autocomplete-label id="label">','<ui-autocomplete-label id="label" for="input">');
  assert.doesNotThrow(()=>validateControlStructure(parseHTML(ownReference).document.querySelector('ui-autocomplete'),profile));
});
