import {acquireSDKController} from './sdk-controller.js';
import {validateWaterfall, waterfallItems} from './waterfall-profile.js';
import {validateCropper} from './image-cropper-profile.js';
import {validateFilePicker} from './file-input-profile.js';
import {bindCommands} from '../../action-binding.js';
import {commandProfiles} from './command-profiles.js';
import {localControls, repeatedControls} from './native-controls.js';
import {isCalendarDate} from './calendar.js';
import {bindValue, mountInteraction, rowChannel} from '../../interaction-adapter.js';
import {beginCarouselPageAdmission, validateCarouselStaticItems} from './carousel-readiness.js';
import {beginResizableLayoutAdmission} from './resizable-readiness.js';
import {registeredControlCodec} from './control-codecs.js';
import {bindControlTargets, resolveControlTargets} from './control-targets.js';
import {controlProfiles, controlProfilesJSON} from './control-profiles.js';

const name = /^[a-z][a-z0-9_-]*$/;
const rejected = Symbol('rejected control value');

function frozenArray(value) {
  return Object.freeze([...value]);
}

function number(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function checked(value) {
  return value === true || value === false || value === 'indeterminate';
}

const codecs = {
  'waterfall-items': waterfallItems,
  'calendar-date': {accepts: value => value === null || isCalendarDate(value)},
  boolean: {accepts: value => typeof value === 'boolean'},
  checked: {accepts: checked},
  string: {accepts: value => typeof value === 'string'},
  'nullable-string': {accepts: value => value === null || typeof value === 'string'},
  number: {accepts: number},
  'nullable-number': {accepts: value => value === null || number(value)},
  'finite-number-array': {
    accepts: value => Array.isArray(value) && value.every(number),
    copy: frozenArray,
    equal: (left, right) => left.length === right.length && left.every((item, index) => Object.is(item, right[index])),
  },
  'string-array': {
    accepts: value => Array.isArray(value) && value.every(item => typeof item === 'string'),
    copy: frozenArray,
    equal: (left, right) => left.length === right.length && left.every((item, index) => item === right[index]),
  },
  'number-or-array': {
    accepts: value => number(value) || Array.isArray(value) && value.every(number),
    copy: value => Array.isArray(value) ? frozenArray(value) : value,
    equal: (left, right) => Array.isArray(left) && Array.isArray(right) ? left.length === right.length && left.every((item, index) => item === right[index]) : Object.is(left, right),
  },
  'item-keys': {
    accepts: value => value === null || typeof value === 'string' || Array.isArray(value) && value.every(item => typeof item === 'string'),
    copy: value => Array.isArray(value) ? frozenArray(value) : value,
    equal: (left, right) => Array.isArray(left) && Array.isArray(right) ? left.length === right.length && left.every((item, index) => item === right[index]) : Object.is(left, right),
  },
};

function codecFor(state, config) {
  if (codecs[state.codec]) return codecs[state.codec];
  const selected = registeredControlCodec(state.codec);
  return {accepts:value => selected.accepts(value, config)};
}

function checkedObject(value, allowed, message) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw TypeError(message);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw Error(`Unsupported control field: ${key}`);
}

function checkStatic(profile, values) {
  checkedObject(values, Object.keys(profile.static), 'Control static options must be an object');
  for (const [key, value] of Object.entries(values)) {
    const rule = profile.static[key];
    const valid = rule.type === 'boolean' ? typeof value === 'boolean' :
      rule.type === 'number' ? number(value) :
      rule.type === 'string' ? typeof value === 'string' :
      rule.type === 'enum' ? rule.values.includes(value) : false;
    if (!valid) throw TypeError(`Invalid static ${key}`);
  }
}

function applyStatic(element, profile, values) {
  for (const key of Object.keys(profile.static)) if (!(key in values)) element.removeAttribute(key);
  for (const [key, value] of Object.entries(values)) {
    if (profile.static[key].type === 'boolean') {
      if (value) element.setAttribute(key, '');
      else if (key === 'disabled' || key === 'required') element.removeAttribute(key);
      else element.setAttribute(key, 'false');
    } else element.setAttribute(key, String(value));
  }
}

function effectiveConfig(family, config) {
  if (family === 'image-cropper') {
    if (!/^(?:[a-zA-Z0-9_.~-]+\/)*[a-zA-Z0-9_.~-]+$/.test(config.src ?? '') || config.src.split('/').includes('..')) throw Error('Image cropper needs a relative app image path');
    for (const key of ['aspect-ratio','max-zoom','min-width','min-height']) {
      if (config[key] !== undefined && !(config[key] > 0)) throw Error('Image cropper ' + key + ' must be positive');
    }
  }
  if (family === 'scroll-area' && config['scroll-hide-delay'] !== undefined && config['scroll-hide-delay'] < 0) throw TypeError('Invalid static scroll-hide-delay');
  if (family === 'pagination') {
    if (config['page-count'] !== undefined && (!Number.isInteger(config['page-count']) || config['page-count'] < 1)) throw TypeError('Invalid static page-count');
    if (config.total !== undefined && config.total < 0) throw TypeError('Invalid static total');
    if (config['page-size'] !== undefined && config['page-size'] <= 0) throw TypeError('Invalid static page-size');
    const pageCount = config['page-count'] ?? (config.total === undefined ? 1 : Math.max(1, Math.ceil(config.total / (config['page-size'] ?? 10))));
    return {...config, 'page-count': pageCount};
  }
  if (family === 'rating') {
    const max = config.max ?? 5;
    const step = config.step ?? 1;
    if (!Number.isInteger(max) || max < 1) throw TypeError('Invalid static max');
    if (!(step > 0 && step <= 1)) throw TypeError('Invalid static step');
    return {...config, max, step};
  }
  if (family === 'otp-input') {
    const maxLength = config['max-length'] ?? 6;
    if (!Number.isInteger(maxLength) || maxLength < 1) throw TypeError('Invalid static max-length');
    return {...config, 'max-length': maxLength, pattern: config.pattern ?? 'digits'};
  }
  if (family === 'carousel') {
    if (config['slides-per-page'] !== undefined && (!Number.isInteger(config['slides-per-page']) || config['slides-per-page'] < 1)) throw TypeError('Invalid static slides-per-page');
    return config;
  }
  return config;
}

function selectedKeys(root, tag, value) {
  if (value === null) return true;
  const keys = Array.isArray(value) ? value : [value];
  const itemTag = tag === 'ui-select' ? 'ui-select-item' : 'ui-listbox-item';
  const available = new Set([...root.querySelectorAll(itemTag)].filter(item => item.closest(tag) === root && !item.hasAttribute('disabled')).map(item => item.getAttribute('value')));
  return keys.every(key => available.has(key));
}

function configAccepts(family, value, config) {
  if (family === 'color-picker') return /^#[a-f0-9]{6}([a-f0-9]{2})?$/.test(value);
  const between = value => (config.min === undefined || value >= config.min) && (config.max === undefined || value <= config.max);
  if (family === 'pagination') return Number.isInteger(value) && value >= 1 && (config['page-count'] === undefined || value <= config['page-count']);
  if (family === 'carousel') return Number.isInteger(value) && value >= 1;
  if (family === 'slider') {
    const values = Array.isArray(value) ? value : [value];
    return values.every(between) && values.every((item, index) => index === 0 || item >= values[index - 1]);
  }
  if (family === 'number-input') return value === null || between(value);
  if (family === 'rating') {
    const parts = Math.round(1 / config.step);
    if (value === null) return true;
    for (let index = 1; index <= config.max; index++) for (let part = 1; part <= parts; part++) {
      if (value === Number((index - 1 + part / parts).toFixed(4))) return true;
    }
    return false;
  }
  if (family === 'otp-input') {
    const pattern = config.pattern === 'digits' ? /^[0-9]*$/ : config.pattern === 'letters' ? /^[A-Za-z]*$/ : config.pattern === 'alphanumeric' ? /^[A-Za-z0-9]*$/ : /^.*$/;
    return pattern.test(value) && (config['max-length'] === undefined || value.length <= config['max-length']);
  }
  if (family === 'listbox' || family === 'select') return config.multiple ? Array.isArray(value) : value === null || typeof value === 'string';
  if (family === 'toggle-group') return Array.isArray(value) && (config.multiple ? true : value.length <= 1);
  return true;
}

function canonicalGroupSelection(available, value) {
  if (!Array.isArray(value)) return false;
  const requested = new Set(value);
  return requested.size === value.length &&
    value.every(key => available.includes(key)) &&
    available.filter(key => requested.has(key)).every((key, index) => key === value[index]);
}

function matchesStructure(root, profile, value) {
  if (profile.tag === 'ui-tree') return value === null || ownParts(root, profile, 'ui-tree-item').some(item => !item.hasAttribute('disabled') && item.getAttribute('value') === value);
  if (profile.tag === 'ui-stepper') return value === null || ownParts(root, profile, 'ui-stepper-item').some(item => !item.hasAttribute('disabled') && item.getAttribute('value') === value);
  if (profile.tag === 'ui-checkbox-group') {
    const available = ownParts(root, profile, 'ui-checkbox').filter(el => !el.hasAttribute('parent') && el.hasAttribute('value')).map(el => el.getAttribute('value'));
    return canonicalGroupSelection(available, value);
  }
  if (profile.tag === 'ui-toggle-group') {
    const available = ownParts(root, profile, 'ui-toggle').filter(el => el.hasAttribute('value')).map(el => el.getAttribute('value'));
    return canonicalGroupSelection(available, value);
  }
  if (profile.tag === 'ui-resizable') return Array.isArray(value) && ownParts(root, profile, 'ui-resizable-panel').length === value.length;
  if (profile.tag !== 'ui-slider') return true;
  const thumbs = root.querySelectorAll(':scope > ui-slider-control ui-slider-thumb').length;
  return thumbs === (Array.isArray(value) ? value.length : 1);
}

export function validateControlAdmission(root, profile, value) {
  if (!matchesStructure(root, profile, value)) throw TypeError('Control binding value does not match its structure');
}

function resetTransient(root, profile, phase = 'mount') {
  for (const operation of profile.lifecycle ?? []) {
    if (operation.phase !== undefined && operation.phase !== 'dispose') throw Error(`Unsupported lifecycle phase: ${operation.phase}`);
    if (operation.phase === 'dispose' && phase !== 'dispose') continue;
    if (operation.reset === 'file-intake') root.controller.setIntakeActive(phase === 'mount');
    else if (operation.reset === 'crop-transient') root.controller.resetTransient();
    else if (operation.reset === 'temporal-segments') root.api.clear();
    else if (operation.reset !== undefined) throw Error(`Unsupported lifecycle reset: ${operation.reset}`);
    else root[operation.property] = operation.value;
  }
}

function readinessFor(root, profile) {
  if (profile.readiness === undefined) return undefined;
  if (!['sdk-page-count-bound-v1', 'sdk-panel-count-bound-v1'].includes(profile.readiness.kind)) throw Error(`Unsupported control readiness: ${profile.readiness.kind}`);
  return profile.readiness;
}

function represented(codec, expected, actual) {
  return (codec.equal ?? Object.is)(expected, actual);
}

function bindingValue(text, codec) {
  if (typeof text !== 'string') throw TypeError('Control binding field must contain JSON text');
  const value = JSON.parse(text);
  if (!codec.accepts(value)) throw TypeError('Control binding value does not match its codec');
  return codec.copy ? codec.copy(value) : value;
}

export function controlProfile(family) {
  const profile = controlProfiles[family];
  if (!profile) throw Error(`Unsupported control family: ${family}`);
  return profile;
}

export {controlProfilesJSON};

export function validateControlConfig(family, config = {}) {
  const profile = controlProfile(family);
  checkStatic(profile, config);
  if (profile.state && !codecs[profile.state.codec]) return registeredControlCodec(profile.state.codec).validateConfig(config);
  return effectiveConfig(family, config);
}

export function parseControlValue(family, serialized, config = {}) {
  const profile = controlProfile(family);
  if (!profile.state) throw Error(`Control ${family} has no bindable state`);
  const effective = validateControlConfig(family, config);
  if (typeof serialized !== 'string') throw TypeError('Control value must be JSON text');
  const codec = codecFor(profile.state, effective);
  const value = JSON.parse(serialized);
  if (!codec.accepts(value) || !configAccepts(family, value, effective)) throw TypeError('Control binding value does not match its codec');
  return codec.copy ? codec.copy(value) : value;
}

export const validateControlValue = parseControlValue;

function ownParts(root, profile, selector) {
  return [...root.querySelectorAll(selector)].filter(part => part.closest(profile.tag) === root);
}

function hasDynamicAncestorInside(element, root) {
  for (let node = element; node && node !== root; node = node.parentElement) {
    if (node.matches('template, [data-live]')) return true;
  }
  return false;
}

function isNestedDynamic(element, root, repeated) {
  return repeated ? hasDynamicAncestorInside(element, root) : Boolean(element.closest('template, [data-live]'));
}

export function controlStateElement(root, profile, {repeated = false} = {}) {
  const parts = profile.state?.part ? ownParts(root, profile, profile.state.part) : [root];
  if (parts.length !== 1 || isNestedDynamic(parts[0], root, repeated)) throw Error(`Control ${profile.tag} requires one static state part`);
  return parts[0];
}

function staticMenuLabel(element, paletteItem = false) {
  return !element.closest('template,[data-live]') && [...element.querySelectorAll('*')].every(child =>
    (child.closest('ui-command-item-icon,ui-menu-item-icon') || child.localName === 'span' ||
      (!paletteItem && child.localName === 'ui-menu-item-indicator' && child.parentElement === element) ||
      (!paletteItem && child.localName === 'ui-menu-shortcut' && child.parentElement === element && !child.children.length) ||
      (paletteItem && child.localName === 'ui-command-item-text' && child.parentElement === element) ||
      (paletteItem && child.localName === 'mark' && child.parentElement.localName === 'ui-command-item-text') ||
      (paletteItem && child.localName === 'ui-command-shortcut' && child.parentElement === element && element.matches('[shortcut],[data-sdk-shortcut]') && !child.children.length)) &&
    !child.matches('[tabindex],[contenteditable],[role],[data-live]'));
}

function validateActionItems(content, palette, values) {
  const tag = palette ? 'ui-command' : 'ui-menu';
  const grouped = content.localName === tag + '-group';
  for (const item of content.children) {
    if (!palette && item.localName === 'ui-menu-arrow') {
      if (item.textContent.trim() || item.children.length || item.closest('template,[data-live]')) throw Error('A menu arrow must be empty and static');
      continue;
    }
    if (item.localName === tag + '-group') {
      if (grouped || item.closest('template,[data-live]')) throw Error('Action groups must be static and cannot nest inside another group');
      validateActionItems(item, palette, values);
      continue;
    }
    if (item.localName === tag + '-group-label') {
      if (!grouped || item !== content.firstElementChild || !staticMenuLabel(item)) throw Error('An action group label must be the first child of its group and contain static text');
      continue;
    }
    if (item.localName === tag + '-separator') {
      if (item.textContent.trim() || item.children.length || item.closest('template,[data-live]')) throw Error('An action separator must be empty and static');
      continue;
    }
    if (!palette && item.localName === 'ui-menu-sub') {
      const [trigger, panel] = item.children;
      if (item.children.length !== 2 || trigger.localName !== 'ui-menu-sub-trigger' ||
          panel.localName !== 'ui-menu-sub-content' || !staticMenuLabel(trigger) || panel.closest('template,[data-live]')) {
        throw Error('Submenu requires one static local trigger followed by its content');
      }
      validateActionItems(panel, false, values);
      continue;
    }
    const value = item.getAttribute('value');
    if (item.localName !== (palette ? 'ui-command-item' : 'ui-menu-item') || !value || /[{}]/.test(value) ||
        values.has(value) || !staticMenuLabel(item, palette)) {
      throw Error('Menu requires static text items with unique values');
    }
    values.add(value);
  }
}

export function validateControlStructure(root, profile, {authored = true, repeated = false} = {}) {
  if (repeated && authored && (root.hasAttribute('id') || root.querySelector('[id]'))) {
    throw Error(`Repeated ${profile.tag} cannot declare static id attributes`);
  }
  if (authored && profile.notifications && root.children.length) throw Error('A native notification region needs an empty local queue');
  if (profile.rowOnly && authored && !repeated) throw Error(`${profile.tag} with an authored toast belongs in a row`);
  if (profile.rowOnly && authored && (root.children.length !== 1 || !root.firstElementChild.matches('ui-toast[hidden]'))) {
    throw Error('A toast region in a row holds one ui-toast, authored hidden');
  }
  if (profile.tag === 'ui-image-cropper' && authored) validateCropper(root);
  if (profile.tag === 'ui-waterfall' && authored) validateWaterfall(root);
  if (profile.tag === 'ui-file-input') validateFilePicker(root, authored);
  if (profile.tag === 'ui-input-group') {
    const fields = root.querySelectorAll('input, textarea');
    if (fields.length !== 1 || !fields[0].matches('ui-input > input,ui-textarea > textarea') || isNestedDynamic(fields[0], root, repeated)) {
      throw Error('Input group needs one static text control');
    }
    for (const clear of ownParts(root, profile, 'ui-input-clear')) {
      if (clear.children.length !== 1 || clear.firstElementChild.localName !== 'button') throw Error('Input clear needs a native button');
    }
  }
  if (profile.tag === 'ui-color-picker') {
    for (const editor of ownParts(root, profile, 'ui-color-picker-input,ui-color-picker-channel-input')) {
      if (editor.children.length !== 1 || editor.firstElementChild.localName !== 'input') throw Error('Color picker editors need one authored native input');
    }
  }
  if (profile.tag === 'ui-navigation-menu') {
    for (const trigger of ownParts(root, profile, 'ui-navigation-menu-trigger')) {
      if (trigger.children.length !== 1 || trigger.firstElementChild.localName !== 'button' ||
          !trigger.parentElement.matches('ui-navigation-menu-item') || !trigger.parentElement.querySelector(':scope > ui-navigation-menu-content')) {
        throw Error('Navigation trigger needs a native button and a sibling panel inside its item');
      }
    }
    for (const link of ownParts(root, profile, 'ui-navigation-menu-link')) {
      if (link.children.length !== 1 || !link.firstElementChild.matches('a[href]')) throw Error('Navigation link needs a native anchor');
    }
  }
  if (profile.tag === 'ui-tree') {
    const seen = new Set();
    if (root.querySelector('template,[data-live]')) throw Error('Tree requires statically authored items');
    for (const item of ownParts(root, profile, 'ui-tree-item')) {
      const key = item.getAttribute('value');
      if (!key || /[{}]/.test(key) || seen.has(key) || !item.parentElement.matches('ui-tree,ui-tree-group') ||
          item.querySelectorAll(':scope > ui-tree-item-label').length !== 1) throw Error('Tree items need a distinct literal value and one label');
      seen.add(key);
    }
  }
  if (profile.tag === 'ui-checkbox-group' || profile.tag === 'ui-toggle-group') {
    const itemTag = profile.tag === 'ui-checkbox-group' ? 'ui-checkbox' : 'ui-toggle';
    if (root.querySelector('template,[data-live]')) throw Error(`${profile.tag} requires statically authored items`);
    const seen = new Set();
    for (const item of ownParts(root, profile, itemTag)) {
      if (itemTag === 'ui-checkbox' && item.hasAttribute('parent')) continue;
      const key = item.getAttribute('value');
      if (!key || /[{}]/.test(key) || seen.has(key)) throw Error(`${profile.tag} items need a distinct literal value`);
      seen.add(key);
    }
  }
  if (profile.tag === 'ui-stepper') {
    if (root.querySelector('template,[data-live]')) throw Error('Stepper requires statically authored items');
    const seen = new Set();
    for (const item of ownParts(root, profile, 'ui-stepper-item')) {
      const key = item.getAttribute('value');
      if (!key || /[{}]/.test(key) || seen.has(key)) throw Error('Stepper items need a distinct literal value');
      seen.add(key);
    }
    for (const control of ownParts(root, profile, 'ui-stepper-trigger, ui-stepper-previous, ui-stepper-next')) {
      if (control.children.length !== 1 || control.firstElementChild.localName !== 'button') {
        throw Error(`${control.localName} requires one native button`);
      }
    }
  }
  if (profile.tag === 'ui-toggle' || profile.tag === 'ui-toggle-group') {
    for (const icon of ownParts(root, profile, 'ui-toggle-icon')) {
      if (!icon.parentElement.matches('ui-toggle > button') || icon.querySelector('button,a,input,[data-live],template')) {
        throw Error('A toggle icon belongs inside its native button');
      }
    }
  }
  if (profile.tag === 'ui-command' || profile.tag === 'ui-menu') {
    for (const icon of ownParts(root, profile, profile.tag + '-item-icon')) {
      if (icon.parentElement.localName !== profile.tag + '-item') throw Error('An item icon belongs directly inside its item');
      for (const shape of icon.querySelectorAll('*')) {
        if (!(shape.parentElement === icon ? shape.localName === 'svg' : shape.matches('g,path,circle,ellipse,line,polyline,polygon,rect')) ||
            [...shape.attributes].some(attr => !/^(xmlns|viewbox|width|height|class|aria-hidden|focusable|fill|fill-rule|clip-rule|stroke(?:-width|-linecap|-linejoin|-dasharray|-opacity)?|opacity|transform|d|r|rx|ry|cx|cy|x|y|x1|y1|x2|y2|points)$/i.test(attr.name) ||
              /url\s*\(|[{}]/i.test(attr.value) || attr.name === 'focusable' && attr.value !== 'false')) {
          throw Error('Item icons accept static decorative SVG shapes');
        }
      }
    }
  }
  if (profile.tag === 'ui-command') {
    for (const text of ownParts(root, profile, 'ui-command-item-text')) {
      const generatedMark = child => !authored && child.localName === 'mark' && !child.children.length && !child.attributes.length;
      if (text.parentElement.localName !== 'ui-command-item' || [...text.children].some(child => !generatedMark(child))) {
        throw Error('Command item text needs a plain text label directly inside its item');
      }
    }
  }
  if (profile.tag === 'ui-dialog') {
    for (const label of ownParts(root, profile, 'ui-dialog-shortcut')) {
      if (!label.matches('ui-dialog-trigger:is([shortcut],[data-sdk-shortcut]) > button > ui-dialog-shortcut') || label.children.length) throw Error('A dialog shortcut label belongs inside the shortcut trigger button and may contain only text');
    }
  }
  if (profile.tag === 'ui-field-set' && (root.children.length !== 1 ||
      root.firstElementChild.localName !== 'fieldset' || isNestedDynamic(root.firstElementChild, root, repeated))) {
    throw Error('Field set requires one local native fieldset');
  }
  if (profile.tag === 'ui-menubar' && [...root.children].some(child => child.localName !== 'ui-menu')) throw Error('Menubar requires local child menus');
  if (profile.tag === 'ui-command' || profile.tag === 'ui-menu') {
    const palette = profile.tag === 'ui-command';
    const children = [...root.children];
    const empty = palette && children[1]?.localName === 'ui-command-empty' ? children.splice(1, 1)[0] : null;
    if (empty && (empty.children.length || empty.closest('template,[data-live]'))) throw Error('Command empty message requires static text');
    const [trigger, content] = children;
    const validTrigger = palette
      ? trigger?.localName === 'ui-command-input' && trigger.children.length === 1 && trigger.firstElementChild.localName === 'input'
      : (trigger?.localName === 'ui-menu-trigger' && trigger.children.length === 1 && trigger.firstElementChild.localName === 'button') ||
        (trigger?.localName === 'ui-menu-context-trigger' &&
          !trigger.querySelector('template,[data-live],button,a,input,select,textarea') &&
          ![...trigger.querySelectorAll('*')].some(el => el.localName.startsWith('ui-')));
    if (children.length !== 2 || !validTrigger ||
        content.localName !== (palette ? 'ui-command-list' : 'ui-menu-content')) throw Error(profile.tag + ' requires a local control and item list');
    validateActionItems(content, palette, new Set());
  }
  if (profile.tag === 'ui-resizable') {
    const parts = ownParts(root, profile, 'ui-resizable-panel, ui-resizable-handle');
    const children = [...root.children];
    if (parts.length < 3 || parts.length % 2 !== 1 || parts.length !== children.length || parts.some((part, index) => part !== children[index] || part.localName !== (index % 2 ? 'ui-resizable-handle' : 'ui-resizable-panel') || part.closest('template, [data-live]'))) throw Error('Resizable requires static alternating panels and handles with at least two panels');
    const templates = [...root.querySelectorAll('template')].filter(template => template.closest(profile.tag) === root);
    while (templates.length) {
      const template = templates.pop();
      if (template.content.querySelector('ui-resizable-panel, ui-resizable-handle')) throw Error('Resizable panels and handles cannot be templated');
      templates.push(...template.content.querySelectorAll('template'));
    }
  }
  for (const attribute of profile.forbiddenRootAttributes ?? []) {
    if (root.hasAttribute(attribute)) throw Error(`Control ${profile.tag} does not support root ${attribute}`);
  }
  for (const selector of profile.forbiddenParts ?? []) {
    const forbidden = [...root.querySelectorAll(selector)].filter(part => part.closest(profile.tag) === root || part.matches(profile.tag) && part.parentElement?.closest(profile.tag) === root);
    if (forbidden.length) throw Error(`Control ${profile.tag} does not support ${selector}`);
  }
  for (const selector of profile.requiredParts ?? []) {
    const parts = ownParts(root, profile, selector);
    if (parts.length !== 1) throw Error(`Control ${profile.tag} requires exactly one static ${selector}`);
    if (isNestedDynamic(parts[0], root, repeated)) throw Error(`Control ${profile.tag} requires static ${selector}`);
    const templates = [...root.querySelectorAll('template')].filter(template => template.closest(profile.tag) === root);
    while (templates.length) {
      const template = templates.pop();
      if (template.content.querySelector(selector)) throw Error(`Control ${profile.tag} requires static ${selector}`);
      templates.push(...template.content.querySelectorAll('template'));
    }
  }
  for (const reference of profile.partReferences ?? []) {
    const templates = [...root.querySelectorAll('template')].filter(template => template.closest(profile.tag) === root);
    while (templates.length) {
      const template = templates.pop();
      if (template.content.querySelector(reference.part)) throw Error(`Control ${profile.tag} reference parts must be static`);
      templates.push(...template.content.querySelectorAll('template'));
    }
    const targets = ownParts(root, profile, reference.target);
    if (targets.length !== 1 || targets[0].closest('template, [data-live]')) throw Error(`Control ${profile.tag} requires one static reference target`);
    for (const part of ownParts(root, profile, reference.part)) {
      if (part.closest('template, [data-live]')) throw Error(`Control ${profile.tag} reference parts must be static`);
      const id = part.getAttribute(reference.attribute);
      if (id !== null && (!targets[0].id || id !== targets[0].id)) throw Error(`Control ${profile.tag} ${reference.attribute} must reference its declared control`);
    }
  }
  if (profile.readiness !== undefined) {
    if (!['sdk-page-count-bound-v1', 'sdk-panel-count-bound-v1'].includes(profile.readiness.kind)) throw Error(`Unsupported control readiness: ${profile.readiness.kind}`);
    if (profile.readiness.kind === 'sdk-page-count-bound-v1') validateCarouselStaticItems(root);
  }
}

export function mountRepeatedControl(screen, environment, spec) {
  const {signal} = environment;
  if (signal.aborted) return () => {};
  checkedObject(spec, ['family', 'name', 'repeated', 'static', 'local'], 'Repeated control spec must be an object');
  const profile = controlProfile(spec.family);
  if (!repeatedControls.includes(spec.family) || profile.controllerFactory || profile.notifications) {
    throw Error(`Control ${spec.family} cannot be mounted as a repeated control`);
  }
  if (!name.test(spec.name ?? '')) throw Error('Control needs a simple name');
  if (!name.test(spec.repeated ?? '')) throw Error('Repeated control needs a simple marker');
  if (!globalThis.customElements?.get(profile.tag)) throw Error(`Control entry not loaded: ${profile.entry}`);
  if (profile.state ? (spec.local !== true || !localControls.includes(spec.family)) : spec.local !== undefined) {
    throw Error('Invalid local repeated SDK control');
  }
  if (spec.static?.form !== undefined) {
    throw Error(`Repeated ${profile.tag} cannot redirect form ownership via the form attribute`);
  }
  validateControlConfig(spec.family, spec.static ?? {});
  const effectiveStatic = {...(profile.defaults ?? {}), ...(spec.static ?? {})};
  const resetAll = phase => {
    for (const root of screen.querySelectorAll(`[data-sdk-repeated="${spec.repeated}"]`)) {
      if (root.localName !== profile.tag) continue;
      if (phase === 'mount') applyStatic(root, profile, effectiveStatic);
      // The row has already said whether a bound root is open.
      if (phase === 'mount' && root.hasAttribute('data-bind-open')) continue;
      resetTransient(root, profile, phase);
    }
  };
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    signal.removeEventListener('abort', dispose);
    resetAll('dispose');
  };
  resetAll('mount');
  signal.addEventListener('abort', dispose, {once: true});
  return dispose;
}

export function mountControl(screen, environment, spec, mountNotifications) {
  const {store, signal} = environment;
  if (signal.aborted) return () => {};
  checkedObject(spec, ['family', 'name', 'element', 'binding', 'static', 'targets', 'local', 'commands'], 'Control spec must be an object');
  const profile = controlProfile(spec.family);
  if (!name.test(spec.name ?? '')) throw Error('Control needs a simple name');
  if (!name.test(spec.element ?? '')) throw Error('Control element needs a simple ID');
  return mountInteraction(screen, signal, spec.element, scope => startControl(scope, screen, store, spec, profile, mountNotifications, environment[profile.controllerFactory]));
}

function startControl(scope, screen, store, spec, profile, mountNotifications, createController) {
  const {root,signal,onDispose} = scope;
  if (root.localName !== profile.tag) throw Error(`Control ${spec.family} needs a ${profile.tag} root`);
  validateControlStructure(root, profile, {authored:false});
  if (spec.commands !== undefined) bindCommands(screen, {root, signal}, spec.commands, commandProfiles[spec.family]);
  const readiness = readinessFor(root, profile);
  const stateElement = controlStateElement(root, profile);
  if (!globalThis.customElements?.get(profile.tag)) throw Error(`Control entry not loaded: ${profile.entry}`);
  const staticValues = spec.static ?? {};
  const effective = validateControlConfig(spec.family, staticValues);
  const state = profile.state;
  if (spec.local !== undefined && (spec.local !== true || !localControls.includes(spec.family) || spec.binding)) throw Error('Invalid local SDK control');
  if (state && !spec.local && !spec.binding) throw Error(`Control ${spec.family} needs a binding`);
  if (!state && spec.binding) throw Error(`Control ${spec.family} has no bindable state`);
  const targetElements = resolveControlTargets(screen, root, profile, spec.targets);
  const unbindTargets = bindControlTargets(screen, root, profile, targetElements);
  let targetsStopped = false;
  const stopTargets = () => {
    if (targetsStopped) return;
    targetsStopped = true;
    unbindTargets();
  };
  let stop = () => {};
  if (createController && spec.family !== 'carousel') onDispose(acquireSDKController(root, createController).release);
  onDispose(() => {
    resetTransient(root, profile, 'dispose');
    delete root.dataset.packageReady;
  });
  onDispose(stopTargets);
  applyStatic(root, profile, {...(profile.defaults ?? {}), ...staticValues});
  resetTransient(root, profile);
  if (profile.notifications) mountNotifications(screen, scope);
  if (state && !spec.local) {
    checkedObject(spec.binding, ['table', 'key', 'field'], 'Control binding must be an object');
    if (!name.test(spec.binding.table ?? '') || !name.test(spec.binding.field ?? '') || typeof spec.binding.key !== 'string') throw Error('Invalid control binding name');
    const codec = codecFor(state, effective);
    const channel = rowChannel(screen, store, spec.name, {...spec.binding, id: spec.binding.key}, !state.readOnly);
    const bind = admission => bindValue({
      sources: state.readOnly ? [] : [[stateElement, state.commit ?? state.event]],
      signal,
      read: () => {
        const value = bindingValue(channel.read(), codec);
        validateControlAdmission(root, profile, value);
        if (!accepts(value, admission)) throw TypeError('Control binding value does not match its structure');
        return value;
      },
      write: value => {
        if (admission) admission.write(value);
        else stateElement[state.property] = value;
        if (!represented(codec, value, stateElement[state.property])) throw Error('Control cannot represent its declared model value');
      },
      subscribe: channel.subscribe,
      decode: event => {
        const value = event.detail?.value;
        if (!accepts(value, admission)) return rejected;
        return codec.copy ? codec.copy(value) : value;
      },
      accepts: value => accepts(value, admission),
      equal: codec.equal,
      commit: value => channel.commit(JSON.stringify(value)),
    });
    const accepts = (value, admission) => codec.accepts(value) && configAccepts(spec.family, value, effective) && matchesStructure(root, profile, value) && (!profile.ivmRows || selectedKeys(root, profile.tag, value)) && (!admission || admission.accepts(value));
    if (readiness) {
      const begin = readiness.kind === 'sdk-page-count-bound-v1'
        ? (start, ready) => beginCarouselPageAdmission(root, signal, start, ready, createController)
        : (start, ready) => beginResizableLayoutAdmission(root, signal, ownParts(root, profile, 'ui-resizable-panel').length, start, ready);
      stop = begin(admission => {
        try {
          const stopBinding = bind(admission);
          return () => {
            stopBinding();
            stopTargets();
            resetTransient(root, profile, 'dispose');
            delete root.dataset.packageReady;
          };
        } catch (error) {
          stopTargets();
          resetTransient(root, profile, 'dispose');
          delete root.dataset.packageReady;
          throw error;
        }
      }, () => { root.dataset.packageReady = 'true'; });
    } else {
      stop = bind();
      root.dataset.packageReady = 'true';
    }
  } else {
    root.dataset.packageReady = 'true';
  }
  onDispose(stop);
}
