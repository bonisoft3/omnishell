import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {chromium, expect} from '@playwright/test';
import {controlProfiles} from '../src/control-profiles.js';
import {validateControlStructure} from '../src/controls.js';

const bundle = await build({
  stdin: {
    contents: `
      import {createToaster} from '@ui-sdk/web/toast';
      import {mountPackage} from './src/control-package.js';
      import {interpretScreen} from '../../interpreter/screen.js';
      window.terminal = {mountPackage, interpretScreen, createToaster};
    `,
    resolveDir: new URL('..', import.meta.url).pathname,
  },
  bundle: true, format: 'esm', platform: 'browser', target: 'es2022', write: false, minify: true,
});

const toastModule = await build({
  stdin: {contents: "import '@ui-sdk/web/toast';", resolveDir: new URL('..', import.meta.url).pathname},
  bundle: true, format: 'esm', platform: 'browser', target: 'es2022', write: false,
});

const {dom} = controlProfiles['row-toast'];
const at = targets => targets.map(target => ({repeated: 'saved', ...target}));
const hostDom = {saved: {kind: 'host-dom', note: 'Saved', src: 'shell/hatches/saved.js', dom: {profile: 'ui-sdk/control-row-toast-v1', opaque: at(dom.opaque), effects: {
  presentation: at(dom.presentation), focus: at(dom.focus), selection: [], scroll: [], output: [], document: dom.document,
}}}};

const html = rows => `<!doctype html><html><head><link rel="stylesheet" href="/sdk.css"></head><body data-ui-sdk-style><button id="outside">Outside</button><div id="mount"></div><script type="module">
import '/app.js';
const rows = ${JSON.stringify(rows)};
const subs = new Set(), patches = [];
let refuse = false;
const wake = () => { for (const fn of subs) fn({entity: 'view'}); };
const store = {
  async query() { return rows.map(row => ({...row})); },
  subscribe(_table, fn) { subs.add(fn); return () => subs.delete(fn); },
  async patch(_entity, list) {
    patches.push(...list);
    if (refuse) throw Object.assign(new Error('refused'), {name: 'NonRetriableError'});
    for (const {key, changes} of list) Object.assign(rows.find(row => row.id === key), changes);
    wake();
  },
};
const handle = await terminal.interpretScreen(document.getElementById('mount'), location.origin + '/',
  {screen: 'report', files: {html: 'screen.html', css: 'screen.css', handlers: ['shell/handlers/undo.js']}, hatches: ['saved']}, store, {}, {
    hostDom: ${JSON.stringify(hostDom)},
    hostDomModules: {'shell/hatches/saved.js': {default: (screen, env) =>
      terminal.mountPackage(screen, env, {version: 1, kind: 'sdk-control', name: 'saved', repeated: 'saved', control: 'row-toast', local: true, config: {align: 'center'}})}},
    cfg: {routes: [], schema: {view: {fields: []}}},
  });
window.probe = {handle, patches, refuse: value => { refuse = value; }, move: (id, changes) => { Object.assign(rows.find(row => row.id === id), changes); wake(); }};
</script></body></html>`;

const files = {
  '/app.js': ['text/javascript', bundle.outputFiles[0].text],
  '/vendor/ses.umd.min.js': ['text/javascript', await readFile(new URL('../../../interpreter/vendor/ses.umd.min.js', import.meta.url), 'utf8')],
  '/screen.css': ['text/css', ''],
  '/sdk.css': ['text/css', await readFile(new URL('../runtime.css', import.meta.url), 'utf8')],
  '/toast.js': ['text/javascript', toastModule.outputFiles[0].text],
  '/late': ['text/html', '<!doctype html><ui-toast-region><ui-toast hidden>Saved</ui-toast></ui-toast-region>'],
  '/shell/handlers/undo.js': ['text/javascript', `({event}) => ({updates: [{op: 'patch', id: event.id, row: {undone: true, open: false}}]})`],
};

async function onScreen(attributes, close, rows, check) {
  const screen = `<section class="screen" data-screen="report"><div data-live="view"><template data-item><article>
    <ui-toast-region data-sdk-repeated="saved" data-bind-open="{open}" align="center"><ui-toast ${attributes} hidden>
      <ui-toast-title data-text="{title}"></ui-toast-title><ui-toast-description><b data-text="{count}"></b> expenses</ui-toast-description>
      <button type="button" class="undo" data-on-click="undo">Undo</button>${close}
    </ui-toast></ui-toast-region></article></template></div></section>`;
  const server = createServer((request, response) => {
    const [type, content] = request.url === '/screen.html' ? ['text/html', screen] : files[request.url] ?? ['text/html', html(rows)];
    response.writeHead(200, {'content-type': type});
    response.end(content);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(() => window.probe).catch(error => { throw new Error(errors.join('\n'), {cause: error}); });
    await check(page, page.locator('ui-toast'), () => page.evaluate(() => probe.patches), (id, changes) => page.evaluate(([key, next]) => probe.move(key, next), [id, changes]));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

const row = open => ({id: 'r1', open, title: 'Report created', count: 3});
const x = '<ui-toast-close><button type="button" aria-label="Close">x</button></ui-toast-close>';

test('a row opens its toast, and closing it writes the row', () => onScreen('', x, [row(false)], async (page, toast, patches, move) => {
  await expect(toast).toBeHidden();
  await page.locator('#outside').focus();
  await move('r1', {open: true});
  await expect(toast).toBeVisible();
  await expect(toast).toContainText('Report created');
  await expect(toast).toContainText('3 expenses');
  // Read out politely, without taking the focus.
  await expect(page.locator('[aria-live="polite"]').filter({hasText: 'Report created. 3 expenses'})).toHaveCount(1);
  await expect(page.locator('#outside')).toBeFocused();
  // The words stay the row's while it shows.
  await move('r1', {count: 4});
  await expect(toast).toContainText('4 expenses');
  assert.deepEqual(await patches(), []);
  await toast.getByRole('button', {name: 'Close'}).click();
  await expect(toast).toBeHidden();
  assert.deepEqual(await patches(), [{key: 'r1', changes: {open: false}}]);
  // Its row can raise it again, and take it away.
  await move('r1', {open: true});
  await expect(toast).toBeVisible();
  await move('r1', {open: false});
  await expect(toast).toBeHidden();
  assert.equal((await patches()).length, 1);
}));

test('a toast with a duration closes its row when the time runs out, from a restored row too', () => onScreen('duration="400"', x, [row(true)], async (page, toast, patches, move) => {
  await expect(toast).toBeVisible();
  await expect(toast).toBeHidden();
  assert.deepEqual(await patches(), [{key: 'r1', changes: {open: false}}]);
  // Each showing has its whole time.
  await move('r1', {open: true});
  await page.waitForTimeout(250);
  await expect(toast).toBeVisible();
  await expect.poll(async () => (await patches()).length).toBe(2);
}));

test('a toast its chart owns never writes, and its buttons are the row\'s', () => onScreen('dismissible="false"', '', [row(true)], async (page, toast, patches) => {
  await expect(toast).toBeVisible();
  await toast.focus();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await expect(toast).toBeVisible();
  assert.deepEqual(await patches(), []);
  await toast.getByRole('button', {name: 'Undo'}).click();
  await expect(toast).toBeHidden();
  assert.deepEqual(await patches(), [{key: 'r1', changes: {undone: true, open: false}}]);
}));

test('new words or a new type in an open toast count as a new toast', () => onScreen('type="{kind}" duration="3000"', x, [{...row(false), kind: 'success'}], async (page, toast, patches, move) => {
  const live = priority => page.locator(`[aria-live="${priority}"]`);
  const raised = Date.now();
  const until = ms => page.waitForTimeout(Math.max(0, raised + ms - Date.now()));
  await move('r1', {open: true});
  await expect(toast).toHaveAttribute('data-type', 'success');
  await expect(live('polite')).toHaveText('Report created. 3 expenses');
  await until(1500);
  await move('r1', {title: 'Report archived'});
  await expect(live('polite')).toHaveText('Report archived. 3 expenses');
  // Past the first showing's time: the new words have their own.
  await until(3500);
  await expect(toast).toBeVisible();
  await move('r1', {kind: 'error'});
  await expect(toast).toHaveAttribute('data-type', 'error');
  await expect(live('assertive')).toHaveText('Report archived. 3 expenses');
  assert.deepEqual(await patches(), []);
  await expect(toast).toBeHidden();
  assert.deepEqual(await patches(), [{key: 'r1', changes: {open: false}}]);
}));

test('a refused close shows the toast again', () => onScreen('', x, [row(true)], async (page, toast, patches) => {
  await page.evaluate(() => probe.refuse(true));
  await toast.getByRole('button', {name: 'Close'}).click();
  await expect.poll(async () => (await patches()).length).toBe(1);
  await expect(toast).toBeVisible();
  await expect(toast).toContainText('Report created');
}));

test('toasts open in two rows stack without touching either row', () => onScreen('', x, [row(true), {...row(true), id: 'r2', title: 'Report sent'}], async (page, toast, patches, move) => {
  const clear = () => expect.poll(async () => {
    const [first, second] = [await toast.nth(0).boundingBox(), await toast.nth(1).boundingBox()];
    return second.y + second.height <= first.y;
  }).toBe(true);
  await expect(toast.nth(1)).toBeVisible();
  await expect(page.locator('[aria-live="polite"]')).toHaveText('Report created. 3 expenses. Report sent. 3 expenses');
  await clear();
  // Words that wrap push the next toast further.
  await move('r1', {title: 'Report created '.repeat(12)});
  await expect(toast.nth(0)).toContainText('Report created Report created');
  await clear();
  const {y} = await toast.nth(1).boundingBox();
  await toast.nth(0).getByRole('button', {name: 'Close'}).click();
  // The one left takes the free place at the edge.
  await expect.poll(async () => (await toast.nth(1).boundingBox()).y).toBeGreaterThan(y);
  assert.deepEqual(await patches(), [{key: 'r1', changes: {open: false}}]);
}));

test('a toast opened before the SDK loads shows once it does, and still closes', () => onScreen('', x, [row(false)], async (page, toast) => {
  await page.goto(new URL('/late', page.url()).href);
  await page.evaluate(async () => {
    document.querySelector('ui-toast-region').open = true;
    await import('/toast.js');
  });
  await expect(toast).toBeVisible();
  await page.evaluate(() => { document.querySelector('ui-toast-region').open = false; });
  await expect(toast).toBeHidden();
}));

test('a row toast clears a queue at the same corner', () => onScreen('', x, [row(false)], async (page, toast, _patches, move) => {
  await page.evaluate(() => {
    const queue = document.createElement('ui-toast-region');
    queue.setAttribute('align', 'center');
    document.body.prepend(queue);
    queue.toaster = terminal.createToaster();
    queue.toaster('Saved', {duration: Infinity});
  });
  const queued = toast.filter({hasText: 'Saved'}), own = toast.filter({hasText: 'Report created'});
  await expect(queued).toBeVisible();
  await move('r1', {open: true});
  await expect(own).toBeVisible();
  await expect.poll(async () => {
    const box = await own.boundingBox();
    return box.y + box.height <= (await queued.boundingBox()).y;
  }).toBe(true);
}));

test('toasts that keep coming are read out as they come', () => onScreen('', x, [row(false)], async page => {
  const heard = await page.evaluate(async () => {
    const regions = Array.from({length: 15}, () => document.body.appendChild(document.createElement('ui-toast-region')));
    for (const region of regions) region.toaster = terminal.createToaster();
    let heard = false;
    for (const region of regions) {
      region.toaster('Saved');
      await new Promise(resolve => setTimeout(resolve, 60));
      heard ||= [...document.querySelectorAll('[aria-live="polite"]')].some(live => live.textContent);
    }
    return heard;
  });
  assert.equal(heard, true);
}));

test('the profile is refused outside a row', () => {
  assert.throws(() => validateControlStructure({}, controlProfiles['row-toast']), /ui-toast-region with an authored toast belongs in a row/);
});

test('the toast module loads where there is no DOM', () => import('@ui-sdk/web/toast'));
