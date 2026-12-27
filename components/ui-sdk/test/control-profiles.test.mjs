import assert from 'node:assert/strict';
import {test} from 'node:test';
import {controlProfiles, controlProfilesJSON} from '../src/control-profiles.js';
import {parseControlValue, validateControlConfig} from '../src/controls.js';

const families = ['checkbox', 'checkbox-group', 'switch', 'toggle', 'toggle-group', 'stepper', 'radio-group', 'segmented-control', 'tabs', 'accordion', 'collapsible', 'number-input', 'slider', 'rating', 'pagination', 'input', 'textarea', 'password-input', 'otp-input', 'listbox', 'select', 'progress', 'meter'];

const passive = ['button', 'avatar', 'separator', 'toolbar', 'scroll-area'];

test('the control registry admits exactly the reviewed stateful and passive families', () => {
  assert.deepEqual(Object.keys(controlProfiles), [...families, ...passive, 'preferences', 'file-input', 'waterfall', 'image-cropper', 'toast', 'overlays', 'row-toast', 'input-group', 'color-picker', 'tree', 'navigation-menu', 'dialog', 'alert-dialog', 'popover', 'tooltip', 'hover-card', 'drawer', 'date-input', 'time-input', 'field-input', 'date-picker', 'timeline', 'label', 'carousel', 'resizable', 'autocomplete', 'menu', 'menubar', 'command', 'field-group', 'field-set']);
  assert.deepEqual(Object.keys(JSON.parse(controlProfilesJSON)), [...families, ...passive, 'preferences', 'file-input', 'waterfall', 'image-cropper', 'toast', 'overlays', 'row-toast', 'input-group', 'color-picker', 'tree', 'navigation-menu', 'dialog', 'alert-dialog', 'popover', 'tooltip', 'hover-card', 'drawer', 'date-input', 'time-input', 'field-input', 'date-picker', 'timeline', 'label', 'carousel', 'resizable', 'autocomplete', 'menu', 'menubar', 'command', 'field-group', 'field-set']);
  for (const family of families) {
    const profile = controlProfiles[family];
    assert.equal(Object.isFrozen(profile), true);
    assert.match(profile.tag, /^ui-/);
    assert.match(profile.entry, /^@ui-sdk\/web\//);
    assert.ok(profile.state);
    assert.ok(profile.dom.document.includes('ui-sdk-shared-styles'));
    assert.equal(profile.dom.presentation[0].writes[0], 'sdk-control-state');
    assert.ok(profile.dom.presentation[0].attributes.includes('data-package-ready'));
  }
});

test('opaque boundaries are explicit and SDK template generation is limited', () => {
  assert.deepEqual(controlProfiles.slider.dom.opaque, [{part: 'ui-slider-control', templates: 'static'}, {part: 'ui-slider-value'}]);
  assert.deepEqual(controlProfiles.rating.dom.opaque, [{templates: 'static'}]);
  assert.deepEqual(controlProfiles.pagination.dom.opaque, [{part: 'ui-pagination-list', templates: 'static'}]);
  for (const family of families.filter(family => !['slider', 'rating', 'pagination', 'otp-input', 'select', 'progress', 'meter'].includes(family))) {
    assert.deepEqual(controlProfiles[family].dom.opaque, []);
  }
  assert.equal(controlProfiles.listbox.dom.rows.owner, 'ivm');
  assert.deepEqual(controlProfiles['otp-input'].dom.opaque, [{part: 'ui-otp-input-slot', many: true}]);
  assert.deepEqual(controlProfiles.select.dom.opaque, [{part: 'ui-select-value'}, {part: 'ui-select-value-icon', optional: true}, {part: 'ui-select-empty', optional: true}, {part: 'ui-select-item-text', optional: true, many: true}]);
  assert.deepEqual(controlProfiles.progress.dom.opaque, [{part: 'ui-progress-value'}]);
  assert.deepEqual(controlProfiles.meter.dom.opaque, [{part: 'ui-meter-value'}]);
  assert.equal(controlProfiles.select.dom.rows.owner, 'ivm');
  assert.deepEqual(controlProfiles.select.dom.selection, [{part: 'ui-select-input input', optional: true}]);
  assert.deepEqual(controlProfiles.select.dom.document, ['ui-sdk-shared-styles']);
  assert.deepEqual(controlProfiles['number-input'].forbiddenParts, ['ui-number-input-scrub-area', 'ui-number-input-scrub-area-cursor']);
});

test('codecs reject invalid JSON shapes and freeze collection snapshots', () => {
  assert.equal(parseControlValue('checkbox', '"indeterminate"'), 'indeterminate');
  assert.throws(() => parseControlValue('switch', '"true"'), /codec/);
  assert.equal(parseControlValue('number-input', 'null'), null);
  assert.throws(() => parseControlValue('slider', '[1,"2"]'), /codec/);
  assert.equal(parseControlValue('date-picker', '"2028-02-29"'), '2028-02-29');
  assert.equal(parseControlValue('date-picker', 'null'), null);
  assert.throws(() => parseControlValue('date-picker', '"2026-02-29"'), /codec/);
  const accordion = parseControlValue('accordion', '["one","two"]');
  assert.equal(Object.isFrozen(accordion), true);
  assert.throws(() => accordion.push('three'), TypeError);
  const selected = parseControlValue('listbox', '["ana"]', {multiple: true});
  assert.equal(Object.isFrozen(selected), true);
  assert.throws(() => parseControlValue('pagination', '1.5'), /codec/);
  assert.throws(() => parseControlValue('slider', '17', {min: 0, max: 10}), /codec/);
  assert.throws(() => parseControlValue('otp-input', '"abc"', {pattern: 'digits'}), /codec/);
  assert.throws(() => parseControlValue('otp-input', '"abc"'), /codec/);
  assert.throws(() => parseControlValue('rating', '9'), /codec/);
  assert.equal(parseControlValue('rating', '0.3', {step: 0.1}), 0.3);
  assert.equal(parseControlValue('rating', '0.6', {step: 0.2}), 0.6);
  assert.equal(parseControlValue('rating', '0.3333', {step: 1 / 3}), 0.3333);
  assert.throws(() => parseControlValue('pagination', '3', {total: 20, 'page-size': 10}), /codec/);
  assert.throws(() => parseControlValue('select', '["ana"]'), /codec/);
  assert.deepEqual(parseControlValue('select', '["ana"]', {multiple: true}), ['ana']);
});

test('static config is family-scoped and fails closed', () => {
  validateControlConfig('slider', {min: 0, max: 10, orientation: 'horizontal'});
  validateControlConfig('select', {filter: false, presentation: 'popover'});
  assert.throws(() => validateControlConfig('input', {disabled: true}), /Unsupported control field/);
  assert.throws(() => validateControlConfig('slider', {format: {style: 'decimal'}}), /Unsupported control field/);
  assert.throws(() => validateControlConfig('select', {filter: 'fuzzy'}), /Invalid static filter/);
  assert.throws(() => validateControlConfig('select', {presentation: 'sheet'}), /Invalid static presentation/);
  assert.throws(() => validateControlConfig('select', {modal: true}), /Invalid static modal/);
  assert.throws(() => validateControlConfig('otp-input', {'max-length': 0}), /Invalid static max-length/);
  assert.throws(() => validateControlConfig('pagination', {'page-count': 1.5}), /Invalid static page-count/);
});


test('passive profiles have no row bindings or blanket opaque descendants', () => {
  for (const family of passive) {
    const profile = controlProfiles[family];
    assert.equal(profile.state, null);
    assert.deepEqual(profile.dom.opaque, []);
    assert.throws(() => parseControlValue(family, 'null'), /no bindable state/);
    assert.throws(() => validateControlConfig(family, {action: 'callback'}), /Unsupported control field/);
  }
  assert.deepEqual(controlProfiles.button.interactiveParts, []);
  assert.deepEqual(controlProfiles.toolbar.interactiveParts, []);
  assert.throws(() => validateControlConfig('scroll-area', {'scroll-hide-delay': -1}), /Invalid static/);
});

test('required overlay parts are owned static descendants, including drawer viewport placement', async () => {
  const {parseHTML} = await import('linkedom');
  const {validateControlStructure} = await import('../src/controls.js');
  const root = html => parseHTML(`<html><body>${html}</body></html>`).document.body.firstElementChild;
  for (const family of ['dialog','alert-dialog','popover','tooltip','hover-card','drawer']) {
    const tag = `ui-${family}`;
    const content = `<${tag}-content></${tag}-content>`;
    const required = family === 'drawer' ? `<ui-drawer-viewport>${content}</ui-drawer-viewport>` : content;
    const profile = controlProfiles[family];
    assert.doesNotThrow(() => validateControlStructure(root(`<${tag}>${required}</${tag}>`), profile));
    for (const invalid of ['', required + required, `<section data-live="rows">${required}</section>`, `<template>${required}</template>`, `<${tag}>${required}</${tag}>`]) {
      assert.throws(() => validateControlStructure(root(`<${tag}>${invalid}</${tag}>`), profile), /requires.*static/);
    }
    assert.doesNotThrow(() => validateControlStructure(root(`<${tag}>${required}<${tag}>${required}</${tag}></${tag}>`), profile));
  }
  assert.throws(() => validateControlStructure(root('<ui-drawer><ui-drawer-viewport></ui-drawer-viewport><ui-drawer-content></ui-drawer-content></ui-drawer>'), controlProfiles.drawer), /requires.*static/);
});

test('waterfall row data requires finite timing and unique keys across the trace', () => {
  const span = {value: 'build', label: 'Build', start: 0, duration: 1};
  const trace = (items) => parseControlValue('waterfall', JSON.stringify(items));
  assert.deepEqual(trace([span]), [span]);
  for (const items of [[{...span, children: [span]}], [{...span, duration: -1}],
      [{...span, start: Number.MAX_VALUE, duration: Number.MAX_VALUE}]]) {
    assert.throws(() => trace(items), /codec/);
  }
});
