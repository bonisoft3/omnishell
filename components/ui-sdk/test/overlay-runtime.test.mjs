import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {chromium, expect} from '@playwright/test';
import {overlayProfiles,overlayLimitations} from '../src/overlay-profiles.js';

const names=Object.keys(overlayProfiles);
const entry=await build({
  stdin:{contents:`${names.map(name=>`import '@ui-sdk/web/${name}';`).join('')} import {mountControl,validateControlConfig} from './src/controls.js'; import {overlayProfiles} from './src/overlay-profiles.js'; import {hostDomScreen} from '../../interpreter/host-dom.js'; import {morphScreen} from '../../interpreter/screen.js'; import {parseMarkup} from '../../interpreter/markup.js'; import {bindScreenShortcuts} from "../../interpreter/screen-shortcuts.js"; window.overlay={bindScreenShortcuts,mountControl,validateControlConfig,overlayProfiles,hostDomScreen,morphScreen,parseMarkup};`,resolveDir:new URL('..',import.meta.url).pathname},
  bundle:true,format:'esm',platform:'browser',write:false,target:'es2022',minify:true,

});
const app=entry.outputFiles[0].text;
const content=name=>`<ui-${name}-content id="${name}-content" hidden>${['tooltip','hover-card'].includes(name)?'':`<ui-${name}-title id="${name}-title">${name} title</ui-${name}-title><ui-${name}-description id="${name}-description">Description</ui-${name}-description>`}<p id="${name}-text">Authored text</p>${name==='tooltip'?'':`<input id="${name}-input" aria-label="Note">`}${['tooltip','hover-card'].includes(name)?'':`<ui-${name}-close><button id="${name}-close">Close ${name}</button></ui-${name}-close>`}</ui-${name}-content>`;
const markup=`<section class="screen" data-screen="overlays" id="screen">${names.map(name=>`<button id="${name}-before">Before ${name}</button><ui-${name} id="${name}" data-ui-sdk-style><ui-${name}-trigger><button id="${name}-trigger">Open ${name}</button></ui-${name}-trigger>${['dialog','alert-dialog','drawer'].includes(name)?`<ui-${name}-backdrop id="${name}-backdrop" hidden></ui-${name}-backdrop>`:''}${name==='drawer'?`<ui-drawer-viewport id="drawer-viewport" hidden>${content(name)}</ui-drawer-viewport>`:content(name)}</ui-${name}><input hidden id="interaction-${name}-commit">`).join('')}</section>`;
const html=`<!doctype html><style>ui-dialog-content,ui-alert-dialog-content,ui-popover-content,ui-tooltip-content,ui-hover-card-content,ui-drawer-content{background:white;color:black;padding:16px;border:1px solid;max-width:350px}ui-dialog-content,ui-alert-dialog-content{position:fixed;inset:100px auto auto 100px}ui-drawer-content{height:250px;width:100%}ui-dialog-backdrop,ui-alert-dialog-backdrop,ui-drawer-backdrop{position:fixed;inset:0;background:#0003}ui-tooltip-content{max-width:200px}</style><button id="outside">Outside screen</button>${markup}<script type="module">import '/app.js'; const names=${JSON.stringify(names)}; const rows=Object.fromEntries(names.map(name=>[name,{id:name,value:'false'}]));const subscriptions=new Set();const commits=[];const store={answer:()=>Object.values(rows),subscribe:(_table,callback)=>{subscriptions.add(callback);return()=>subscriptions.delete(callback);}};const screen=document.getElementById('screen');const specs=Object.fromEntries(names.map(name=>[name,{family:name,name,element:name,binding:{table:'state',key:name,field:'value'},static:name==='tooltip'||name==='hover-card'?{delay:0,'close-delay':0}:{}}]));const declarations=Object.fromEntries(names.map(name=>{const p=overlay.overlayProfiles[name];return [name,{src:'shell/hatches/'+name+'.js',note:'Reviewed overlay fixture',dom:{profile:'ui-sdk/control-'+name+'-v1',opaque:p.dom.opaque.map(target=>({root:name,...target})),effects:{...Object.fromEntries(['presentation','focus','selection','scroll'].map(key=>[key,p.dom[key].map(target=>({root:name,...target}))])),document:p.dom.document}}}]}));const modules=Object.fromEntries(names.map(name=>['shell/hatches/'+name+'.js',{default:(screen,env)=>overlay.mountControl(screen,env,specs[name])}]));const host=await overlay.hostDomScreen({hatches:names},location.href,declarations,{hostDomModules:modules});host.prepare(screen,{authored:false});for(const name of names)document.getElementById('interaction-'+name+'-commit').addEventListener('change',event=>{rows[name].value=event.target.value;commits.push({name,value:JSON.parse(event.target.value)});for(const callback of subscriptions)callback();});host.start(screen,{store});window.probe={host,screen,store,specs,rows,commits,subscriptions,patch(name,value){rows[name].value=JSON.stringify(value);for(const callback of subscriptions)callback();}};</script>`;

async function fixture(run) {
  const server=createServer((request,response)=>{response.writeHead(200,{'content-type':request.url==='/app.js'?'text/javascript':'text/html'});response.end(request.url==='/app.js'?app:html);});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({headless:true});
  try {
    const page=await browser.newPage({reducedMotion:'reduce'});page.setDefaultTimeout(5000);
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(()=>document.querySelectorAll('[data-package-ready="true"]').length===6);
    await run(page);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
}

async function open(page,name) {
  if(name==='tooltip'||name==='hover-card') {await page.locator(`#${name}-before`).focus();await page.keyboard.press('Tab');}
  else await page.locator(`#${name}-trigger`).click();
  await expect.poll(()=>page.evaluate(name=>probe.rows[name].value,name)).toBe('true');
  await expect(page.locator(`#${name}-content`)).toBeVisible();
  const modal=await page.evaluate(name=>['dialog','alert-dialog','drawer'].includes(name)?probe.specs[name].static.modal!==false:name==='popover'&&probe.specs[name].static.modal===true,name);
  if(modal)await expect.poll(()=>page.evaluate(()=>document.getElementById('outside').inert)).toBe(true);
}
async function close(page,name) {
  if(name==='tooltip'||name==='hover-card') await page.locator('#outside').focus();
  else await page.locator(`#${name}-close`).click();
  await expect.poll(()=>page.evaluate(name=>probe.rows[name].value,name)).toBe('false');
  await expect(page.locator(`#${name}-content`)).toBeHidden();
}

test('overlay profiles declare bounded modal, focus, and positioned effects',()=>{
  assert.deepEqual(names,['dialog','alert-dialog','popover','tooltip','hover-card','drawer']);
  for(const [name,profile] of Object.entries(overlayProfiles)) {
    assert.equal(Object.isFrozen(profile),true);assert.deepEqual(profile.state,{property:'open',event:'openchange',codec:'boolean'});
    assert.deepEqual(profile.dom.opaque, name === "dialog" ? [{part:"ui-dialog-shortcut", scope:"ui-dialog", many:true, optional:true}] : []);
    assert.deepEqual(profile.lifecycle,[{property:'open',value:false}]);
    for(const key of ['container','anchor','onOpenChange','persistentElements'])assert.equal(profile.static[key],undefined);
    assert.equal(profile.dom.document.includes('modal-scroll-lock'),['dialog','alert-dialog','popover','drawer'].includes(name));
  }
  assert.deepEqual(overlayProfiles.drawer.static.driver.values,['pointer']);
  assert.ok(overlayLimitations.drawer.includes('snap-point bindings'));
});

for(const name of names) test(`${name} actual SDK interaction commits open, admits external rows without echo, and returns focus`,async()=>fixture(async page=>{
  await open(page,name);
  const first=await page.evaluate(()=>probe.commits.length);assert.equal(first,1);
  await page.evaluate(name=>probe.patch(name,false),name);
  await expect(page.locator(`#${name}-content`)).toBeHidden();
  assert.equal(await page.evaluate(()=>probe.commits.length),first);
  await page.locator('#outside').focus();
  await open(page,name);await close(page,name);
  assert.deepEqual(await page.evaluate(name=>probe.commits.filter(commit=>commit.name===name).map(commit=>commit.value),name),[true,true,false]);
  if(!['tooltip','hover-card'].includes(name))await expect(page.locator(`#${name}-trigger`)).toBeFocused();
}));

for(const name of names) test(`${name} host-DOM stop while open releases modal state and remounts the same authored content`,async()=>fixture(async page=>{
  await open(page,name);
  const result=await page.evaluate(name=>{
    probe.held=document.getElementById(name+'-content');
    const before=probe.commits.length;probe.host.stop();
    return {before,after:probe.commits.length,subscriptions:probe.subscriptions.size,ready:document.querySelectorAll('[data-package-ready]').length};
  },name);
  assert.equal(result.after,result.before);assert.equal(result.subscriptions,0);assert.equal(result.ready,0);
  await expect(page.locator(`#${name}-content`)).toBeHidden();
  await expect.poll(()=>page.evaluate(()=>document.querySelectorAll('[inert]').length)).toBe(0);
  await expect.poll(()=>page.evaluate(()=>document.documentElement.style.overflow+document.body.style.overflow)).toBe('');
  await page.evaluate(()=>{for(const row of Object.values(probe.rows))row.value='false';probe.host.start(probe.screen,{store:probe.store});});
  assert.equal(await page.evaluate(name=>probe.held===document.getElementById(name+'-content'),name),true);
  await page.locator('#outside').focus();await open(page,name);await close(page,name);
}));

for(const name of names) test(`${name} retains open state, authored descendants, and document modality through screen morph`,async()=>fixture(async page=>{
  await open(page,name);
  const result=await page.evaluate(async({name,markup})=>{
    const root=document.getElementById(name), content=document.getElementById(name+'-content');
    const held=[...content.querySelectorAll('[id]')];
    const beforeInert=[...probe.screen.querySelectorAll('[inert]')];
    const beforeCommits=probe.commits.length;
    const target=overlay.parseMarkup(document,markup.replaceAll('Authored text','Updated text')).firstElementChild;
    probe.host.prepare(target);await overlay.morphScreen(probe.screen,target);
    return {rootSame:root===document.getElementById(name),contentSame:content===document.getElementById(name+'-content'),childrenSame:held.every(node=>node.isConnected&&document.getElementById(node.id)===node),open:root.open,text:document.getElementById(name+'-text').textContent,inertCount:beforeInert.length,keptInert:beforeInert.every(node=>node.inert),beforeCommits,afterCommits:probe.commits.length};
  },{name,markup});
  assert.equal(result.rootSame,true);assert.equal(result.contentSame,true);assert.equal(result.childrenSame,true);assert.equal(result.open,true);assert.equal(result.text,'Updated text');assert.equal(result.keptInert,true);if(['dialog','alert-dialog','drawer'].includes(name))assert.ok(result.inertCount>0);assert.equal(result.beforeCommits,result.afterCommits);
  await close(page,name);
}));

for(const name of ['tooltip','hover-card']) test(`${name} abort and immediate remount cancel the previous pending hover opening`,async()=>fixture(async page=>{
  await page.clock.install();
  await page.evaluate(name=>{probe.host.stop();probe.specs[name].static.delay=200;probe.host.start(probe.screen,{store:probe.store});},name);
  await page.locator(`#${name}-trigger`).hover();
  await page.evaluate(()=>probe.host.stop());
  await page.clock.fastForward(1000);
  assert.deepEqual(await page.evaluate(name=>({open:document.getElementById(name).open,row:probe.rows[name].value,commits:probe.commits.length}),name),{open:false,row:'false',commits:0});
  await page.mouse.move(0,0);
  await page.evaluate(()=>probe.host.start(probe.screen,{store:probe.store}));
  await page.locator(`#${name}-trigger`).hover();
  await page.evaluate(()=>{probe.host.stop();probe.host.start(probe.screen,{store:probe.store});});
  await page.clock.fastForward(1000);
  assert.deepEqual(await page.evaluate(name=>({open:document.getElementById(name).open,row:probe.rows[name].value,commits:probe.commits.length}),name),{open:false,row:'false',commits:0});
}));

test('hover-card keeps keyboard focus across an immediate remount without opening from the previous focus', async () => fixture(async page => {
  await page.clock.install();
  await page.evaluate(() => {
    probe.host.stop();
    probe.specs['hover-card'].static.delay = 200;
    probe.host.start(probe.screen, {store: probe.store});
  });
  await page.keyboard.press('Tab');
  const trigger = page.locator('#hover-card-trigger');
  await trigger.focus();
  await page.evaluate(() => {
    probe.host.stop();
    probe.host.start(probe.screen, {store: probe.store});
  });
  await page.clock.fastForward(500);
  await expect(trigger).toBeFocused();
  assert.deepEqual(await page.evaluate(() => [document.getElementById('hover-card').open, probe.rows['hover-card'].value]), [false, 'false']);
  await trigger.blur();
  await trigger.focus();
  await page.clock.fastForward(500);
  await expect(page.locator('#hover-card')).toHaveJSProperty('open', true);
}));

test('overlay cleanup never restores focus to a removed trigger',async()=>fixture(async page=>{
  await open(page,'dialog');
  await page.evaluate(()=>{
    const trigger=document.getElementById('dialog-trigger');const focus=trigger.focus;
    probe.focusedDetached=false;trigger.focus=function(...args){if(!this.isConnected)probe.focusedDetached=true;return focus.apply(this,args);};
    trigger.remove();probe.host.stop();
  });
  await expect(page.locator('#dialog-content')).toBeHidden();
  assert.equal(await page.evaluate(()=>probe.focusedDetached),false);
  assert.equal(await page.evaluate(()=>document.activeElement.isConnected),true);
}));


for(const [name,modal] of [['dialog',true],['alert-dialog',true],['popover',false],['drawer',true]]) test(`${name} declares and applies its document modality`,async()=>fixture(async page=>{
  await open(page,name);
  await expect.poll(()=>page.evaluate(()=>({inert:document.getElementById('outside').inert,locked:document.documentElement.style.overflow==='hidden'||document.body.style.overflow==='hidden'}))).toEqual({inert:modal,locked:modal});
  if(modal) {
    await page.locator(`#${name}-close`).focus();await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(name=>document.getElementById(name+'-content').contains(document.activeElement),name),true);
  }
  await close(page,name);
}));

for(const [name,modal] of [['dialog',false],['popover',true],['drawer',false]]) test(`${name} explicitly configured modality changes document effects without changing the binding`,async()=>fixture(async page=>{
  await page.evaluate(({name,modal})=>{probe.host.stop();probe.specs[name].static.modal=modal;probe.host.start(probe.screen,{store:probe.store});},{name,modal});
  await open(page,name);
  await expect.poll(()=>page.evaluate(()=>({inert:document.getElementById('outside').inert,locked:document.documentElement.style.overflow==='hidden'||document.body.style.overflow==='hidden'}))).toEqual({inert:modal,locked:modal});
  await close(page,name);
}));

for(const name of ['dialog','alert-dialog','drawer']) test(`${name} includes newly inserted outside nodes in modality and restores authored inert on close`,async()=>fixture(async page=>{
  const initial=markup.replace('</section>','<aside id="authored-inert" inert>Authored inactive content</aside></section>');
  await page.evaluate(async markup=>{
    const target=overlay.parseMarkup(document,markup).firstElementChild;
    probe.host.prepare(target);await overlay.morphScreen(probe.screen,target);
  },initial);
  await open(page,name);
  await page.evaluate(async markup=>{
    const target=overlay.parseMarkup(document,markup).firstElementChild;
    probe.host.prepare(target);await overlay.morphScreen(probe.screen,target);
  },initial.replace('</section>','<button id="fresh-outside">New outside control</button></section>'));
  await expect.poll(()=>page.evaluate(()=>document.getElementById('fresh-outside').inert)).toBe(true);
  await close(page,name);
  await expect.poll(()=>page.evaluate(()=>({fresh:document.getElementById('fresh-outside').inert,outside:document.getElementById('outside').inert,authored:document.getElementById('authored-inert').inert}))).toEqual({fresh:false,outside:false,authored:true});
}));

test('nested modals retain reference-counted inert ownership after insertion and inner close',async()=>fixture(async page=>{
  await page.evaluate(()=>{
    const authored=document.createElement('aside');authored.id='nested-authored-inert';authored.inert=true;probe.screen.append(authored);
    document.getElementById('dialog-content').append(document.getElementById('alert-dialog'));
  });
  await open(page,'dialog');
  await page.evaluate(()=>probe.patch('alert-dialog',true));
  await expect(page.locator('#alert-dialog-content')).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>!!document.getElementById('dialog-close').closest('[inert]'))).toBe(true);
  await page.evaluate(()=>{
    const outer=document.createElement('button');outer.id='nested-outer-fresh';outer.textContent='Outer content';document.getElementById('dialog-content').append(outer);
    const outside=document.createElement('button');outside.id='nested-outside-fresh';outside.textContent='Outside both';probe.screen.append(outside);
  });
  await expect.poll(()=>page.evaluate(()=>['nested-outer-fresh','nested-outside-fresh'].map(id=>document.getElementById(id).inert))).toEqual([true,true]);
  await close(page,'alert-dialog');
  await expect.poll(()=>page.evaluate(()=>['nested-outer-fresh','nested-outside-fresh','nested-authored-inert'].map(id=>document.getElementById(id).inert))).toEqual([false,true,true]);
  await close(page,'dialog');
  await expect.poll(()=>page.evaluate(()=>['nested-outer-fresh','nested-outside-fresh','nested-authored-inert'].map(id=>document.getElementById(id).inert))).toEqual([false,false,true]);
}));

test('nested same-family dialogs keep independent rows, owned parts, and live state through morph',async()=>fixture(async page=>{
  await page.evaluate(async()=>{
    probe.host.stop();
    const names=['outer','inner'];
    const part=name=>`<ui-dialog-trigger><button id="${name}-trigger">Open ${name}</button></ui-dialog-trigger><ui-dialog-content id="${name}-content" hidden><ui-dialog-title>${name}</ui-dialog-title><p id="${name}-text">Authored</p><ui-dialog-close><button id="${name}-close">Close ${name}</button></ui-dialog-close>${name==='outer'?`<ui-dialog id="inner"><article>${part('inner')}</article></ui-dialog>`:''}</ui-dialog-content>`;
    probe.nestedMarkup=`<section class="screen" id="screen" data-screen="overlays"><ui-dialog id="outer">${part('outer')}</ui-dialog>${names.map(name=>`<input hidden id="interaction-${name}-commit">`).join('')}</section>`;
    const profile=overlay.overlayProfiles.dialog;
    const declarations=Object.fromEntries(names.map(name=>[name,{src:`shell/hatches/${name}.js`,note:'Nested same-family fixture',dom:{profile:'dialog',opaque:[],effects:{...Object.fromEntries(['presentation','selection','focus','scroll'].map(key=>[key,profile.dom[key].map(target=>({root:name,...target}))])),document:profile.dom.document}}}]));
    const modules=Object.fromEntries(names.map(name=>[`shell/hatches/${name}.js`,{default:(screen,env)=>overlay.mountControl(screen,env,{family:'dialog',name,element:name,binding:{table:'state',key:name,field:'value'},static:{}})}]));
    probe.rows.outer={id:'outer',value:'false'};probe.rows.inner={id:'inner',value:'false'};probe.commits.length=0;
    const host=await overlay.hostDomScreen({hatches:names},location.href,declarations,{hostDomModules:modules});
    const target=overlay.parseMarkup(document,probe.nestedMarkup).firstElementChild;
    host.prepare(target);probe.screen.replaceWith(target);probe.screen=target;probe.host=host;
    for(const name of names)document.getElementById(`interaction-${name}-commit`).addEventListener('change',event=>{probe.commits.push({name,value:JSON.parse(event.target.value)});probe.patch(name,JSON.parse(event.target.value));});
    host.start(target,{store:probe.store});
  });
  for(const name of ['outer','inner']) {
    await page.locator(`#${name}-trigger`).click();
    await expect.poll(()=>page.evaluate(name=>probe.rows[name].value,name)).toBe('true');
    await expect(page.locator(`#${name}-content`)).toBeVisible();
  }
  assert.deepEqual(await page.evaluate(()=>probe.commits),[{name:'outer',value:true},{name:'inner',value:true}]);
  await expect.poll(()=>page.evaluate(()=>!!document.getElementById('outer-close').closest('[inert]'))).toBe(true);
  assert.deepEqual(await page.evaluate(async()=>{
    const held=['outer','inner','outer-content','inner-content'].map(id=>document.getElementById(id));
    const target=overlay.parseMarkup(document,probe.nestedMarkup.replaceAll('Authored','Updated')).firstElementChild;
    probe.host.prepare(target);await overlay.morphScreen(probe.screen,target);
    return held.map(node=>node===document.getElementById(node.id));
  }),[true,true,true,true]);
  await expect(page.locator('#inner-text')).toHaveText('Updated');
  await expect(page.locator('#inner-content')).toBeVisible();
  await page.locator('#inner-close').click();
  await expect.poll(()=>page.evaluate(()=>[probe.rows.outer.value,probe.rows.inner.value])).toEqual(['true','false']);
  await expect(page.locator('#outer-content')).toBeVisible();
  await page.locator('#outer-close').click();
  await expect.poll(()=>page.evaluate(()=>probe.rows.outer.value)).toBe('false');
  assert.deepEqual(await page.evaluate(()=>probe.commits),[{name:'outer',value:true},{name:'inner',value:true},{name:'inner',value:false},{name:'outer',value:false}]);
  await expect.poll(()=>page.evaluate(()=>document.querySelectorAll('[inert]').length)).toBe(0);
}));

test('dialog shortcuts are owned by the mounted screen even while the SDK remains connected', async () => fixture(async page => {
  await page.evaluate(() => {
    document.getElementById('dialog-trigger').parentElement.setAttribute('data-sdk-shortcut', 'alt+k');
    window.stopKeys = overlay.bindScreenShortcuts(probe.screen, () => true);
  });
  const trigger = page.locator('#dialog-trigger');
  const content = page.locator('#dialog-content');
  await expect(trigger).toHaveAttribute('aria-keyshortcuts', 'Alt+K');
  await page.locator('#outside').focus();
  const ignored = await page.evaluate(() => {
    const send = init => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles:true, cancelable:true, key:'k', altKey:true, ...init,
    }));
    const results = [send({repeat:true}), send({isComposing:true})];
    document.activeElement.addEventListener('keydown', e => e.preventDefault(), {once:true});
    send({});
    const button = document.getElementById('dialog-trigger');
    button.disabled = true;
    results.push(send({}));
    button.disabled = false;
    return results;
  });
  assert.deepEqual(ignored, [true,true,true]);
  await expect(content).toBeHidden();
  await page.locator('#outside').dispatchEvent('keydown', {key:'˚', code:'KeyK', altKey:true});
  await expect(content).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(content).toBeHidden();
  await page.evaluate(() => stopKeys());
  await page.keyboard.press('Alt+k');
  await expect(content).toBeHidden();
}));
