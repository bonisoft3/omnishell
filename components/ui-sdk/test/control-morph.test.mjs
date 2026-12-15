import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {chromium} from '@playwright/test';
import {parseHTML} from 'linkedom';
import {controlProfiles as nodeProfiles} from '../src/control-profiles.js';
import {markup, values} from './control-fixture.mjs';

const names = Object.keys(values);
function parts(root) {
  const all = [root, ...root.querySelectorAll('*')];
  for (const template of root.querySelectorAll('template')) all.push(...template.content.querySelectorAll('*'));
  return all;
}

function stampPartIds(source) {
  const {document} = parseHTML(source);
  for (const [name, profile] of Object.entries(nodeProfiles).filter(([name]) => names.includes(name))) {
    const root = document.getElementById(name);
    const selectors = [
      ...profile.interactiveParts,
      ...['opaque', 'presentation', 'focus', 'selection'].flatMap(key => profile.dom[key].flatMap(target => target.part ? [target.part] : [])),
    ];
    for (const part of parts(root)) {
      if (part === root || part.id || part.closest('template,[data-live]') || !selectors.some(selector => part.matches(selector))) continue;
      const path = [];
      let node = part;
      while (node !== root && node.parentElement) {
        path.unshift([...node.parentElement.children].indexOf(node));
        node = node.parentElement;
      }
      if (node !== root) continue;
      part.id = `interaction-${name}-part-${path.join('-')}`;
    }
  }
  return document.toString();
}

const stampedMarkup = stampPartIds(markup);
const entry = await build({
  stdin: {contents: `${['checkbox','switch','toggle','radio','segmented-control','tabs','accordion','collapsible','number-input','slider','rating','pagination','input','textarea','password-input','otp-input','listbox','select','progress','meter'].map(name => `import '@ui-sdk/web/${name}';`).join('')} import {mountControl} from './src/controls.js'; import {controlProfiles} from './src/control-profiles.js'; import {prepareHostDomOwnership} from '../../interpreter/dom-ownership.js'; import {morphScreen} from '../../interpreter/screen.js'; window.controlMorph = {mountControl,controlProfiles,prepareHostDomOwnership,morphScreen};`, resolveDir: new URL('..', import.meta.url).pathname},
  bundle: true, format: 'esm', platform: 'browser', write: false, target: 'es2022', minify: true,
});
const app = entry.outputFiles[0].text;
const authored = stampedMarkup.slice(stampedMarkup.indexOf('<section'));
const page = `<!doctype html>${stampedMarkup}<script type="module">import '/app.js'; const row={id:'main'}; const values=${JSON.stringify(values)}; for(const [name,value] of Object.entries(values))row[name.replaceAll('-','_')]=JSON.stringify(value); const store={answer:()=>[row],subscribe:()=>()=>{}}; const screen=document.querySelector('#screen'); const people=[{id:'ana',label:'Ana',badge:'Writer'},{id:'bea',label:'Bea',badge:'Editor'}]; for(const live of screen.querySelectorAll('[data-live="people"]')){const template=live.querySelector('template[data-item]');for(const person of people){const personRow=template.content.cloneNode(true);const item=personRow.querySelector('ui-listbox-item,ui-select-item');item.setAttribute('value',person.id);for(const text of personRow.querySelectorAll('[data-text]'))text.textContent=person[text.dataset.text];live.append(personRow)}} const profiles=Object.fromEntries(Object.entries(window.controlMorph.controlProfiles).filter(([name])=>name in values)); const declarations=Object.fromEntries(Object.entries(profiles).map(([name,p])=>[name,{dom:{profile:'ui-sdk/control-'+name+'-v1',opaque:p.dom.opaque.map(target=>({root:name,...target})),effects:{presentation:p.dom.presentation.map(target=>({root:name,...target})),focus:p.dom.focus.map(target=>({root:name,...target})),selection:p.dom.selection.map(target=>({root:name,...target}))}}}])); window.controlMorph.prepareHostDomOwnership(screen,declarations); const controller=new AbortController(); const config=name=>name==='slider'?{min:0,max:10}:name==='pagination'?{'page-count':3}:name==='progress'||name==='meter'?{min:0,max:1}:{}; for(const name of Object.keys(values))window.controlMorph.mountControl(screen,{store,signal:controller.signal},{family:name,name,element:name,binding:{table:'state',key:'main',field:name.replaceAll('-','_')},static:config(name)}); window.probe={screen,declarations};</script>`;

test('every reviewed control retains its upgraded interactive parts through an Omnishell morph', async () => {
  const server=createServer((request,response)=>{response.writeHead(200,{'content-type':request.url==='/app.js'?'text/javascript':'text/html'});response.end(request.url==='/app.js'?app:page)});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({headless:true});
  try {
    const page=await browser.newPage();
    const pageErrors=[];
    page.on('pageerror', error=>pageErrors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(() => document.querySelectorAll('[data-package-ready="true"]').length===20, {timeout: 5000});
    assert.deepEqual(pageErrors, []);
    await page.waitForTimeout(50);
    const result=await page.evaluate(async authored => {
      const {screen,declarations}=window.probe;
      const profiles=Object.fromEntries(Object.entries(window.controlMorph.controlProfiles).filter(([name])=>document.getElementById(name)));
      const attributeNames=target=>target?.attributes??[];
      const parts=profile=>new Set([
        ...profile.interactiveParts,
        ...profile.dom.selection.map(target=>target.part).filter(Boolean),
        ...profile.dom.presentation.map(target=>target.part).filter(Boolean),
        ...profile.dom.opaque.map(target=>target.part).filter(Boolean),
      ]);
      const hold=()=>Object.entries(profiles).flatMap(([family,profile])=>{
        const root=screen.querySelector('#'+CSS.escape(family));
        const candidates=[{part:':root',node:root,attributes:profile.dom.presentation.find(target=>!target.part)?.attributes??[]}];
        for(const part of parts(profile)) for(const node of root.querySelectorAll(part)) {
          const target=[...profile.dom.presentation,...profile.dom.opaque].find(target=>target.part===part);
          candidates.push({part,node,attributes:attributeNames(target)});
        }
        return candidates.map(({part,node,attributes})=>({family,part,node,attrs:attributes.map(name=>[name,node.getAttribute(name)])}));
      });
      const morph=async markup=>{
        const template=document.createElement('template');template.innerHTML=markup;const target=template.content.querySelector('#screen');
        window.controlMorph.prepareHostDomOwnership(target,declarations);
        await window.controlMorph.morphScreen(screen,target);
      };
      const verify=held=>held.map(({family,part,node,attrs})=>({family,part,connected:node.isConnected,same:[...screen.querySelectorAll('#'+CSS.escape(family)+' '+(part===':root'?'*':part))].includes(node)||(part===':root'&&screen.querySelector('#'+CSS.escape(family))===node),attrs:attrs.filter(([name,value])=>value!==null&&node.getAttribute(name)!==value)})).filter(result=>!result.connected||!result.same||result.attrs.length);
      const focused=screen.querySelector('#input input');
      focused.focus();
      const select=screen.querySelector('#select');
      const generated=[...screen.querySelectorAll('#otp-input ui-otp-input-slot, #select ui-select-value, #slider ui-slider-value, #progress ui-progress-value, #meter ui-meter-value')].map(node=>({node,text:node.textContent}));
      const first=hold();
      await morph(authored);
      const identical=verify(first);
      const second=hold();
      await morph(authored.replaceAll('Toggle','Toggle updated').replaceAll('People','People updated'));
      return {identical,labels:verify(second),authoredLabels:[screen.querySelector('#toggle button').textContent,screen.querySelector('#select ui-select-label').textContent],focused:document.activeElement===focused,selectValue:select.value,generated:generated.map(({node,text})=>({text,after:node.textContent,connected:node.isConnected}))};
    }, authored);
    assert.deepEqual(result.identical, []);
    assert.deepEqual(result.labels, []);
    assert.deepEqual(result.authoredLabels, ['Toggle updated', 'People updated']);
    assert.equal(result.focused, true);
    assert.equal(result.selectValue, 'ana');
    const rendered = result.generated.filter(value => value.text.length > 0);
    assert.equal(rendered.length, 5, JSON.stringify(result.generated));
    assert.ok(rendered.every(value => value.connected && value.after === value.text), JSON.stringify(result.generated));
  } finally {await browser.close();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
});
