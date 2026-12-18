import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {buildNestedApiCatalog} from '../audit/nested-api-catalog.mjs';

const packageDir = new URL('../node_modules/@ui-sdk/web/', import.meta.url).pathname;
const catalog = buildNestedApiCatalog({packageDir});
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

test('pinned nested API/controller methods are inventory-backed by TypeScript declarations', () => {
  assert.equal(catalog.version, '0.1.0-beta.26');
  assert.ok(catalog.sources.length > 3);
  assert.ok(catalog.documentation.length > 3);
  assert.ok(catalog.surfaces.length > 10);
  assert.equal(catalog.surfaces.every(surface => surface.sourceKey && surface.category && surface.reason && ['documented','public','internal','uncertain'].includes(surface.scope)), true);
  assert.equal(catalog.surfaces.filter(surface => surface.category === 'unknown').length, 0);
  assert.ok(catalog.surfaces.some(surface => surface.entrypoints.includes('calendar') && surface.types.includes('CalendarController') && surface.path === 'focus' && surface.category === 'fixed-command' && surface.scope === 'documented'));
  assert.ok(catalog.surfaces.some(surface => surface.entrypoints.includes('carousel') && surface.path === 'subscribe' && surface.category === 'callback' && surface.scope === 'documented'));
  assert.ok(catalog.surfaces.some(surface => surface.entrypoints.includes('resizable') && surface.path === 'subscribePanelCount' && surface.category === 'callback' && surface.scope === 'documented'));
  assert.equal(catalog.surfaces.some(surface => surface.path === 'clear' && surface.sourceKey.includes('/foundation/focus/roving-focus.')), false);
  assert.ok(catalog.surfaces.some(surface => surface.entrypoints.includes('calendar') && surface.path === 'getValue' && surface.category === 'pure-read'));
  assert.ok(catalog.surfaces.some(surface => surface.entrypoints.includes('button') && surface.path === 'internal.press' && surface.category === 'DOMtarget' && surface.scope === 'internal'));
  assert.ok(catalog.surfaces.some(surface => surface.entrypoints.includes('overlays')));
});

test('a pinned nested declaration signature or source change requires a new parity classification', () => {
  const shape = catalog.surfaces.map(({sourceKey, kind, path, type, category, scope, entrypoints, types}) => ({sourceKey, kind, path, type, category, scope, entrypoints, types}));
  assert.equal(digest({sources: catalog.sources, documentation: catalog.documentation, shape}), 'bdb256d603d29d9bd2243f9f8d15b1d813825db1c88090c61237a7c52d3f5d1d');
});
