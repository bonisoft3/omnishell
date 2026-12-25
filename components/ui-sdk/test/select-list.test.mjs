import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {build} from 'esbuild';
import {chromium, expect} from '@playwright/test';

const bundle = await build({stdin: {contents: `import '@ui-sdk/web/select';import {mountControl} from './src/controls.js';import {controlProfiles} from './src/control-profiles.js';import {prepareHostDomOwnership} from '../../interpreter/dom-ownership.js';import {morphScreen} from '../../interpreter/screen.js';window.sdk={mountControl,controlProfiles,prepareHostDomOwnership,morphScreen};`, resolveDir: new URL('..', import.meta.url).pathname}, bundle: true, format: 'esm', platform: 'browser', write: false, minify: true});
const markup = `<section id="screen" class="screen"><ui-select id="choice"><ui-select-label id="label">Choose a person</ui-select-label><ui-select-trigger id="trigger"><button id="button"><ui-select-value id="value"></ui-select-value></button></ui-select-trigger><ui-select-content id="content"><ui-select-list id="options" data-live="people"><template data-item><ui-select-item value="{id}"><span data-text="label"></span></ui-select-item></template></ui-select-list></ui-select-content></ui-select><input hidden id="interaction-choice-commit"></section>`;
const html = `<!doctype html>${markup}<script type="module">import '/app.js';const screen=document.getElementById('screen'),root=document.getElementById('choice'),profile=sdk.controlProfiles.select;const declarations={choice:{dom:{profile:'ui-sdk/select-v1',opaque:profile.dom.opaque.map(target=>({root:'choice',...target})),effects:{presentation:profile.dom.presentation.map(target=>({root:'choice',...target})),focus:profile.dom.focus.map(target=>({root:'choice',...target})),selection:[]}}}};const list=document.getElementById('options');for(const [id,label]of [['ana','Ana'],['bea','Bea']]){const clone=list.querySelector('template').content.cloneNode(true);clone.querySelector('ui-select-item').setAttribute('value',id);clone.querySelector('span').textContent=label;list.append(clone);}sdk.prepareHostDomOwnership(screen,declarations,{authored:false});const row={id:'main',value:'["ana"]'},listeners=new Set(),commits=[];const store={answer:()=>[row],subscribe:(_table,listener)=>{listeners.add(listener);return()=>listeners.delete(listener)}};document.getElementById('interaction-choice-commit').addEventListener('change',event=>{row.value=event.target.value;commits.push(JSON.parse(row.value));for(const listener of listeners)listener();});const controller=new AbortController();const stop=sdk.mountControl(screen,{store,signal:controller.signal},{family:'select',name:'choice',element:'choice',static:{multiple:true,status:'loading'},binding:{table:'state',key:'main',field:'value'}});window.probe={screen,root,list,declarations,row,commits,stop,patch(value){row.value=JSON.stringify(value);for(const listener of listeners)listener();}};</script>`;

test('select list retains its listbox naming, status and IVM rows through a live morph', async () => {
  const server = createServer((request,response) => {response.writeHead(200,{'content-type':request.url==='/app.js'?'text/javascript':'text/html'});response.end(request.url==='/app.js'?bundle.outputFiles[0].text:html)});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({headless:true});
  try {
    const page=await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.locator('#choice[data-package-ready]').waitFor();
    await expect(page.locator('ui-select-list')).toHaveAttribute('role','listbox');
    await expect(page.locator('ui-select-list')).toHaveAttribute('aria-multiselectable','true');
    await expect(page.locator('ui-select-list')).toHaveAttribute('aria-busy','true');
    await page.locator('#button').click();
    const before=await page.evaluate(()=>Object.fromEntries(['id','role','data-slot','aria-labelledby','aria-label','aria-multiselectable','aria-busy'].map(name=>[name,probe.list.getAttribute(name)])));
    assert.ok(before['aria-labelledby']||before['aria-label']);
    const after=await page.evaluate(async source=>{
      const items=[...probe.list.querySelectorAll('ui-select-item')];
      const template=document.createElement('template');template.innerHTML=source.replace('Choose a person','Select a colleague');
      sdk.prepareHostDomOwnership(template.content.firstElementChild,probe.declarations);
      await sdk.morphScreen(probe.screen,template.content.firstElementChild);
      return {same:probe.list===document.querySelector('ui-select-list'),items:items.every((item,index)=>item===document.querySelectorAll('ui-select-list > ui-select-item')[index]),open:probe.root.open,attrs:Object.fromEntries(['id','role','data-slot','aria-labelledby','aria-label','aria-multiselectable','aria-busy'].map(name=>[name,probe.list.getAttribute(name)]))};
    },markup);
    assert.deepEqual(after,{same:true,items:true,open:true,attrs:before});
    await page.evaluate(()=>probe.patch(['bea']));
    await expect(page.locator('#choice')).toHaveJSProperty('value',['bea']);
    await expect(page.locator('ui-select-item[value="bea"]')).toHaveAttribute('aria-selected','true');
    assert.deepEqual(await page.evaluate(()=>probe.commits),[]);
    await page.evaluate(()=>probe.stop());
    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
    await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  }
});

// The trigger's text is written once per selection change, so a rename arriving
// from the data left a closed select showing the old name.
test('a closed select shows its selected item\'s new label', async () => {
  const labelled = html.replace('<ui-select-item value="{id}">', '<ui-select-item value="{id}" label="{label}">')
    .replace(".setAttribute('value',id);", ".setAttribute('value',id);clone.querySelector('ui-select-item').setAttribute('label',label);")
    .replace('multiple:true,', '');
  const server = createServer((request,response) => {response.writeHead(200,{'content-type':request.url==='/app.js'?'text/javascript':'text/html'});response.end(request.url==='/app.js'?bundle.outputFiles[0].text:labelled.replace(`value:'["ana"]'`, `value:'"ana"'`))});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({headless:true});
  try {
    const page=await browser.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.locator('#choice[data-package-ready]').waitFor();
    const rename=(id,label)=>page.evaluate(([id,label])=>document.querySelector(`ui-select-item[value="${id}"]`).setAttribute('label',label),[id,label]);
    await expect(page.locator('#value')).toHaveText('Ana');
    await rename('ana','Ana Lima');
    await expect(page.locator('#value')).toHaveText('Ana Lima');
    await rename('bea','Bea Costa');
    await expect(page.locator('#value')).toHaveText('Ana Lima');
    await page.locator('#button').click();
    await rename('ana','Ana Reis');
    await expect(page.locator('#value')).toHaveText('Ana Reis');
    await expect(page.locator('#choice')).toHaveJSProperty('open',true);
    await expect(page.locator('ui-select-item[value="ana"]')).toHaveAttribute('aria-selected','true');
    assert.deepEqual(await page.evaluate(()=>probe.commits),[]);
  } finally {
    await browser.close();
    await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  }
});
