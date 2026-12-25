import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {chromium} from '@playwright/test';
import {parseHTML} from 'linkedom';
import {controlProfiles} from '../src/control-profiles.js';
import {validateControlStructure} from '../src/controls.js';
import {serveSDKAsset} from './serve-runtime.mjs';

function makePage(title, imports, body, script) {
  return `<!doctype html><html><head><title>${title}</title></head><body><section class="screen" id="screen">${body}</section><script type="module">${imports.map(path => `import '${path}';`).join('\n')}\nimport {mountPackage} from '/control-runtime.js';\n${script}</script></body></html>`;
}

async function withServer(html, fn) {
  const server = createServer((req, res) => {
    if (serveSDKAsset(req, res)) return;
    res.writeHead(200, {'content-type': 'text/html'});
    res.end(html);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await fn(page, errors);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test('stepper binds step state, commits navigation, replays linearly-blocked steps without echo, and disposes cleanly', async () => {
  const html = makePage(
    'stepper',
    ['/ui-sdk/controls/stepper.js'],
    `<ui-stepper id="wizard" aria-label="Setup">
      <ui-stepper-list>
        <ui-stepper-item value="one"><ui-stepper-trigger><button type="button"><ui-stepper-indicator>1</ui-stepper-indicator><ui-stepper-title>One</ui-stepper-title></button></ui-stepper-trigger></ui-stepper-item>
        <ui-stepper-item value="two"><ui-stepper-trigger><button type="button"><ui-stepper-indicator>2</ui-stepper-indicator><ui-stepper-title>Two</ui-stepper-title></button></ui-stepper-trigger></ui-stepper-item>
        <ui-stepper-item value="three"><ui-stepper-trigger><button type="button"><ui-stepper-indicator>3</ui-stepper-indicator><ui-stepper-title>Three</ui-stepper-title></button></ui-stepper-trigger></ui-stepper-item>
        <ui-stepper-item value="locked" disabled><ui-stepper-trigger><button type="button"><ui-stepper-indicator>4</ui-stepper-indicator><ui-stepper-title>Locked</ui-stepper-title></button></ui-stepper-trigger></ui-stepper-item>
      </ui-stepper-list>
      <ui-stepper-panel value="one">Panel One</ui-stepper-panel>
      <ui-stepper-panel value="two">Panel Two</ui-stepper-panel>
      <ui-stepper-panel value="three">Panel Three</ui-stepper-panel>
      <ui-stepper-previous><button type="button">Back</button></ui-stepper-previous>
      <ui-stepper-next><button type="button">Next</button></ui-stepper-next>
    </ui-stepper>
    <input id="interaction-wizard-commit" hidden>`,
    `const state = { value: JSON.stringify('one'), commits: [], subs: new Set() };
     const commitInput = document.querySelector('#interaction-wizard-commit');
     commitInput.addEventListener('change', () => { state.value = commitInput.value; state.commits.push(commitInput.value); });
     const store = {
       answer: () => [{id: 'main', step: state.value}],
       subscribe: (_t, fn) => { state.subs.add(fn); return () => state.subs.delete(fn); },
     };
     const env = {store, signal: new AbortController().signal};
     const spec = {version: 1, kind: 'sdk-control', control: 'stepper', name: 'wizard', element: 'wizard', binding: {table: 'draft', key: 'main', field: 'step'}, config: {linear: true}};
     let dispose = mountPackage(document.querySelector('#screen'), env, spec);
     window.probe = {
       state,
       restore(next) { state.value = JSON.stringify(next); for (const fn of state.subs) fn(); },
       dispose: () => dispose(),
       remount: () => { dispose = mountPackage(document.querySelector('#screen'), env, spec); },
     };`,
  );
  await withServer(html, async page => {
    await page.waitForSelector('#wizard[data-package-ready="true"]');
    await page.getByRole('button', {name: 'Next'}).click();
    await page.waitForFunction(() => window.probe.state.commits.at(-1) === '"two"');
    await page.getByRole('button', {name: 'Back'}).click();
    await page.waitForFunction(() => window.probe.state.commits.at(-1) === '"one"');
    // Time-travel restore jumps directly past step two even when linear=true without firing an echo commit.
    const before = await page.evaluate(() => window.probe.state.commits.length);
    await page.evaluate(() => window.probe.restore('three'));
    await page.waitForFunction(() => document.querySelector('#wizard').value === 'three');
    assert.equal(await page.evaluate(() => window.probe.state.commits.length), before);
    // Remount rejects disabled step values.
    await page.evaluate(() => window.probe.dispose());
    await page.evaluate(() => { window.probe.state.value = JSON.stringify('locked'); });
    await assert.rejects(() => page.evaluate(() => window.probe.remount()), /structure|codec/);
  });
});

test('checkbox-group commits canonical order, supports parent select-all, and restores while disabled', async () => {
  const html = makePage(
    'checkbox-group',
    ['/ui-sdk/controls/checkbox-group.js'],
    `<style>ui-checkbox{display:inline-block;width:16px;height:16px}</style>
    <ui-checkbox-group id="toppings" aria-label="Toppings">
      <label><ui-checkbox parent><ui-checkbox-indicator>✓</ui-checkbox-indicator></ui-checkbox> All</label>
      <label><ui-checkbox value="a"><ui-checkbox-indicator>✓</ui-checkbox-indicator></ui-checkbox> A</label>
      <label><ui-checkbox value="b"><ui-checkbox-indicator>✓</ui-checkbox-indicator></ui-checkbox> B</label>
    </ui-checkbox-group>
    <input id="interaction-toppings-commit" hidden>`,
    `const state = { value: JSON.stringify(['a']), commits: [], subs: new Set() };
     document.querySelector('#interaction-toppings-commit').addEventListener('change', e => { state.value = e.target.value; state.commits.push(e.target.value); });
     const store = {
       answer: () => [{id: 'main', picks: state.value}],
       subscribe: (_t, fn) => { state.subs.add(fn); return () => state.subs.delete(fn); },
     };
     const env = {store, signal: new AbortController().signal};
     const spec = {version: 1, kind: 'sdk-control', control: 'checkbox-group', name: 'toppings', element: 'toppings', binding: {table: 'draft', key: 'main', field: 'picks'}, config: {}};
     let dispose = mountPackage(document.querySelector('#screen'), env, spec);
     window.probe = {
       state,
       restore(next) { state.value = JSON.stringify(next); for (const fn of state.subs) fn(); },
       dispose: () => dispose(),
       mountDisabled: () => { dispose = mountPackage(document.querySelector('#screen'), env, {...spec, config: {disabled: true}}); },
     };`,
  );
  await withServer(html, async page => {
    await page.waitForSelector('#toppings[data-package-ready="true"]');
    await page.locator('ui-checkbox[value="b"]').click();
    await page.waitForFunction(() => window.probe.state.commits.at(-1) === '["a","b"]');
    await page.locator('ui-checkbox[parent]').click();
    await page.waitForFunction(() => window.probe.state.commits.at(-1) === '[]');
    // Disabled checkbox-group still admits imperative row replay without echo.
    await page.evaluate(() => window.probe.dispose());
    await page.evaluate(() => { window.probe.state.value = JSON.stringify(['b']); window.probe.mountDisabled(); });
    await page.waitForFunction(() => JSON.stringify(document.querySelector('#toppings').value) === '["b"]');
    const before = await page.evaluate(() => window.probe.state.commits.length);
    await page.evaluate(() => window.probe.restore(['a', 'b']));
    await page.waitForFunction(() => JSON.stringify(document.querySelector('#toppings').value) === '["a","b"]');
    assert.equal(await page.evaluate(() => window.probe.state.commits.length), before);
    // Out-of-order value fails loudly on mount.
    await page.evaluate(() => window.probe.dispose());
    await page.evaluate(() => { window.probe.state.value = JSON.stringify(['b', 'a']); });
    await assert.rejects(() => page.evaluate(() => window.probe.mountDisabled()), /structure/);
  });
});

test('toggle-group enforces single vs multiple cardinality and restores without echo', async () => {
  const html = makePage(
    'toggle-group',
    ['/ui-sdk/controls/toggle-group.js'],
    `<ui-toggle-group id="fmt" aria-label="Format">
      <ui-toggle value="bold"><button type="button"><ui-toggle-icon aria-hidden="true">B</ui-toggle-icon>Bold</button></ui-toggle>
      <ui-toggle value="italic"><button type="button">Italic</button></ui-toggle>
    </ui-toggle-group>
    <input id="interaction-fmt-commit" hidden>`,
    `const state = { value: JSON.stringify(['bold']), commits: [], subs: new Set() };
     document.querySelector('#interaction-fmt-commit').addEventListener('change', e => { state.value = e.target.value; state.commits.push(e.target.value); });
     const store = {
       answer: () => [{id: 'main', fmt: state.value}],
       subscribe: (_t, fn) => { state.subs.add(fn); return () => state.subs.delete(fn); },
     };
     const env = {store, signal: new AbortController().signal};
     const spec = {version: 1, kind: 'sdk-control', control: 'toggle-group', name: 'fmt', element: 'fmt', binding: {table: 'draft', key: 'main', field: 'fmt'}, config: {multiple: false}};
     let dispose = mountPackage(document.querySelector('#screen'), env, spec);
     window.probe = {
       state,
       restore(next) { state.value = JSON.stringify(next); for (const fn of state.subs) fn(); },
       dispose: () => dispose(),
       remountMultiple: () => { dispose = mountPackage(document.querySelector('#screen'), env, {...spec, config: {multiple: true}}); },
       remountSingle: () => { dispose = mountPackage(document.querySelector('#screen'), env, spec); },
     };`,
  );
  await withServer(html, async page => {
    await page.waitForSelector('#fmt[data-package-ready="true"]');
    await page.getByRole('button', {name: 'Italic'}).click();
    await page.waitForFunction(() => window.probe.state.commits.at(-1) === '["italic"]');
    const before = await page.evaluate(() => window.probe.state.commits.length);
    await page.evaluate(() => window.probe.restore(['bold']));
    await page.waitForFunction(() => JSON.stringify(document.querySelector('#fmt').value) === '["bold"]');
    assert.equal(await page.evaluate(() => window.probe.state.commits.length), before);
    // Single mode rejects >1 item; multiple mode accepts both.
    await page.evaluate(() => window.probe.dispose());
    await page.evaluate(() => { window.probe.state.value = JSON.stringify(['bold', 'italic']); });
    await assert.rejects(() => page.evaluate(() => window.probe.remountSingle()), /structure/);
    await page.evaluate(() => window.probe.remountMultiple());
    await page.waitForFunction(() => JSON.stringify(document.querySelector('#fmt').value) === '["bold","italic"]');
  });
});

test('date-picker supports hint, literal ISO preset, and clear button', async () => {
  const html = makePage(
    'date-picker',
    ['/ui-sdk/controls/date-picker.js'],
    `<ui-date-picker id="due">
      <ui-date-picker-input><input aria-label="Due date"></ui-date-picker-input>
      <ui-date-picker-hint></ui-date-picker-hint>
      <ui-date-picker-trigger><button type="button">Open</button></ui-date-picker-trigger>
      <ui-date-picker-clear><button type="button">Clear</button></ui-date-picker-clear>
      <ui-date-picker-content hidden>
        <ui-date-picker-preset value="2026-12-25"><button type="button">Christmas</button></ui-date-picker-preset>
      </ui-date-picker-content>
    </ui-date-picker>
    <input id="interaction-due-commit" hidden>`,
    `const state = { value: JSON.stringify('2026-10-01'), commits: [], subs: new Set() };
     document.querySelector('#interaction-due-commit').addEventListener('change', e => { state.value = e.target.value; state.commits.push(e.target.value); });
     const store = {
       answer: () => [{id: 'main', due: state.value}],
       subscribe: (_t, fn) => { state.subs.add(fn); return () => state.subs.delete(fn); },
     };
     mountPackage(document.querySelector('#screen'), {store, signal: new AbortController().signal}, {
       version: 1, kind: 'sdk-control', control: 'date-picker', name: 'due', element: 'due',
       binding: {table: 'draft', key: 'main', field: 'due'},
       config: {locale: 'en-US'},
     });
     window.probe = {state};`,
  );
  await withServer(html, async page => {
    await page.waitForSelector('#due[data-package-ready="true"]');
    await page.waitForFunction(() => document.querySelector('ui-date-picker-hint').textContent.trim().length > 0);
    await page.locator('ui-date-picker-trigger button').click();
    await page.getByRole('button', {name: 'Christmas'}).click();
    await page.waitForFunction(() => window.probe.state.commits.at(-1) === '"2026-12-25"');
    await page.getByRole('button', {name: 'Clear'}).click();
    await page.waitForFunction(() => window.probe.state.commits.at(-1) === 'null');
  });
});

test('menu context-trigger opens on contextmenu and runs declared command', async () => {
  const html = makePage(
    'menu-context',
    ['/ui-sdk/controls/menu.js'],
    `<ui-menu id="ctx">
      <ui-menu-context-trigger><div id="zone">Right click here</div></ui-menu-context-trigger>
      <ui-menu-content hidden>
        <ui-menu-arrow></ui-menu-arrow>
        <ui-menu-item value="rename">Rename<ui-menu-shortcut>R</ui-menu-shortcut></ui-menu-item>
      </ui-menu-content>
    </ui-menu>
    <div id="target" data-live="items" data-machine='{"on":{"command-rename":{}}}'></div>`,
    `const events = [];
     const controller = new AbortController();
     const target = document.getElementById('target');
     target.addEventListener('command-rename', e => { events.push(e.type); e.commandResult = Promise.resolve({status: 'succeeded'}); });
     const dispose = mountPackage(document.querySelector('#screen'), {store: {}, signal: controller.signal}, {
       version: 1, kind: 'sdk-control', control: 'menu', name: 'ctx', element: 'ctx',
       commands: {rename: {value: 'rename', target: 'target'}},
     });
     window.probe = {events, dispose};`,
  );
  await withServer(html, async page => {
    await page.waitForSelector('#ctx[data-package-ready="true"]');
    await page.locator('#zone').click({button: 'right'});
    await page.waitForFunction(() => document.querySelector('#ctx').open);
    await page.locator('ui-menu-item[value="rename"]').click();
    await page.waitForFunction(() => window.probe.events.includes('command-rename'));
    await page.evaluate(() => window.probe.dispose());
    assert.equal(await page.evaluate(() => document.querySelector('#ctx').open), false);
  });
});

test('select supports search input, select-all, clear, and resets transient query on dispose', async () => {
  const html = makePage(
    'select-enhanced',
    ['/ui-sdk/controls/select.js'],
    `<ui-select id="fruits" multiple>
      <ui-select-trigger><button type="button"><ui-select-value>Pick</ui-select-value></button></ui-select-trigger>
      <ui-select-clear><button type="button">Clear</button></ui-select-clear>
      <ui-select-content hidden>
        <ui-select-input><input placeholder="Search"></ui-select-input>
        <ui-select-empty>No matches</ui-select-empty>
        <ui-select-list>
          <ui-select-select-all>All</ui-select-select-all>
          <ui-select-item value="apple" label="Apple">Apple</ui-select-item>
          <ui-select-item value="apricot" label="Apricot">Apricot</ui-select-item>
          <ui-select-item value="banana" label="Banana">Banana</ui-select-item>
        </ui-select-list>
      </ui-select-content>
    </ui-select>
    <input id="interaction-fruits-commit" hidden>`,
    `const state = { value: JSON.stringify([]), commits: [], subs: new Set() };
     document.querySelector('#interaction-fruits-commit').addEventListener('change', e => { state.value = e.target.value; state.commits.push(e.target.value); });
     const store = {
       answer: () => [{id: 'main', fruits: state.value}],
       subscribe: (_t, fn) => { state.subs.add(fn); return () => state.subs.delete(fn); },
     };
     const dispose = mountPackage(document.querySelector('#screen'), {store, signal: new AbortController().signal}, {
       version: 1, kind: 'sdk-control', control: 'select', name: 'fruits', element: 'fruits',
       binding: {table: 'draft', key: 'main', field: 'fruits'},
       config: {multiple: true, filter: 'contains'},
     });
     window.probe = {state, dispose};`,
  );
  await withServer(html, async page => {
    await page.waitForSelector('#fruits[data-package-ready="true"]');
    await page.locator('ui-select-trigger button').click();
    await page.locator('ui-select-input input').fill('ap');
    await page.locator('ui-select-select-all').click();
    await page.waitForFunction(() => window.probe.state.commits.at(-1) === '["apple","apricot"]');
    await page.getByRole('button', {name: 'Clear'}).click();
    await page.waitForFunction(() => window.probe.state.commits.at(-1) === '[]');
    await page.locator('ui-select-trigger button').click();
    await page.locator('ui-select-input input').fill('ba');
    await page.evaluate(() => window.probe.dispose());
    assert.equal(await page.evaluate(() => document.querySelector('#fruits').query), '');
  });
});

test('group, stepper, toggle-group icon, and menu context-trigger structure checks reject unsafe markup', () => {
  const root = html => parseHTML(`<html><body>${html}</body></html>`).document.body.firstElementChild;
  for (const invalid of [
    '<ui-checkbox-group><ui-checkbox>A</ui-checkbox></ui-checkbox-group>',
    '<ui-checkbox-group><ui-checkbox value="a"></ui-checkbox><ui-checkbox value="a"></ui-checkbox></ui-checkbox-group>',
    '<ui-checkbox-group><template><ui-checkbox value="a"></ui-checkbox></template></ui-checkbox-group>',
  ]) assert.throws(() => validateControlStructure(root(invalid), controlProfiles['checkbox-group']));
  assert.doesNotThrow(() => validateControlStructure(root('<ui-checkbox-group><ui-checkbox parent></ui-checkbox><ui-checkbox value="a"></ui-checkbox></ui-checkbox-group>'), controlProfiles['checkbox-group']));
  for (const invalid of [
    '<ui-toggle-group><ui-toggle><button type="button">A</button></ui-toggle></ui-toggle-group>',
    '<ui-toggle-group><ui-toggle value="a"><button type="button">A</button></ui-toggle><ui-toggle value="a"><button type="button">B</button></ui-toggle></ui-toggle-group>',
    '<ui-toggle-group><ui-toggle value="a"><button type="button"><ui-toggle-icon><button>X</button></ui-toggle-icon></button></ui-toggle></ui-toggle-group>',
    '<ui-toggle-group><ui-toggle value="a"><ui-toggle-icon>X</ui-toggle-icon><button type="button">A</button></ui-toggle></ui-toggle-group>',
  ]) assert.throws(() => validateControlStructure(root(invalid), controlProfiles['toggle-group']));
  for (const invalid of [
    '<ui-stepper><ui-stepper-list><ui-stepper-item><ui-stepper-trigger><button>1</button></ui-stepper-trigger></ui-stepper-item></ui-stepper-list></ui-stepper>',
    '<ui-stepper><ui-stepper-list><ui-stepper-item value="a"></ui-stepper-item><ui-stepper-item value="a"></ui-stepper-item></ui-stepper-list></ui-stepper>',
    '<ui-stepper><template><ui-stepper-item value="a"></ui-stepper-item></template></ui-stepper>',
    '<ui-stepper><ui-stepper-list><ui-stepper-item value="a"><ui-stepper-trigger><div>1</div></ui-stepper-trigger></ui-stepper-item></ui-stepper-list></ui-stepper>',
    '<ui-stepper><ui-stepper-next><span>Next</span></ui-stepper-next></ui-stepper>',
  ]) assert.throws(() => validateControlStructure(root(invalid), controlProfiles.stepper));
  for (const invalid of [
    '<ui-menu><ui-menu-context-trigger><button>Open</button></ui-menu-context-trigger><ui-menu-content></ui-menu-content></ui-menu>',
    '<ui-menu><ui-menu-context-trigger><div data-live="items"></div></ui-menu-context-trigger><ui-menu-content></ui-menu-content></ui-menu>',
    '<ui-menu><ui-menu-context-trigger><ui-button><button>X</button></ui-button></ui-menu-context-trigger><ui-menu-content></ui-menu-content></ui-menu>',
  ]) assert.throws(() => validateControlStructure(root(invalid), controlProfiles.menu));
});
