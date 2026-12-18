import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, readdir} from 'node:fs/promises';
import {test} from 'node:test';
import {ambientTargetInventory, buildParityCatalog, pinnedEntrypoints, pinnedWebVersion, unadoptedEntrypoints} from '../src/parity-catalog.js';
import {controlProfiles} from '../src/control-profiles.js';

const readJson = path => readFile(new URL(path, import.meta.url), 'utf8').then(JSON.parse);
const [manifest, packageJson, componentDocs] = await Promise.all([readJson('../node_modules/@ui-sdk/web/custom-elements.json'), readJson('../node_modules/@ui-sdk/web/package.json'), readdir(new URL('../node_modules/@ui-sdk/web/docs/components/', import.meta.url))]);
const documentedEntrypoints = componentDocs.filter(file => file.endsWith('.md')).map(file => file.slice(0, -3));
const catalog = buildParityCatalog({manifest, packageJson, profiles: controlProfiles, documentedEntrypoints});
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

test('maintained control profiles and specialized integrations cover the pinned entrypoints', async () => {
  const specializedRuntime = await readFile(new URL('../src/runtime.js', import.meta.url), 'utf8');
  const entries = new Set([...specializedRuntime.matchAll(/import (?:\{[^}]*\} from )?'@ui-sdk\/web\/([^']+)'/g)].map(match => match[1]));
  for (const profile of Object.values(controlProfiles)) {
    for (const entry of [profile.entry, ...(profile.additionalEntries ?? [])]) {
      entries.add(entry.slice('@ui-sdk/web/'.length));
    }
  }
  // stepper was added in 0.1.0-beta.26; keep it recognized in sdk-tags.json while deferring control-profile adoption.
  assert.deepEqual([...entries, ...unadoptedEntrypoints].sort(), pinnedEntrypoints);
});

test('the parity catalog classifies every pinned web-component surface', () => {
  assert.equal(packageJson.version, pinnedWebVersion);
  assert.equal(catalog.coverage, 'generic-control-profiles-only');
  assert.deepEqual(catalog.entrypoints, pinnedEntrypoints);
  assert.equal(Object.keys(controlProfiles).length, 55);
  assert.equal(new Set(manifest.modules.flatMap(module => (module.declarations ?? []).filter(declaration => declaration.customElement).map(declaration => declaration.tagName))).size, 377);
  assert.equal(catalog.surfaces.length, 2807);
  assert.equal(catalog.surfaces.filter(surface => surface.status === 'supported').length, 322);
  assert.equal(catalog.surfaces.filter(surface => surface.status === 'declarative-capability-needed').length, 2485);
  assert.equal(catalog.surfaces.filter(surface => surface.status === 'inherently-imperative').length, 0);
  assert.equal(catalog.surfaces.every(surface => ['documented','public','internal','uncertain'].includes(surface.scope)), true);
  assert.ok(catalog.surfaces.filter(surface => surface.scope === 'documented').length > 0);
  assert.equal(catalog.surfaces.find(surface => surface.key === 'calendar:ui-calendar:attribute:mode').scope, 'documented');
  assert.equal(catalog.surfaces.every(surface => surface.reason.length > 0), true);
  assert.equal(catalog.surfaces.filter(surface => surface.memberKind === 'method').every(surface => surface.status === 'declarative-capability-needed'), true);
  assert.equal(catalog.surfaces.find(surface => surface.key === 'autocomplete:ui-autocomplete:member:controller').status, 'declarative-capability-needed');
  assert.equal(catalog.surfaces.find(surface => surface.key === 'calendar:ui-calendar:member:api').capability, 'fixed-command');
  assert.equal(catalog.surfaces.find(surface => surface.key === 'calendar:ui-calendar:member:unavailable').capability, 'pure-callback-projection');
  assert.equal(catalog.surfaces.find(surface => surface.key === 'calendar:ui-calendar:event:valuechange').capability, 'event-effect-bridge');
  assert.equal(catalog.surfaces.find(surface => surface.key === 'autocomplete:ui-autocomplete:member:container').capability, 'declared-target-reference');
});

test('every DOM-bearing SDK surface has a narrow declared replacement', () => {
  const ambient = ambientTargetInventory(catalog);
  assert.equal(ambient.length, 58);
  assert.deepEqual(Object.fromEntries(Object.entries(Object.groupBy(ambient, surface => surface.category)).map(([category, surfaces]) => [category, surfaces.length])), {'target-input': 54, 'target-output': 2, 'inherited-platform-internals': 2});
  assert.equal(ambient.filter(surface => surface.category === 'target-input').every(surface => ['one', 'many'].includes(surface.cardinality) && typeof surface.targetRole === 'string'), true);
  assert.equal(ambient.filter(surface => surface.category === 'target-input').every(surface => surface.capability === 'declared-target-reference'), true);
  assert.deepEqual(ambient.filter(surface => surface.category === 'target-output').map(surface => surface.key), ['toast:ui-toast-region:member:renderToast', 'token-input:ui-token-input:member:renderToken']);
  assert.equal(ambient.filter(surface => surface.category === 'target-output').every(surface => surface.capability === 'declared-template-output'), true);
  assert.deepEqual(ambient.filter(surface => surface.category === 'inherited-platform-internals').map(surface => surface.key), ['file-input:ui-file-input:member:controller', 'file-input:ui-file-input:member:api']);
  assert.equal(ambient.filter(surface => surface.category === 'inherited-platform-internals').every(surface => surface.capability === 'platform-effect-adapter'), true);
});

test('pinned public API changes require an explicit parity decision', () => {
  const publicShape = catalog.surfaces.map(({key, kind, type, memberKind, fieldName, default: value}) => ({key, kind, type, memberKind, fieldName, default: value}));
  assert.equal(digest(publicShape), 'ee85ac5f841090b5beb12e2e2113f4bff7cd8c7e66a64423e94fc6e2883b1dca');
  assert.equal(digest(manifest), 'e254acba52144c6602e24a22e7c10f89bc65e7b928287660b583ae1a861c93f3');
});
