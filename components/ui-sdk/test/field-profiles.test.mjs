import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {chromium,expect} from '@playwright/test';
import {parseHTML} from 'linkedom';
import {fieldProfiles} from '../src/field-profiles.js';
import {validateControlStructure} from '../src/controls.js';
import {prepareHostDomOwnership} from '../../../interpreter/dom-ownership.js';

const profile=fieldProfiles['field-input'];
const bundle=await build({
 stdin:{contents:`import '@ui-sdk/web/field';import '@ui-sdk/web/input';import {fieldProfiles} from './src/field-profiles.js';import {mountControl} from './src/controls.js';import {prepareHostDomOwnership} from '../../interpreter/dom-ownership.js';import {morphScreen} from '../../interpreter/screen.js';import {parseMarkup} from '../../interpreter/markup.js';window.field={fieldProfiles,mountControl,prepareHostDomOwnership,morphScreen,parseMarkup};`,resolveDir:new URL('..',import.meta.url).pathname},bundle:true,format:'esm',platform:'browser',target:'es2022',write:false,minify:true,

});
const app=bundle.outputFiles[0].text;
const markup='<section id="screen" class="screen" data-screen="field"><ui-field id="field"><ui-field-label id="field-label">Email</ui-field-label><ui-input id="field-input"><input id="native" type="email" required></ui-input><ui-field-description id="description">We only use this to reply.</ui-field-description><ui-field-error id="missing" match="valueMissing">Enter an email.</ui-field-error><ui-field-error id="wrong-type" match="typeMismatch">Enter a valid email.</ui-field-error></ui-field><input hidden id="interaction-email-commit"><button id="outside">Outside</button></section>';
const declarations={email:{dom:{profile:'ui-sdk/control-field-input-v1',opaque:profile.dom.opaque.map(target=>({root:'field',...target})),effects:{...Object.fromEntries(['presentation','focus','selection','scroll'].map(key=>[key,profile.dom[key].map(target=>({root:'field',...target}))])),document:profile.dom.document}}}};
const html=`<!doctype html>${markup}<script type="module">import '/app.js';const screen=document.getElementById('screen'),declarations=${JSON.stringify(declarations)};field.prepareHostDomOwnership(screen,declarations,{authored:false});const row={id:'main',value:'"ada@example.com"'},callbacks=new Set(),commits=[];const store={answer:()=>[row],subscribe:(_table,callback)=>{callbacks.add(callback);return()=>callbacks.delete(callback)}};const spec={family:'field-input',name:'email',element:'field',static:{name:'email'},binding:{table:'draft',key:'main',field:'value'}};let controller,stop;const mount=()=>{controller=new AbortController();stop=field.mountControl(screen,{store,signal:controller.signal},spec);};document.getElementById('interaction-email-commit').addEventListener('change',event=>{row.value=event.target.value;commits.push(JSON.parse(event.target.value));for(const callback of callbacks)callback();});mount();window.probe={screen,declarations,row,callbacks,commits,spec,mount,get controller(){return controller},get stop(){return stop},patch(value){row.value=JSON.stringify(value);for(const callback of callbacks)callback();}};</script>`;
async function fixture(run,source=html){const server=createServer((request,response)=>{response.writeHead(200,{'content-type':request.url==='/app.js'?'text/javascript':'text/html'});response.end(request.url==='/app.js'?app:source)});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const browser=await chromium.launch({headless:true});try{const page=await browser.newPage();page.setDefaultTimeout(5000);const errors=[];page.on('pageerror',error=>errors.push(error.message));await page.goto(`http://127.0.0.1:${server.address().port}`);await page.locator('#field[data-package-ready]').waitFor();await run(page);assert.deepEqual(errors,[]);}finally{await browser.close();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}}

test('field-input is one enforced ownership composition, with a fixed nested state part',()=>{
 assert.deepEqual(profile.state,{part:'ui-input',property:'value',event:'valuechange',codec:'string'});assert.deepEqual(profile.additionalEntries,['@ui-sdk/web/input']);assert.equal(profile.operations,undefined);
 const screen=parseHTML(markup).document.firstElementChild;validateControlStructure(screen.querySelector('ui-field'),profile);prepareHostDomOwnership(screen,declarations);
 const conflict={...declarations,other:{dom:{profile:'independent-input-writer',opaque:[],effects:{presentation:[{root:'native',writes:['input-state'],attributes:['data-disabled']}]}}}};
 assert.throws(()=>prepareHostDomOwnership(screen,conflict),/conflicts/);
});

test('field-input rejects ambiguous, dynamic, and foreign controls before mounting',()=>{
 const root=source=>parseHTML(source).document.firstElementChild;
 for(const body of ['','<ui-input><input></ui-input><input>','<ui-input><input type="checkbox"></ui-input>','<section data-live="rows"><ui-input><input></ui-input></section>','<template><ui-input><input></ui-input></template>','<ui-input><input></ui-input><ui-select></ui-select>','<ui-input><input></ui-input><ui-field-label for="outside">Foreign</ui-field-label>'])assert.throws(()=>validateControlStructure(root(`<ui-field>${body}</ui-field>`),profile),/requires|does not support|must reference/);
});

test('field labels activate the native input and native invalid states select the matching authored error',async()=>fixture(async page=>{
 await expect(page.locator('#native')).toHaveAttribute('aria-labelledby','field-label');await expect(page.locator('#native')).toHaveAttribute('aria-describedby','description');await expect(page.locator('#native')).toHaveAttribute('name','email');
 await page.locator('#field-label').click();await expect(page.locator('#native')).toBeFocused();
 await page.locator('#native').fill('');await page.locator('#native').evaluate(input=>input.reportValidity());await expect(page.locator('#missing')).toBeVisible();await expect(page.locator('#wrong-type')).toBeHidden();await expect(page.locator('#native')).toHaveAttribute('aria-invalid','true');
 await page.locator('#native').fill('not-an-email');await expect(page.locator('#missing')).toBeHidden();await expect(page.locator('#wrong-type')).toBeVisible();
 await page.locator('#native').fill('grace@example.com');await expect.poll(()=>page.evaluate(()=>JSON.parse(probe.row.value))).toBe('grace@example.com');await expect(page.locator('#missing')).toBeHidden();await expect(page.locator('#wrong-type')).toBeHidden();
}));

test('field-input admits external rows and preserves association, editing and authored labels through morph',async()=>fixture(async page=>{
 await page.evaluate(()=>probe.patch('grace@example.com'));await expect(page.locator('#native')).toHaveValue('grace@example.com');await page.locator('#native').focus();
 const result=await page.evaluate(async markup=>{const input=document.getElementById('native'),label=document.getElementById('field-label');const target=field.parseMarkup(document,markup.replace('Email</ui-field-label>','Work email</ui-field-label>')).firstElementChild;field.prepareHostDomOwnership(target,probe.declarations);await field.morphScreen(probe.screen,target);return{same:input===document.getElementById('native'),focused:document.activeElement===input,labelSame:label===document.getElementById('field-label'),text:label.textContent,labelled:input.getAttribute('aria-labelledby'),described:input.getAttribute('aria-describedby'),value:input.value,commits:probe.commits.length};},markup);
 assert.deepEqual(result,{same:true,focused:true,labelSame:true,text:'Work email',labelled:'field-label',described:'description',value:'grace@example.com',commits:0});
}));

test('field-input aborts its binding and reconnects the same native control once',async()=>fixture(async page=>{
 await page.evaluate(()=>{probe.controller.abort();const root=document.getElementById('field');root.remove();probe.screen.prepend(root);probe.row.value='"return@example.com"';probe.mount();});await expect(page.locator('#native')).toHaveValue('return@example.com');await expect(page.locator('#native')).toHaveAttribute('aria-labelledby','field-label');assert.equal(await page.evaluate(()=>probe.callbacks.size),1);
 await page.locator('#native').fill('one@example.com');await expect.poll(()=>page.evaluate(()=>probe.commits)).toEqual(['one@example.com']);await page.evaluate(()=>probe.stop());assert.equal(await page.evaluate(()=>probe.callbacks.size),0);await page.locator('#native').fill('detached@example.com');assert.equal(await page.evaluate(()=>JSON.parse(probe.row.value)),'one@example.com');
}));

test('field config reset removes inherited disabled and preserves explicit invalid false',async()=>fixture(async page=>{
 await page.evaluate(()=>{probe.stop();probe.spec.static.disabled=true;probe.spec.static.invalid=true;probe.mount();});await expect(page.locator('#native')).toBeDisabled();await expect(page.locator('#native')).toHaveAttribute('aria-invalid','true');
 await page.evaluate(()=>{probe.stop();delete probe.spec.static.disabled;probe.spec.static.invalid=false;probe.mount();});await expect(page.locator('#native')).toBeEnabled();await expect(page.locator('#native')).not.toHaveAttribute('aria-invalid','true');
}));

test('field-input error leaves reject host bindings before SDK message generation',()=>{
 const screen=parseHTML(markup.replace('>Enter an email.</ui-field-error>',' data-text="{message}"></ui-field-error>')).document.firstElementChild;
 assert.throws(()=>prepareHostDomOwnership(screen,declarations),/opaque content conflicts|conflicting subtree-writing/);
});

test('field-input permits no error leaves and preserves their optional ownership boundary',async()=>{
 const source=html.replace(/<ui-field-error[^>]*>[^<]*<\/ui-field-error>/g,'');
 await fixture(async page=>{await page.locator('#field-label').click();await expect(page.locator('#native')).toBeFocused();await page.locator('#native').fill('no-error@example.com');await expect.poll(()=>page.evaluate(()=>JSON.parse(probe.row.value))).toBe('no-error@example.com');assert.equal(await page.locator('ui-field-error').count(),0);},source);
});

test('field-input owns generated native validation messages without replacing authored descriptions',async()=>{
 const source=html.replace('Enter an email.','');
 await fixture(async page=>{await page.locator('#native').fill('');await page.locator('#native').evaluate(input=>input.reportValidity());await expect(page.locator('#missing')).toBeVisible();await expect.poll(()=>page.locator('#missing').textContent()).not.toBe('');await expect(page.locator('#missing')).toHaveAttribute('data-message','');await expect(page.locator('#description')).toHaveText('We only use this to reply.');},source);
});

test('field-input references allow only the one owned native control and preserve nested-root boundaries',()=>{
 const root=source=>parseHTML(source).document.firstElementChild;
 const valid='<ui-field id="outer"><ui-field-label for="native">Name</ui-field-label><ui-input><input id="native"></ui-input></ui-field>';
 assert.doesNotThrow(()=>validateControlStructure(root(valid),profile));
 assert.throws(()=>validateControlStructure(root(valid.replace('for="native"','for="outside"')),profile),/must reference/);
 const nested=valid.replace('</ui-field>','<ui-field id="inner"><ui-field-label for="inner-native">Inner</ui-field-label><ui-input><input id="inner-native"></ui-input></ui-field></ui-field>');
 assert.doesNotThrow(()=>validateControlStructure(root(nested),profile));
});
