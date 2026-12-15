import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
import {controlAuthoredParts, packageAuthoredParts} from '../src/authored-parts.js';
import {controlProfiles} from '../src/control-profiles.js';
import {buildSDKTagCatalog} from '../src/tag-catalog.js';
import {emitSDKTagCatalog} from '../build-tag-catalog.mjs';

const [manifest, packageJson] = await Promise.all(['custom-elements.json', 'package.json'].map(async file => JSON.parse(await readFile(new URL(`../node_modules/@ui-sdk/web/${file}`, import.meta.url), 'utf8'))));
const catalog = buildSDKTagCatalog(manifest, packageJson);

test('packaged authoring cases use the unedited HTML from the pinned SDK guides', async () => {
  for (const [family, heading, fixture] of [
    ['menu', 'Modal', 'menu-modal'],
    ['checkbox', 'Usage', 'checkbox-usage'],
    ['switch', 'Usage', 'switch-usage'],
    ['textarea', 'Usage', 'textarea-usage'],
    ['button', 'Disabled', 'button-disabled'],
    ['toggle', 'Disabled', 'toggle-disabled'],
    ['menu','Usage','menu-usage'], ['menu','Keyboard Navigation','menu-keyboard'], ['command','Usage','command-usage'], ['menu','Submenu Delay','menu-submenu'],
  ]) {
    const guide = await readFile(new URL(`../node_modules/@ui-sdk/web/docs/components/${family}.md`,import.meta.url),'utf8');
    const section = guide.split('\n## ' + heading + '\n')[1].split('\n## ')[0];
    const html = section.match(/^```html\n([\s\S]*?)^```/m)[1];
    const actual = await readFile(new URL(`../../../../pronto/testdata/native-catalog/${fixture}.html`,import.meta.url),'utf8');
    assert.equal(actual, html);
  }
});

test('authored part authority covers every maintained profile without authorizing another root', () => {
  assert.deepEqual(Object.keys(controlAuthoredParts), Object.keys(controlProfiles));
  const roots = new Set(Object.values(controlProfiles).map(profile => profile.tag));
  for (const [family, parts] of Object.entries(controlAuthoredParts)) {
    assert.equal(Object.isFrozen(parts), true);
    assert.equal(new Set(parts).size, parts.length);
    for (const tag of parts) {
      assert.ok(catalog.tags.includes(tag), `${family}: unknown ${tag}`);
      assert.equal(roots.has(tag), false, `${family}: root ${tag}`);
      assert.ok(catalog.entries[controlProfiles[family].entry].includes(tag), `${family}: foreign ${tag}`);
    }
  }
  for (const [family, parts] of Object.entries(packageAuthoredParts)) {
    for (const tag of parts) {
      assert.notEqual(tag, `ui-${family}`);
      assert.ok(catalog.entries[`@ui-sdk/web/${family}`].includes(tag));
    }
  }
});

test('entry recognition grants neither alternate roots nor unreviewed same-entry parts', () => {
  for (const [family, refused] of Object.entries({
    checkbox: ['ui-checkbox-group'], toggle: ['ui-toggle-group'],
    input: ['ui-input-group', 'ui-input-clear'], 'field-input': ['ui-input', 'ui-field-set', 'ui-field-group', 'ui-field-legend'],
    tabs: ['ui-tabs-indicator', 'ui-tabs-tab-icon'], listbox: ['ui-listbox-item-icon'],
    select: ['ui-select-clear', 'ui-select-input', 'ui-select-select-all'],
    drawer: ['ui-drawer-shortcut', 'ui-drawer-outlet'], carousel: ['ui-carousel-play-toggle'],
  })) {
    for (const tag of refused) {
      assert.ok(catalog.tags.includes(tag));
      assert.equal(controlAuthoredParts[family].includes(tag), false, `${family}: ${tag}`);
    }
  }
  assert.ok(controlAuthoredParts.toggle.includes('ui-toggle-icon'));
  assert.deepEqual(controlAuthoredParts.label, []);
  assert.ok(controlAuthoredParts.rating.includes('ui-rating-item'));
  assert.ok(controlAuthoredParts.pagination.includes('ui-pagination-link'));
  assert.ok(controlAuthoredParts.select.includes('ui-select-item'));
});

test('tag catalog emission is deterministic and portable without vendor paths', async () => {
  assert.equal(catalog.version, 1);
  assert.equal(catalog.sdkVersion, '0.1.0-beta.25');
  assert.equal(catalog.tags.length, 366);
  assert.equal(Object.keys(catalog.entries).length, 56);
  const directory = await mkdtemp(join(tmpdir(), 'sdk-tags-'));
  try {
    const path = join(directory, 'sdk-tags.json');
    await emitSDKTagCatalog(path);
    const first = await readFile(path, 'utf8');
    assert.deepEqual(JSON.parse(first), {...catalog, authoredParts: {controls: controlAuthoredParts, packages: packageAuthoredParts}});
    assert.doesNotMatch(first, /node_modules|\/Users\/|dist\//);
    await emitSDKTagCatalog(path);
    assert.equal(await readFile(path, 'utf8'), first);
  } finally {
    await rm(directory, {recursive: true});
  }
});

test('tag catalog rejects changed version, unmapped entries and duplicate tags', () => {
  assert.throws(() => buildSDKTagCatalog(manifest, {...packageJson, version: 'next'}), /requires/);
  const module = manifest.modules[0];
  assert.throws(() => buildSDKTagCatalog({modules: [{...module, path: 'foreign.js'}]}, packageJson), /invalid entry/);
  assert.throws(() => buildSDKTagCatalog({modules: [{...module, declarations: [...module.declarations, ...module.declarations]}]}, packageJson), /invalid tag/);
});

test('pinned catalog recognizes exactly the custom elements registered by the SDK entries', async () => {
  const bundle = await build({stdin: {contents: Object.keys(catalog.entries).map(entry => `import ${JSON.stringify(entry)};`).join(''), resolveDir: new URL('..', import.meta.url).pathname}, bundle: true, format: 'esm', platform: 'browser', write: false, minify: true});
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage();
    await page.evaluate(() => {
      window.registered = [];
      const define = customElements.define.bind(customElements);
      customElements.define = (tag, ...args) => { registered.push(tag); return define(tag, ...args); };
    });
    await page.addScriptTag({type: 'module', content: bundle.outputFiles[0].text});
    assert.deepEqual(await page.evaluate(() => registered.sort()), catalog.tags);
  } finally {
    await browser.close();
  }
});
