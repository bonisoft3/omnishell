import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {chromium,expect} from '@playwright/test';
import {parseHTML} from 'linkedom';
import {labelProfile} from '../src/label-profile.js';
import {resolveControlTargets} from '../src/control-targets.js';
import {validateControlStructure} from '../src/controls.js';
import {prepareHostDomOwnership} from '../../../interpreter/dom-ownership.js';

const bundle=await build({stdin:{contents:`import '@ui-sdk/web/label';import '@ui-sdk/web/input';import {labelProfile} from './src/label-profile.js';import {controlProfiles} from './src/control-profiles.js';import {mountControl} from './src/controls.js';import {prepareHostDomOwnership} from '../../interpreter/dom-ownership.js';import {morphScreen} from '../../interpreter/screen.js';import {parseMarkup} from '../../interpreter/markup.js';window.label={labelProfile,controlProfiles,mountControl,prepareHostDomOwnership,morphScreen,parseMarkup};`,resolveDir:new URL('..',import.meta.url).pathname},bundle:true,format:'esm',platform:'browser',target:'es2022',write:false,minify:true,});
const app=bundle.outputFiles[0].text;
const markup='<section id="screen" class="screen" data-screen="label"><ui-label id="name-label"><span id="name-text">Name</span></ui-label><ui-input id="editor"><input id="name-input"></ui-input><input hidden id="interaction-editor-commit"><button id="outside">Outside</button></section>';
const html=`<!doctype html>${markup}<section id="foreign"></section><script type="module">import '/app.js';const screen=document.getElementById('screen');const p=label.labelProfile,q=label.controlProfiles.input;const declarations={naming:{dom:{profile:'ui-sdk/label-v1',opaque:[],effects:{presentation:[...p.dom.presentation.map(target=>({root:'name-label',...target})),{root:'name-input',...p.targets.control.presentation}],focus:[{root:'name-input'}]}}},editing:{dom:{profile:'ui-sdk/input-v1',opaque:[],effects:{presentation:q.dom.presentation.map(target=>({root:'editor',...target})),selection:q.dom.selection.map(target=>({root:'editor',...target})),focus:[{root:'editor'}]}}}};label.prepareHostDomOwnership(screen,declarations,{authored:false});const row={id:'main',value:'"Ada"'},callbacks=new Set(),commits=[];const store={answer:()=>[row],subscribe:(_table,callback)=>{callbacks.add(callback);return()=>callbacks.delete(callback)}};const specs={naming:{family:'label',name:'naming',element:'name-label',targets:{control:'name-input'},static:{}},editing:{family:'input',name:'editor',element:'editor',binding:{table:'state',key:'main',field:'value'},static:{}}};let controller,stopName,stopEdit;const mount=()=>{controller=new AbortController();stopName=label.mountControl(screen,{store,signal:controller.signal},specs.naming);stopEdit=label.mountControl(screen,{store,signal:controller.signal},specs.editing);};document.getElementById('interaction-editor-commit').addEventListener('change',event=>{row.value=event.target.value;commits.push(JSON.parse(row.value));for(const callback of callbacks)callback();});mount();window.probe={screen,declarations,specs,row,callbacks,commits,mount,get controller(){return controller},get stopName(){return stopName},get stopEdit(){return stopEdit},patch(value){row.value=JSON.stringify(value);for(const callback of callbacks)callback();}};</script>`;
async function fixture(run){const server=createServer((request,response)=>{response.writeHead(200,{'content-type':request.url==='/app.js'?'text/javascript':'text/html'});response.end(request.url==='/app.js'?app:html)});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const browser=await chromium.launch({headless:true});try{const page=await browser.newPage();page.setDefaultTimeout(5000);const errors=[];page.on('pageerror',error=>errors.push(error.message));await page.goto(`http://127.0.0.1:${server.address().port}`);await page.locator('#name-label[data-package-ready]').waitFor();await run(page);assert.deepEqual(errors,[]);}finally{await browser.close();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}}

const dom=source=>{const {document}=parseHTML(source);const screen=document.getElementById('screen');return {document,screen,root:document.getElementById('name-label')};};
test('label target slots are exact static native references and require no renderer dependency',()=>{
 const {screen,root}=dom(markup);assert.equal(resolveControlTargets(screen,root,labelProfile,{control:'name-input'}).control.id,'name-input');assert.deepEqual(resolveControlTargets(screen,root,{},undefined),{});
});
test('label refuses missing, ambiguous, dynamic, foreign and wrong-kind targets',()=>{
 const {screen,root}=dom(markup);for(const targets of [undefined,{},[],{control:'missing'},{control:'#name-input'},{control:'name-input',other:'outside'},{control:'outside'}])assert.throws(()=>resolveControlTargets(screen,root,labelProfile,targets));
 for(const source of [markup.replace('</section>','<input id="name-input"></section>'),markup.replace('<input id="name-input">','<div data-live="rows"><input id="name-input"></div>'),markup.replace('<input id="name-input">','<input id="name-input" type="checkbox">')]){const {screen,root}=dom(source);assert.throws(()=>resolveControlTargets(screen,root,labelProfile,{control:'name-input'}));}
 for(const source of [markup.replace('<ui-label id="name-label">','<ui-label id="name-label" for="foreign">'),markup.replace('<span id="name-text">Name</span>','<input>'),markup.replace('<span id="name-text">Name</span>','<ui-label><input></ui-label>')]){const {root}=dom(source);assert.throws(()=>validateControlStructure(root,labelProfile),/does not support/);}
});

test('label naming composes with input editing while independent naming writers conflict',()=>{
 const {screen}=dom(markup);const naming={dom:{profile:'label',opaque:[],effects:{presentation:[{root:'name-input',...labelProfile.targets.control.presentation}]}}};assert.throws(()=>prepareHostDomOwnership(screen,{one:naming,two:naming}),/conflicts/);
 const opaque={dom:{profile:'opaque',opaque:[{root:'editor'}],effects:{}}};assert.throws(()=>prepareHostDomOwnership(screen,{one:naming,opaque}),/component root|competing writer/);
 const sameRootOpaque={dom:{profile:'native-children',opaque:[{root:'name-input'}],effects:{}}};assert.doesNotThrow(()=>prepareHostDomOwnership(screen,{one:naming,sameRootOpaque}));
});

test('scoped label names and focuses a declared input without owning its row value',async()=>fixture(async page=>{
 await expect(page.locator('#name-input')).toHaveAttribute('aria-labelledby','name-label');await page.locator('#name-label').click();await expect(page.locator('#name-input')).toBeFocused();await page.locator('#name-input').fill('Grace');await expect.poll(()=>page.evaluate(()=>JSON.parse(probe.row.value))).toBe('Grace');
 await page.evaluate(()=>probe.patch('External'));await expect(page.locator('#name-input')).toHaveValue('External');assert.deepEqual(await page.evaluate(()=>probe.commits),['Grace']);
}));

test('scoped label disposal removes naming synchronously and remount restores one association',async()=>fixture(async page=>{
 const immediate=await page.evaluate(()=>{probe.stopName();return document.getElementById('name-input').getAttribute('aria-labelledby');});assert.equal(immediate,null);await page.locator('#outside').focus();await page.locator('#name-label').click();await expect(page.locator('#name-input')).not.toBeFocused();
 await page.evaluate(()=>{probe.controller.abort();probe.mount();});await expect(page.locator('#name-input')).toHaveAttribute('aria-labelledby','name-label');assert.equal(await page.evaluate(()=>probe.callbacks.size),1);
}));

test('scoped label cannot retarget an out-of-screen replacement with the same ID',async()=>fixture(async page=>{
 await page.evaluate(()=>{probe.retired=document.getElementById('name-input');probe.retired.remove();const replacement=document.createElement('input');replacement.id='name-input';document.getElementById('foreign').append(replacement);});
 await expect(page.locator('#foreign input')).not.toHaveAttribute('aria-labelledby',/./);await page.locator('#outside').focus();await page.locator('#name-label').click();await expect(page.locator('#name-input')).not.toBeFocused();
}));

test('moving a pinned target outside scope blocks activation synchronously and releases its name',async()=>fixture(async page=>{
 const active=await page.evaluate(()=>{document.getElementById('outside').focus();const target=document.getElementById('name-input');document.getElementById('foreign').append(target);document.getElementById('name-label').click();return document.activeElement.id;});assert.equal(active,'outside');await expect(page.locator('#foreign input')).not.toHaveAttribute('aria-labelledby',/./);
}));

test('replacement target is admitted only by a new scoped mount',async()=>fixture(async page=>{
 await page.evaluate(()=>{const old=document.getElementById('name-input');const replacement=old.cloneNode(false);replacement.removeAttribute('aria-labelledby');old.replaceWith(replacement);});await expect(page.locator('#name-input')).not.toHaveAttribute('aria-labelledby',/./);await page.locator('#outside').focus();await page.locator('#name-label').click();await expect(page.locator('#name-input')).not.toBeFocused();
 await page.evaluate(()=>{probe.controller.abort();label.prepareHostDomOwnership(probe.screen,probe.declarations,{authored:false});probe.mount();});await expect(page.locator('#name-input')).toHaveAttribute('aria-labelledby','name-label');await page.locator('#name-label').click();await expect(page.locator('#name-input')).toBeFocused();
}));

test('scoped label survives a normal stop-prepare-morph-start ownership renewal',async()=>fixture(async page=>{
 const result=await page.evaluate(async markup=>{const input=document.getElementById('name-input');const target=label.parseMarkup(document,markup.replace('>Name</span>','>Display name</span>')).firstElementChild;label.prepareHostDomOwnership(target,probe.declarations);probe.controller.abort();await label.morphScreen(probe.screen,target);probe.mount();return{same:input===document.getElementById('name-input'),text:document.getElementById('name-text').textContent};},markup);assert.deepEqual(result,{same:true,text:'Display name'});await expect(page.locator('#name-input')).toHaveAttribute('aria-labelledby','name-label');await page.locator('#name-label').click();await expect(page.locator('#name-input')).toBeFocused();
}));

test('scoped label respects the current native target disabled state', async () => fixture(async page => {
 await page.evaluate(()=>{const target=document.getElementById('name-input');target.disabled=true;document.getElementById('outside').focus();document.getElementById('name-label').click();});
 await expect(page.locator('#outside')).toBeFocused();
 await page.evaluate(()=>{document.getElementById('name-input').disabled=false;document.getElementById('name-label').click();});
 await expect(page.locator('#name-input')).toBeFocused();
}));
