import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {chromium, expect} from '@playwright/test';
import {parseHTML} from 'linkedom';
import {datePickerProfile} from '../src/date-picker-profile.js';
import {validateControlStructure} from '../src/controls.js';

const bundle = await build({
  stdin: {
    contents: `
      import '@ui-sdk/web/date-picker';
      import {mountPackage} from './src/control-package.js';
      import {datePickerProfile} from './src/date-picker-profile.js';
      import {prepareHostDomOwnership} from '../../interpreter/dom-ownership.js';
      import {interpretScreen} from '../../interpreter/screen.js';
      window.repeated = {mountPackage, datePickerProfile, prepareHostDomOwnership, interpretScreen};
    `,
    resolveDir: new URL('..', import.meta.url).pathname,
  },
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  write: false,
  minify: true,
});
const app = bundle.outputFiles[0].text;

const screenMarkup = `<section class="screen" data-screen="expenses">
  <div data-live="expense">
    <template data-item>
      <article class="row">
        <form data-action="update" data-entity="expense">
          <ui-date-picker data-sdk-repeated="pronto-date-picker-row-1" name="expense_date" locale="pt-BR" data-value="{expense_date}" required>
            <ui-date-picker-input><input type="text"></ui-date-picker-input>
            <ui-date-picker-trigger><button type="button">Pick</button></ui-date-picker-trigger>
            <ui-date-picker-content hidden></ui-date-picker-content>
          </ui-date-picker>
          <button type="submit">Save</button>
        </form>
        <form data-action="update" data-entity="expense">
          <ui-date-picker data-sdk-repeated="pronto-date-picker-row-2" name="optional_date" locale="pt-BR" data-value="{optional_date}">
            <ui-date-picker-input><input type="text"></ui-date-picker-input>
            <ui-date-picker-trigger><button type="button">Pick opt</button></ui-date-picker-trigger>
            <ui-date-picker-content hidden></ui-date-picker-content>
          </ui-date-picker>
          <button type="submit">Save opt</button>
        </form>
      </article>
    </template>
  </div>
</section>`;

const domFor = (marker) => ({
  profile: 'ui-sdk/control-date-picker-v1',
  opaque: [{repeated: marker, part: 'ui-date-picker-content'}],
  effects: {
    presentation: datePickerProfile.dom.presentation.map((target) => ({repeated: marker, ...target})),
    focus: datePickerProfile.dom.focus.map((target) => ({repeated: marker, ...target})),
    selection: datePickerProfile.dom.selection.map((target) => ({repeated: marker, ...target})),
    scroll: [],
    output: [],
    document: datePickerProfile.dom.document,
  },
});

const hostDom = {
  dp1: {
    kind: 'host-dom',
    note: 'Repeated date picker 1',
    src: 'shell/hatches/dp1.js',
    dom: domFor('pronto-date-picker-row-1'),
  },
  dp2: {
    kind: 'host-dom',
    note: 'Repeated date picker 2',
    src: 'shell/hatches/dp2.js',
    dom: domFor('pronto-date-picker-row-2'),
  },
};

const html = `<!doctype html><html><body><div id="mount"></div><script type="module">
import '/app.js';
const rows = [
  {id: 'r1', expense_date: '2026-04-10', optional_date: ''},
  {id: 'r2', expense_date: '2026-05-20', optional_date: ''},
];
const subs = new Set();
const patches = [];
const store = {
  async query() { return rows.map(r => ({...r})); },
  subscribe(_table, fn) { subs.add(fn); return () => subs.delete(fn); },
  async patch(entity, list) {
    patches.push({entity, list});
    for (const {key, changes} of list) {
      const target = rows.find(r => r.id === key);
      if (target) Object.assign(target, changes);
    }
    for (const fn of subs) fn({entity});
  },
  answer() { return rows; },
};
const hostDomModules = {
  'shell/hatches/dp1.js': {
    default: (screen, env) => repeated.mountPackage(screen, env, {
      version: 1, kind: 'sdk-control', name: 'dp1',
      repeated: 'pronto-date-picker-row-1', control: 'date-picker', local: true,
      config: {name: 'expense_date', locale: 'pt-BR', required: true},
    }),
  },
  'shell/hatches/dp2.js': {
    default: (screen, env) => repeated.mountPackage(screen, env, {
      version: 1, kind: 'sdk-control', name: 'dp2',
      repeated: 'pronto-date-picker-row-2', control: 'date-picker', local: true,
      config: {name: 'optional_date', locale: 'pt-BR'},
    }),
  },
};
const handle = await repeated.interpretScreen(
  document.getElementById('mount'),
  location.origin + '/',
  {screen: 'expenses', files: {html: 'screen.html', css: 'screen.css'}, hatches: ['dp1', 'dp2']},
  store,
  {},
  {
    hostDom: ${JSON.stringify(hostDom)},
    hostDomModules,
    cfg: {routes: [], schema: {expense: {fields: [{name: 'expense_date', type: 'date'}, {name: 'optional_date', type: 'date'}]}}},
  },
);
window.probe = {
  handle,
  rows,
  patches,
  refresh() { for (const fn of subs) fn({entity: 'expense'}); },
};
</script></body></html>`;

test('validateControlStructure accepts repeated date-picker in a template and rejects nested templates and static IDs', () => {
  const valid = parseHTML(
    '<section><template data-item><ui-date-picker data-sdk-repeated="dp"><ui-date-picker-input><input type="text"></ui-date-picker-input><ui-date-picker-trigger><button type="button">Pick</button></ui-date-picker-trigger><ui-date-picker-content hidden></ui-date-picker-content></ui-date-picker></template></section>',
  ).document.querySelector('template').content.querySelector('ui-date-picker');
  assert.doesNotThrow(() => validateControlStructure(valid, datePickerProfile, {authored: true, repeated: true}));

  const withId = parseHTML(
    '<ui-date-picker><ui-date-picker-input><input id="x" type="text"></ui-date-picker-input><ui-date-picker-trigger><button type="button">Pick</button></ui-date-picker-trigger><ui-date-picker-content hidden></ui-date-picker-content></ui-date-picker>',
  ).document.firstElementChild;
  assert.throws(() => validateControlStructure(withId, datePickerProfile, {authored: true, repeated: true}), /static id/);

  const nestedTemplate = parseHTML(
    '<ui-date-picker><ui-date-picker-input><template><input type="text"></template></ui-date-picker-input><ui-date-picker-trigger><button type="button">Pick</button></ui-date-picker-trigger><ui-date-picker-content hidden></ui-date-picker-content></ui-date-picker>',
  ).document.firstElementChild;
  assert.throws(() => validateControlStructure(nestedTemplate, datePickerProfile, {authored: true, repeated: true}), /requires/);
});

test('repeated unstyled ui-date-picker instances hydrate, edit independently, resist unrelated refresh, submit ISO/null, and close on pause', async () => {
  const server = createServer((req, res) => {
    if (req.url === '/app.js') {
      res.writeHead(200, {'content-type': 'text/javascript'});
      res.end(app);
    } else if (req.url === '/screen.html') {
      res.writeHead(200, {'content-type': 'text/html'});
      res.end(screenMarkup);
    } else if (req.url === '/screen.css') {
      res.writeHead(200, {'content-type': 'text/css'});
      res.end('');
    } else {
      res.writeHead(200, {'content-type': 'text/html'});
      res.end(html);
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);

    const r1 = page.locator('article.row[data-id="r1"] ui-date-picker[data-sdk-repeated="pronto-date-picker-row-1"]');
    const r2 = page.locator('article.row[data-id="r2"] ui-date-picker[data-sdk-repeated="pronto-date-picker-row-2"]');
    const r2Req = page.locator('article.row[data-id="r2"] ui-date-picker[data-sdk-repeated="pronto-date-picker-row-1"]');
    await r1.waitFor();

    // Distinct initial ISO dates hydrate into each row.
    await expect.poll(() => r1.evaluate((el) => el.value)).toBe('2026-04-10');
    await expect.poll(() => r2Req.evaluate((el) => el.value)).toBe('2026-05-20');

    // Open row 1 calendar popover without affecting row 2.
    await r1.locator('ui-date-picker-trigger button').click();
    await expect.poll(() => r1.evaluate((el) => el.open)).toBe(true);
    assert.equal(await r2Req.evaluate((el) => el.open), false);

    // Pick day 15 on row 1.
    await r1.locator('ui-calendar-day[value="2026-04-15"]').click();
    await expect.poll(() => r1.evaluate((el) => el.value)).toBe('2026-04-15');
    assert.equal(await r2Req.evaluate((el) => el.value), '2026-05-20');

    // Unrelated refresh must not overwrite row 1's unsaved edit.
    await page.locator('body').click();
    await page.evaluate(() => {
      probe.rows[1].expense_date = '2026-05-25';
      probe.refresh();
    });
    await expect.poll(() => r2Req.evaluate((el) => el.value)).toBe('2026-05-25');
    assert.equal(await r1.evaluate((el) => el.value), '2026-04-15');

    // Submitting row 1 commits the selected ISO date and clears dirty so later store updates apply.
    await page.locator('article.row[data-id="r1"] button', {hasText: /^Save$/}).click();
    await expect.poll(() => page.evaluate(() => probe.patches.length)).toBe(1);
    assert.deepEqual(
      await page.evaluate(() => probe.patches[0]),
      {entity: 'expense', list: [{key: 'r1', changes: {expense_date: '2026-04-15'}}]},
    );
    await page.evaluate(() => {
      probe.rows[0].expense_date = '2026-04-22';
      probe.refresh();
    });
    await expect.poll(() => r1.evaluate((el) => el.value)).toBe('2026-04-22');

    // Submitting empty optional date picker commits null.
    await page.locator('article.row[data-id="r2"] button', {hasText: /^Save opt$/}).click();
    await expect.poll(() => page.evaluate(() => probe.patches.length)).toBe(2);
    assert.deepEqual(
      await page.evaluate(() => probe.patches[1]),
      {entity: 'expense', list: [{key: 'r2', changes: {optional_date: null}}]},
    );

    // Editing then resetting a form does not leave the SDK control pinned dirty.
    await r1.locator('ui-date-picker-trigger button').click();
    await expect.poll(() => r1.evaluate((el) => el.open)).toBe(true);
    await r1.locator('ui-calendar-day[value="2026-04-15"]').click();
    await expect.poll(() => r1.evaluate((el) => el.value)).toBe('2026-04-15');
    await page.locator('article.row[data-id="r1"] form').first().evaluate((form) => {
      form.querySelector('ui-date-picker').addEventListener('valuechange', (e) => {
        window.__resetReason = e.detail?.reason;
      }, {once: true});
      form.reset();
    });
    await page.locator('body').click();
    await page.evaluate(() => {
      probe.rows[0].expense_date = '2026-04-28';
      probe.refresh();
    });
    await expect.poll(() => r1.evaluate((el) => ({value: el.value, reason: window.__resetReason}))).toEqual({value: '2026-04-28', reason: 'reset'});

    // Late-stamped row added after initial screen mount hydrates its date and keeps configured attrs.
    await page.evaluate(() => {
      probe.rows.push({id: 'r3', expense_date: '2026-06-03', optional_date: ''});
      probe.refresh();
    });
    const r3 = page.locator('article.row[data-id="r3"] ui-date-picker[data-sdk-repeated="pronto-date-picker-row-1"]');
    await r3.waitFor();
    await expect.poll(() => r3.evaluate((el) => ({value: el.value, name: el.getAttribute('name'), locale: el.getAttribute('locale'), required: el.hasAttribute('required')}))).toEqual({
      value: '2026-06-03', name: 'expense_date', locale: 'pt-BR', required: true,
    });

    // Pausing the screen closes open popovers on every row.
    await r1.locator('ui-date-picker-trigger button').click();
    await expect.poll(() => r1.evaluate((el) => el.open)).toBe(true);
    await page.evaluate(() => probe.handle.pause());
    await expect.poll(() => r1.evaluate((el) => el.open)).toBe(false);

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('repeated SDK select defaults, password/otp, slider arrays, and input/textarea wrappers hydrate and submit', async () => {
  const extendedBundle = await build({
    stdin: {
      contents: `
        import '@ui-sdk/web/select';
        import '@ui-sdk/web/password-input';
        import '@ui-sdk/web/otp-input';
        import '@ui-sdk/web/slider';
        import '@ui-sdk/web/input';
        import '@ui-sdk/web/textarea';
        import {mountPackage} from './src/control-package.js';
        import {controlProfiles} from './src/control-profiles.js';
        import {interpretScreen} from '../../interpreter/screen.js';
        window.ext = {mountPackage, controlProfiles, interpretScreen};
      `,
      resolveDir: new URL('..', import.meta.url).pathname,
    },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    write: false,
    minify: true,
  });
  const extApp = extendedBundle.outputFiles[0].text;
  const extScreen = `<section class="screen" data-screen="ext">
    <div data-live="item"><template data-item>
      <article class="row"><form data-action="update" data-entity="item">
        <ui-select data-sdk-repeated="r-sel" name="kind" multiple="false" data-value="{kind}">
          <ui-select-trigger><button type="button"><ui-select-value></ui-select-value></button></ui-select-trigger>
          <ui-select-content hidden><ui-select-list>
            <ui-select-item value="a"><ui-select-item-text>A</ui-select-item-text></ui-select-item>
            <ui-select-item value="b"><ui-select-item-text>B</ui-select-item-text></ui-select-item>
          </ui-select-list></ui-select-content>
        </ui-select>
        <ui-password-input data-sdk-repeated="r-pw" name="secret" data-value="{secret}"><input type="password"></ui-password-input>
        <ui-otp-input data-sdk-repeated="r-otp" name="code" max-length="4" data-value="{code}">
          <ui-otp-input-group><ui-otp-input-slot index="0"></ui-otp-input-slot><ui-otp-input-slot index="1"></ui-otp-input-slot><ui-otp-input-slot index="2"></ui-otp-input-slot><ui-otp-input-slot index="3"></ui-otp-input-slot></ui-otp-input-group>
          <ui-otp-input-control><input></ui-otp-input-control>
        </ui-otp-input>
        <ui-slider data-sdk-repeated="r-sl" name="range" min="0" max="100" data-value="{range}">
          <ui-slider-control><ui-slider-track><ui-slider-indicator></ui-slider-indicator></ui-slider-track><ui-slider-thumb index="0"></ui-slider-thumb><ui-slider-thumb index="1"></ui-slider-thumb></ui-slider-control>
          <ui-slider-value></ui-slider-value>
        </ui-slider>
        <ui-input data-sdk-repeated="r-in"><input type="text" name="note" data-value="{note}"></ui-input>
        <ui-textarea data-sdk-repeated="r-ta"><textarea name="details" data-value="{details}"></textarea></ui-textarea>
        <button type="submit">Save</button>
      </form></article>
    </template></div>
  </section>`;
  const extHtml = `<!doctype html><html><body><div id="mount"></div><script type="module">
    import '/app.js';
    const rows = [{id: 'x', kind: 'b', secret: 'pw1', code: '1234', range: [10, 40], note: 'hi', details: 'body'}];
    const patches = [];
    const store = {
      async query() { return rows.map(r => ({...r})); },
      subscribe() { return () => {}; },
      async patch(entity, list) { patches.push({entity, list}); },
      answer() { return rows; },
    };
    const mkDom = (family, marker, skipSelection = false) => {
      const p = ext.controlProfiles[family];
      return {
        profile: 'ui-sdk/control-' + family + '-v1',
        opaque: p.dom.opaque.map(t => ({repeated: marker, ...t})),
        effects: {
          presentation: p.dom.presentation.map(t => ({repeated: marker, ...t})),
          focus: p.dom.focus.map(t => ({repeated: marker, ...t})),
          selection: skipSelection ? [] : p.dom.selection.map(t => ({repeated: marker, ...t})),
          scroll: [],
          output: [],
          document: p.dom.document,
        },
      };
    };
    const hostDom = {
      h_sel: {kind: 'host-dom', note: 'sel', src: 'shell/hatches/h_sel.js', dom: mkDom('select', 'r-sel')},
      h_pw: {kind: 'host-dom', note: 'pw', src: 'shell/hatches/h_pw.js', dom: mkDom('password-input', 'r-pw')},
      h_otp: {kind: 'host-dom', note: 'otp', src: 'shell/hatches/h_otp.js', dom: mkDom('otp-input', 'r-otp')},
      h_sl: {kind: 'host-dom', note: 'sl', src: 'shell/hatches/h_sl.js', dom: mkDom('slider', 'r-sl')},
      h_in: {kind: 'host-dom', note: 'in', src: 'shell/hatches/h_in.js', dom: mkDom('input', 'r-in', true)},
      h_ta: {kind: 'host-dom', note: 'ta', src: 'shell/hatches/h_ta.js', dom: mkDom('textarea', 'r-ta', true)},
    };
    const hostDomModules = Object.fromEntries([
      ['h_sel', 'select', 'r-sel', {name: 'kind', multiple: false}],
      ['h_pw', 'password-input', 'r-pw', {name: 'secret'}],
      ['h_otp', 'otp-input', 'r-otp', {name: 'code', 'max-length': 4}],
      ['h_sl', 'slider', 'r-sl', {name: 'range', min: 0, max: 100}],
      ['h_in', 'input', 'r-in', {}],
      ['h_ta', 'textarea', 'r-ta', {}],
    ].map(([h, control, marker, config]) => [
      'shell/hatches/' + h + '.js',
      {default: (screen, env) => ext.mountPackage(screen, env, {version: 1, kind: 'sdk-control', name: h, repeated: marker, control, local: true, config})},
    ]));
    await ext.interpretScreen(
      document.getElementById('mount'),
      location.origin + '/',
      {screen: 'ext', files: {html: 'screen.html', css: 'screen.css'}, hatches: Object.keys(hostDom)},
      store,
      {},
      {hostDom, hostDomModules, cfg: {routes: [], schema: {item: {fields: []}}}},
    );
    window.extProbe = {patches};
  </script></body></html>`;
  const server = createServer((req, res) => {
    const map = {
      '/app.js': ['text/javascript', extApp],
      '/screen.html': ['text/html', extScreen],
      '/screen.css': ['text/css', ''],
    };
    const [type, body] = map[req.url] ?? ['text/html', extHtml];
    res.writeHead(200, {'content-type': type});
    res.end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.locator('article.row[data-id="x"]').waitFor();
    await expect.poll(() => page.locator('ui-select').evaluate((el) => ({value: el.value, modal: el.getAttribute('modal'), presentation: el.getAttribute('presentation')}))).toEqual({value: 'b', modal: 'false', presentation: 'popover'});
    await expect.poll(() => page.locator('ui-password-input').evaluate((el) => el.value)).toBe('pw1');
    await expect.poll(() => page.locator('ui-otp-input').evaluate((el) => el.value)).toBe('1234');
    await expect.poll(() => page.locator('ui-slider').evaluate((el) => el.value)).toEqual([10, 40]);
    await expect.poll(() => page.locator('ui-input input').inputValue()).toBe('hi');
    await expect.poll(() => page.locator('ui-textarea textarea').inputValue()).toBe('body');
    // Reveal the password before submitting; send-once cleanup must still clear and re-conceal it.
    await page.locator('ui-password-input').evaluate((el) => { el.visible = true; });
    await expect.poll(() => page.locator('ui-password-input input').getAttribute('type')).toBe('text');
    await page.locator('button[type="submit"]').click();
    await expect.poll(() => page.evaluate(() => extProbe.patches.length)).toBe(1);
    assert.deepEqual(await page.evaluate(() => extProbe.patches[0]), {
      entity: 'item',
      list: [{key: 'x', changes: {kind: 'b', secret: 'pw1', code: '1234', range: [10, 40], note: 'hi', details: 'body'}}],
    });
    await expect.poll(() => page.locator('ui-password-input').evaluate((el) => ({value: el.value, visible: el.visible}))).toEqual({value: '', visible: false});
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('empty served SSR screen with zero repeated instances hydrates cleanly and renders arriving rows', async () => {
  const emptyHtml = `<!doctype html><html><body><div id="mount"><section class="screen" data-screen="expenses"><div data-live="expense"></div></section></div><script type="module">
    import '/app.js';
    const rows = [{id: 'r1', expense_date: '2026-07-04', optional_date: ''}];
    const store = {
      async query() { return rows.map(r => ({...r})); },
      subscribe() { return () => {}; },
      async patch() {},
      answer() { return rows; },
    };
    const hostDomModules = {
      'shell/hatches/dp1.js': {default: (screen, env) => repeated.mountPackage(screen, env, {version: 1, kind: 'sdk-control', name: 'dp1', repeated: 'pronto-date-picker-row-1', control: 'date-picker', local: true, config: {name: 'expense_date', locale: 'pt-BR', required: true}})},
      'shell/hatches/dp2.js': {default: (screen, env) => repeated.mountPackage(screen, env, {version: 1, kind: 'sdk-control', name: 'dp2', repeated: 'pronto-date-picker-row-2', control: 'date-picker', local: true, config: {name: 'optional_date', locale: 'pt-BR'}})},
    };
    const screen = document.querySelector('#mount section.screen');
    await repeated.interpretScreen(
      document.getElementById('mount'),
      location.origin + '/',
      {screen: 'expenses', files: {html: 'screen.html', css: 'screen.css'}, hatches: ['dp1', 'dp2']},
      store,
      {},
      {hostDom: ${JSON.stringify(hostDom)}, hostDomModules, served: {screen, cas: 'stale'}, cfg: {routes: [], schema: {expense: {fields: [{name: 'expense_date', type: 'date'}, {name: 'optional_date', type: 'date'}]}}}},
    );
  </script></body></html>`;
  const server = createServer((req, res) => {
    const map = {
      '/app.js': ['text/javascript', app],
      '/screen.html': ['text/html', screenMarkup],
      '/screen.css': ['text/css', ''],
    };
    const [type, body] = map[req.url] ?? ['text/html', emptyHtml];
    res.writeHead(200, {'content-type': type});
    res.end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    const r1 = page.locator('article.row[data-id="r1"] ui-date-picker[data-sdk-repeated="pronto-date-picker-row-1"]');
    await r1.waitFor();
    await expect.poll(() => r1.evaluate((el) => el.value)).toBe('2026-07-04');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
