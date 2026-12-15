import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {chromium, expect} from '@playwright/test';
import {serveSDKAsset} from './serve-runtime.mjs';

const html = `<!doctype html><link rel="stylesheet" href="/runtime.css"><section id="screen"><ui-checkbox data-ui-sdk-style id="choice" aria-label="Accept"></ui-checkbox><input hidden id="interaction-choice-commit"></section><script type="module">
import '/ui-sdk/controls/checkbox.js';
import {mountPackage} from '/control-runtime.js';
let value = 'false'; const callbacks = new Set();
const store = {answer: () => [{id:'main',value}],subscribe: (_table,callback) => {callbacks.add(callback); return () => callbacks.delete(callback);}};
const screen = document.querySelector('#screen');
screen.querySelector('#interaction-choice-commit').addEventListener('change', event => {value = event.target.value; for(const callback of callbacks) callback();});
const stop = mountPackage(screen,{store,signal:new AbortController().signal},{version:1,kind:'sdk-control',name:'choice',control:'checkbox',element:'choice',config:{},binding:{table:'draft',key:'main',field:'value'}});
window.probe = {stop,get value(){return value;}};
</script>`;

test('selected control artifact runs with shared chunks without registering unselected families', async () => {
  const server = createServer((request, response) => {
    if (serveSDKAsset(request, response)) return;
    response.writeHead(200, {'content-type':'text/html'});
    response.end(html);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({headless:true});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [], requests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => requests.push(new URL(request.url()).pathname));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.locator('[data-package-ready="true"]').waitFor();
    await page.getByRole('checkbox', {name:'Accept'}).click();
    await expect.poll(() => page.evaluate(() => probe.value)).toBe('true');
    await expect(page.getByRole('checkbox', {name:'Accept'})).toBeChecked();
    assert.equal(await page.evaluate(() => customElements.get('ui-slider') === undefined && customElements.get('ui-select') === undefined && customElements.get('ui-token-input') === undefined && customElements.get('ui-date-input') === undefined && customElements.get('ui-time-input') === undefined), true);
    assert.deepEqual(requests.filter(path => path.includes('/controls/')), ['/ui-sdk/controls/checkbox.js']);
    assert.deepEqual(errors, []);
    await page.evaluate(() => probe.stop());
  } finally {
    await browser.close();
    await new Promise((resolve,reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('checkbox selected closure omits temporal validators while temporal entries include them',async()=>{
  const manifest=JSON.parse(await readFile(new URL('../asset-manifest.json',import.meta.url),'utf8'));
  const text=async name=>(await Promise.all(manifest.controls[name].files.map(file=>readFile(new URL('../'+file,import.meta.url),'utf8')))).join('\n');
  assert.doesNotMatch(await text('checkbox'),/Temporal input requires a supported explicit locale/);
  for(const name of ['date-input','time-input'])assert.match(await text(name),/Temporal input requires a supported explicit locale/);
});

for(const name of ['date-input','time-input'])test(`${name} selected artifact registers its codec before mount`,async()=>{
  const date=name==='date-input';const value=date?'2024-02-29':'12:30';
  const config={locale:'en-US','hour-cycle':24,granularity:date?'day':'minute',...(date?{'reference-date':'2024-02-29'}:{})};
  const html=`<!doctype html><section id="screen"><ui-${name} id="temporal"></ui-${name}><input hidden id="interaction-temporal-commit"></section><script type="module">import '/ui-sdk/controls/${name}.js';import {mountPackage} from '/control-runtime.js';let value=${JSON.stringify(JSON.stringify(value))};const callbacks=new Set();const store={answer:()=>[{id:'main',value}],subscribe:(_table,callback)=>{callbacks.add(callback);return()=>callbacks.delete(callback)}};const screen=document.getElementById('screen');document.getElementById('interaction-temporal-commit').addEventListener('change',event=>{value=event.target.value;for(const callback of callbacks)callback();});const stop=mountPackage(screen,{store,signal:new AbortController().signal},{version:1,kind:'sdk-control',control:${JSON.stringify(name)},name:'temporal',element:'temporal',config:${JSON.stringify(config)},binding:{table:'state',key:'main',field:'value'}});window.probe={stop,get value(){return value;}};</script>`;
  const server=createServer((request,response)=>{if(serveSDKAsset(request,response))return;response.writeHead(200,{'content-type':'text/html'});response.end(html)});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const browser=await chromium.launch({headless:true});
  try{const page=await browser.newPage();page.setDefaultTimeout(5000);const errors=[];page.on('pageerror',error=>errors.push(error.message));await page.goto(`http://127.0.0.1:${server.address().port}`);await page.locator('[data-package-ready]').waitFor();await page.locator(`[segment="${date?'year':'minute'}"] input`).focus();await page.keyboard.press('ArrowUp');await expect.poll(()=>page.evaluate(()=>JSON.parse(probe.value))).toBe(date?'2025-02-28':'12:31');assert.deepEqual(errors,[]);await page.evaluate(()=>probe.stop());await expect(page.locator('[data-package-ready]')).toHaveCount(0);}finally{await browser.close();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
});

test('field-input selected artifact loads both fixed SDK entries and binds the nested input',async()=>{
  const html=`<!doctype html><section id="screen"><ui-field id="field"><ui-field-label id="field-label">Email</ui-field-label><ui-input id="text"><input id="native" type="email"></ui-input></ui-field><input hidden id="interaction-field-commit"></section><script type="module">import '/ui-sdk/controls/field-input.js';import {mountPackage} from '/control-runtime.js';let value='"ada@example.com"';const callbacks=new Set();const store={answer:()=>[{id:'main',value}],subscribe:(_table,callback)=>{callbacks.add(callback);return()=>callbacks.delete(callback)}};document.getElementById('interaction-field-commit').addEventListener('change',event=>{value=event.target.value;for(const callback of callbacks)callback();});const stop=mountPackage(document.getElementById('screen'),{store,signal:new AbortController().signal},{version:1,kind:'sdk-control',control:'field-input',name:'field',element:'field',config:{name:'email'},binding:{table:'state',key:'main',field:'value'}});window.probe={stop,get value(){return value;}};</script>`;
  const server=createServer((request,response)=>{if(serveSDKAsset(request,response))return;response.writeHead(200,{'content-type':'text/html'});response.end(html)});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const browser=await chromium.launch({headless:true});
  try{const page=await browser.newPage();page.setDefaultTimeout(5000);const errors=[];page.on('pageerror',error=>errors.push(error.message));await page.goto(`http://127.0.0.1:${server.address().port}`);await page.locator('#field[data-package-ready]').waitFor();assert.equal(await page.evaluate(()=>!!customElements.get('ui-field')&&!!customElements.get('ui-input')),true);await page.locator('#field-label').click();await expect(page.locator('#native')).toBeFocused();await page.locator('#native').fill('grace@example.com');await expect.poll(()=>page.evaluate(()=>JSON.parse(probe.value))).toBe('grace@example.com');assert.deepEqual(errors,[]);await page.evaluate(()=>probe.stop());await expect(page.locator('[data-package-ready]')).toHaveCount(0);}finally{await browser.close();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
});

test('label selected artifact pins its declared target without a state binding', async () => {
  const html = `<!doctype html><section id="screen"><ui-label id="label">Name</ui-label><input id="native"></section><script type="module">import '/ui-sdk/controls/label.js';import {mountPackage} from '/control-runtime.js';const stop=mountPackage(document.getElementById('screen'),{signal:new AbortController().signal},{version:1,kind:'sdk-control',control:'label',name:'label',element:'label',config:{},targets:{control:'native'}});window.probe={stop};</script>`;
  const server = createServer((request,response) => {
    if (serveSDKAsset(request,response)) return;
    response.writeHead(200,{'content-type':'text/html'});
    response.end(html);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser = await chromium.launch({headless:true});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.locator('#label[data-package-ready]').waitFor();
    await expect(page.locator('#native')).toHaveAttribute('aria-labelledby','label');
    await page.locator('#label').click();
    await expect(page.locator('#native')).toBeFocused();
    assert.equal(await page.evaluate(()=>customElements.get('ui-carousel')===undefined),true);
    await page.evaluate(()=>probe.stop());
    await expect(page.locator('#native')).not.toHaveAttribute('aria-labelledby',/./);
    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
    await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  }
});

test('resizable selected artifact admits exact layout after SDK reconciliation and disables on disposal', async () => {
  const html=`<!doctype html><style>#split{width:400px;height:80px}ui-resizable-handle{width:8px;height:80px}</style><section id="screen"><ui-resizable id="split"><ui-resizable-panel id="first" min-size="20"></ui-resizable-panel><ui-resizable-handle id="handle" aria-label="Resize"></ui-resizable-handle><ui-resizable-panel id="second" min-size="20"></ui-resizable-panel></ui-resizable><input hidden id="interaction-split-commit"></section><script type="module">import {createResizableController} from '/ui-sdk/controls/resizable.js';import {mountPackage} from '/control-runtime.js';let value='[60,40]';const listeners=new Set();const store={answer:()=>[{id:'main',value}],subscribe:(_table,listener)=>{listeners.add(listener);return()=>listeners.delete(listener)}};document.getElementById('interaction-split-commit').addEventListener('change',event=>{value=event.target.value;for(const listener of listeners)listener()});const stop=mountPackage(document.getElementById('screen'),{store,signal:new AbortController().signal,createResizableController},{version:1,kind:'sdk-control',control:'resizable',name:'split',element:'split',config:{},binding:{table:'state',key:'main',field:'value'}});window.probe={stop,listeners,get value(){return value}};</script>`;
  const server=createServer((request,response)=>{if(serveSDKAsset(request,response))return;response.writeHead(200,{'content-type':'text/html'});response.end(html)});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const browser=await chromium.launch({headless:true});
  try {
    const page=await browser.newPage();page.setDefaultTimeout(5000);const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.locator('#split[data-package-ready]').waitFor();
    await expect(page.locator('#split')).toHaveJSProperty('layout',[60,40]);
    await page.locator('#handle').focus();await page.keyboard.press('ArrowRight');
    await expect.poll(()=>page.evaluate(()=>JSON.parse(probe.value))).toEqual([61,39]);
    await page.evaluate(()=>probe.stop());
    await expect(page.locator('#split')).toHaveJSProperty('disabled',true);
    assert.equal(await page.evaluate(()=>probe.listeners.size),0);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
});

test('file and crop controllers release pending work across a connected screen restart', async () => {
  const source = `<section id="screen">
    <ui-file-input id="picker"><ui-file-input-dropzone><ui-file-input-trigger><button>Browse</button></ui-file-input-trigger></ui-file-input-dropzone></ui-file-input>
    <ui-image-cropper id="crop"><ui-image-cropper-viewport style="width:240px;height:150px"><ui-image-cropper-image><img alt="Cover"></ui-image-cropper-image><ui-image-cropper-selection></ui-image-cropper-selection></ui-image-cropper-viewport></ui-image-cropper>
  </section><script type="module">
    import {createFileInputController} from '/ui-sdk/controls/file-input.js';
    import {createImageCropperController} from '/ui-sdk/controls/image-cropper.js';
    import {mountPackage} from '/control-runtime.js';
    window.start = () => {
      const lifetime = new AbortController();
      for (const [control, element, config] of [['file-input','picker',{}], ['image-cropper','crop',{src:'cover.svg',mode:'frame'}]]) {
        mountPackage(document.querySelector('#screen'), {signal:lifetime.signal,createFileInputController,createImageCropperController}, {version:1,kind:'sdk-control',name:element,control,element,config});
      }
      return lifetime;
    };
    window.lifetime = start();
  </script>`;
  const server = createServer((request, response) => {
    if (serveSDKAsset(request, response)) return;
    if (request.url === '/cover.svg') {
      response.writeHead(200, {'content-type':'image/svg+xml'});
      response.end('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"/>');
      return;
    }
    response.writeHead(200, {'content-type':'text/html'});
    response.end(source);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(() => window.lifetime && document.querySelector('#crop').crop);
    const browse = () => Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', {name:'Browse'}).click(),
    ]).then(([chooser]) => chooser);
    const retiredChooser = await browse();
    await page.evaluate(() => { lifetime.abort(); window.lifetime = start(); });
    await retiredChooser.setFiles({name:'expired.txt', mimeType:'text/plain', buffer:Buffer.from('old')});
    const picked = () => page.locator('#picker').evaluate(root => root.value.map(file => file.name));
    assert.deepEqual(await picked(), []);
    const currentChooser = await browse();
    await currentChooser.setFiles({name:'current.txt', mimeType:'text/plain', buffer:Buffer.from('new')});
    assert.deepEqual(await picked(), ['current.txt']);
    await page.clock.install();
    const atStop = await page.evaluate(() => {
      const crop = document.querySelector('#crop'), picker = document.querySelector('#picker');
      window.lateEvents = [];
      crop.addEventListener('cropcommit', event => lateEvents.push(event.detail.reason));
      picker.addEventListener('change', () => lateEvents.push('file change'));
      crop.querySelector('ui-image-cropper-viewport').dispatchEvent(new WheelEvent('wheel', {bubbles:true,cancelable:true,deltaY:-30}));
      const transfer = new DataTransfer();
      transfer.items.add(new File(['test'], 'cover.txt'));
      picker.querySelector('ui-file-input-dropzone').dispatchEvent(new DragEvent('drop', {bubbles:true,cancelable:true,dataTransfer:transfer}));
      const active = [crop.api.getZoom() > 1, picker.value.length];
      lifetime.abort();
      const retired = [crop.isConnected, picker.isConnected, crop.controller == null, picker.controller == null, picker.value.length];
      window.lifetime = start();
      return {active, retired};
    });
    assert.deepEqual(atStop, {active:[true,1], retired:[true,true,true,true,0]});
    await page.clock.fastForward(500);
    assert.deepEqual(await page.evaluate(() => [document.querySelector('#crop').api.getZoom(), window.lateEvents]), [1, []]);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
