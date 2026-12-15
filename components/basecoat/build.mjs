import {buildToast} from './toast-build.mjs';
import {buildChart} from './chart-build.mjs';
import {buildDatePicker} from './date-build.mjs';
import {selectors} from './catalog.js';
import {readFile, writeFile} from 'node:fs/promises';

const vendor = new URL('./node_modules/basecoat-css/', import.meta.url);
const license = await readFile(new URL('LICENSE.md', vendor), 'utf8');
const source = await readFile(new URL('dist/basecoat.bundle.css', vendor), 'utf8');
await writeFile(new URL('./tailwind.css', import.meta.url), '/*! ' + license.trim() + ' */\n' + source.replace(/[ \t]+$/gm, ''));
let css = await readFile(new URL('dist/basecoat.cdn.min.css', vendor), 'utf8');
for (const root of [':root,:host{', 'html,:host{', ':root{']) {
  if (css.split(root).length !== 2) throw Error('Unexpected Basecoat root selector: ' + root);
  css = css.replace(root, ':scope{');
}
await writeFile(new URL('./screen.css', import.meta.url), '/*! ' + license.trim() + ' */\n' + css);

for (const control of Object.keys(selectors)) {
  let source = control === 'date-picker' ? await buildDatePicker() : await readFile(new URL('dist/js/' + control + '.js', vendor), 'utf8');
  if (control === 'toast') {
    await writeFile(new URL('./toast.js',import.meta.url), buildToast(source,license));
    continue;
  }
  if (control === 'chart') {
    await writeFile(new URL('./chart.js',import.meta.url), await buildChart(source, license));
    continue;
  }
  if (control === 'sidebar') {
    const replacements = [
      ['(sidebarComponent) => {', `(sidebarComponent, triggers) => {
    const nav = sidebarComponent.querySelector(':scope > nav');
    const original = [[sidebarComponent,'inert'],[sidebarComponent,'aria-hidden'],[nav,'tabindex'],...triggers.map(button => [button,'aria-expanded'])]
      .map(([element,attribute]) => [element,attribute,element.getAttribute(attribute)]);`],
      ["delete sidebarComponent.open;", `for (const [element,attribute,value] of original) {
        if (value === null) element.removeAttribute(attribute);
        else element.setAttribute(attribute,value);
      }
      delete sidebarComponent.open;`],
      ['document.querySelectorAll(`button[aria-controls~="${CSS.escape(sidebarComponent.id)}"]`)', 'triggers'],
      ["document.addEventListener('keydown', handleKeydown);", "const screen = sidebarComponent.closest('section.screen');\n    screen.addEventListener('keydown', handleKeydown);\n    for (const trigger of triggers) trigger.addEventListener('click', sidebarComponent.toggle);"],
      ["document.removeEventListener('keydown', handleKeydown);", "screen.removeEventListener('keydown', handleKeydown);\n      for (const trigger of triggers) trigger.removeEventListener('click', sidebarComponent.toggle);"],
    ];
    for (const [before, after] of replacements) {
      if (source.split(before).length !== 2) throw Error('Unexpected pinned sidebar handler: ' + before);
      source = source.replace(before, after);
    }
  }
  if (control === 'code-block') {
    const patches = [
      ['let active = true;', 'let active = true; let request = 0;'],
      ['const button = event.target.closest', 'if (!event.isTrusted || !navigator.userActivation.isActive) return;\n      const button = event.target.closest'],
      ['clearTimeout(timer);\n      reset();\n      try', 'const current = ++request;\n      clearTimeout(timer);\n      reset();\n      try'],
      ['if (!active || !root.isConnected)', 'if (!active || current !== request || !root.isConnected)'],
      ['if (active) status.textContent', 'if (active && current === request && root.isConnected) status.textContent'],
    ];
    for (const [before, after] of patches) {
      if (source.split(before).length !== 2) throw Error('Unexpected Basecoat clipboard handler: ' + before);
      source = source.replace(before, after);
    }
  }
  if (control === 'select') {
    const copyMarkup = 'state.selectedLabel.innerHTML = option.innerHTML;';
    if (source.split(copyMarkup).length !== 2) throw Error('Unexpected Basecoat select label projection');
    source = source.replace(copyMarkup, 'state.selectedLabel.textContent = getLabel(option);');
  }
  if (control === 'combobox') {
    const selector = 'popupTrigger?.querySelector("[data-value]")';
    if (source.split(selector).length !== 2) throw Error('Unexpected Basecoat popup label lookup');
    source = source.replace(selector, 'popupTrigger?.querySelector("[data-basecoat-value-label]")');
  }
  const admissions = {
    combobox: ['const initCombobox = (root) => {', `(root, value) => {
      const state = states.get(root);
      const matches = state.options.filter(option => getValue(option) === value);
      if (state.isMultiple || (value !== "" && matches.length !== 1)) throw Error("Invalid stored Basecoat selection");
      setSelected(root, value === "" ? [] : toSelected(matches[0]), false);
      filterOptions(state);
    }`],
    select: ['const initSelect = (root) => {', `(root, value) => {
      const state = states.get(root);
      if (state.isMultiple) {
        const selected = orderedSelection(value, state.options, getValue);
        updateValue(root, selected, false);
        setActiveOption(state, state.options.indexOf(selected[0]));
        return;
      }
      const matches = state.options.filter(option => getValue(option) === value);
      if (value !== "" && matches.length !== 1) throw Error("Invalid stored Basecoat selection");
      updateValue(root, value === "" ? null : matches[0], false);
      setActiveOption(state, value === "" ? -1 : state.options.indexOf(matches[0]));
    }`],
    range: ['function initRange(element) {', `(root, value) => {
      const candidate = root.cloneNode(false);
      candidate.value = value;
      if (candidate.value !== value || !candidate.validity.valid) throw Error("Invalid stored range value");
      root.value = value;
      updateRange(root);
    }`],
    'input-otp': ['function initInputOtp(root) {', `(root, value) => {
      const input = root.querySelector(':scope > input[type="text"]');
      if (value.length > input.maxLength) throw Error("Stored OTP exceeds its slots");
      const candidate = input.cloneNode(false);
      candidate.value = value;
      if (candidate.value !== value || (candidate.hasAttribute("data-filter") && candidate.validity.patternMismatch)) throw Error("Invalid stored OTP value");
      input.value = value;
      root.refresh();
    }`],
  };
  const admission = admissions[control];
  if (admission) {
    const [anchor, implementation] = admission;
    if (source.split(anchor).length !== 2) throw Error('Unexpected Basecoat value controller: ' + control);
    source = 'export let restoreValue;\n' + source.replace(anchor, 'restoreValue = ' + implementation + ';\n    ' + anchor);
  }
  if (control === 'navigation-menu') {
    const patches = [
      ['const cancelAnimations =', 'const ownedAnimations = new WeakSet();\n      const animate = (element, frames, timing) => ownedAnimations.add(element.animate(frames, timing));\n      const cancelAnimations ='],
      ['(animation) => animation.cancel()', '(animation) => { if (ownedAnimations.has(animation)) animation.cancel(); }'],
      ['panel.animate([', 'animate(panel, ['],
      ['child.animate?.([', 'animate(child, ['],
      ['if (oldPanel !== panels.get(active))', 'if (!signal.aborted && oldPanel !== panels.get(active))'],
      ['() => delete panel.dataset.instant', '() => { if (!signal.aborted) delete panel.dataset.instant; }'],
      ['controller.abort();', 'controller.abort();\n        for (const panel of panels.values()) delete panel.dataset.instant;'],
    ];
    for (const [before, after] of patches) {
      if (source.split(before).length !== 2) throw Error('Unexpected Basecoat navigation menu source: ' + before);
      source = source.replace(before, after);
    }
  }
  if (control === 'menubar') {
    const patches = [
      ['function init(root)', 'function init(root, choose)'],
      ['const triggers = [...panels.keys()].filter(available);', `const triggers = [...panels.keys()].filter(available);
      if (!openTrigger && trigger && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
        moveMenubarFocus(root, signal, event, trigger, triggers, available, choose);
        return;
      }`],
    ];
    for (const [before, after] of patches) {
      if (source.split(before).length !== 2) throw Error('Unexpected Basecoat menubar source: ' + before);
      source = source.replace(before, after);
    }
    source = "import {moveMenubarFocus} from './menubar-focus.js';\n" + source;
  }
  if (control === 'tabs') {
    const lookup = "document.getElementById(tab.getAttribute('aria-controls'))";
    if (source.split(lookup).length !== 2) throw Error('Unexpected Basecoat tabs panel lookup');
    source = source.replace(lookup, "root.querySelector('#' + CSS.escape(tab.getAttribute('aria-controls')))");
  }
  // Capture upstream registration locally so importing a controller never scans the document.
  const dependency = control === 'date-picker' ? "import flatpickr from './flatpickr.js';\n" : control === 'select' ? "import {orderedSelection} from '../interaction-adapter.js';\n" : '';
  const module = dependency + '/*! ' + license.trim() + ' */\nlet initialize;\n' +
    'const registry = {register(name, selector, init) { if (name === ' + JSON.stringify(control) + ') initialize = typeof selector === "object" ? selector.init : init; }};\n' +
    source.replaceAll('window.basecoat', 'registry') + '\nexport {initialize};\n';
  await writeFile(new URL('./' + control + '.js', import.meta.url), module);
}
