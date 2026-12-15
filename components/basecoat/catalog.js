import {orderedSelection} from '../interaction-adapter.js';
export {nativeCommandSelectors, selectors} from './selectors.js';

export function needsController(control, root) {
  if (control !== 'navigation-menu') return true;
  const list = root.firstElementChild;
  if (root.children.length !== 1 || list.localName !== 'ul' || !list.children.length) return true;
  return ![...list.children].every(item => item.localName === 'li' && item.children.length === 1 &&
    item.firstElementChild.matches('a[href]') && !item.querySelector('button,[data-popover]'));
}

export function popupTrigger(control, root) {
  return control === 'dropdown-menu' || control === 'popover' ? root.querySelector(':scope > button') : null;
}

const datePickerExample = `<input type="date" hidden>
<input aria-label="Date" data-date-format="Y-m-d">
<div class="popover">
  <button type="button" aria-expanded="false">Choose date</button>
  <div data-popover aria-hidden="true"><div class="calendar"></div></div>
</div>`;

export function validateParts(control, root) {
  if (control === 'toast' && root.children.length) throw Error('Basecoat toast region needs an empty queue and notification invokers');
  if (control === 'chart') {
    const canvas = root.firstElementChild;
    if (root.children.length !== 1 || !canvas?.matches('canvas[data-chart-data]') || canvas.children.length) throw Error('Basecoat chart needs one static canvas in its chart container');
    const data = JSON.parse(canvas.getAttribute('data-chart-data'));
    if (!Array.isArray(data) && !Array.isArray(data?.datasets)) throw Error('Basecoat chart data needs rows or Chart.js datasets');
    if (canvas.hasAttribute('data-chart-series')) JSON.parse(canvas.getAttribute('data-chart-series'));
  }
  if (control === 'sidebar' && (root.querySelectorAll(':scope > nav').length !== 1 || root.querySelector('.sidebar'))) {
    throw Error('A Basecoat sidebar needs one direct navigation region');
  }
  if (control === 'code-block') {
    const statuses = root.querySelectorAll(':scope > output');
    if (root.querySelectorAll(':scope > pre > code').length !== 1 || root.querySelector('.code-block') ||
        [...root.querySelectorAll('button[data-copy]')].some(button => button.closest('template,[data-live]') || button.matches('[command],[commandfor],[popovertarget]'))) {
      throw Error('A Basecoat copy button needs a single local pre > code source and a static trigger');
    }
    if (statuses.length > 1 || statuses[0]?.children.length) throw Error('A Basecoat code block needs one text-only status output');
  }
  if (control === 'context-menu') {
    const [trigger, menu] = root.children;
    if (root.children.length !== 2 || !trigger.matches('button,div[tabindex="0"]') || !menu.matches('[role=menu][popover=manual]') ||
        menu.closest('template,[data-live]')) throw Error('Context menu needs a focusable local target and manual menu popover');
  }
  if (control === 'menubar') {
    if (!root.children.length) throw Error('Basecoat menubar needs a menu');
    for (const wrapper of root.children) {
      const triggers = wrapper.querySelectorAll(':scope > button[role=menuitem]');
      const panels = wrapper.querySelectorAll(':scope > [data-popover][role=menu]');
      if (triggers.length !== 1 || panels.length !== 1 || !panels[0].id || triggers[0].getAttribute('aria-controls') !== panels[0].id || panels[0].closest('[data-live],template')) throw Error('Basecoat menubar needs a static local panel per trigger');
    }
  }
  if (control === 'navigation-menu') {
    const buttons = root.querySelectorAll(':scope > ul > li > button');
    if (!buttons.length || [...buttons].some(button => button.parentElement.querySelectorAll(':scope > [data-popover]').length !== 1)) throw Error('Basecoat navigation menu needs a local panel per trigger');
  }
  if (control === 'drawer' && !root.firstElementChild) throw Error('Basecoat dialog needs a content element');
  if (control === 'carousel' && (!root.querySelector(':scope > ul') || root.querySelectorAll(':scope > button').length !== 2)) throw Error('Basecoat carousel needs a track and two navigation buttons');
  if (control === 'resizable' && (root.children.length !== 3 || !root.children[1].matches('[role=separator]'))) throw Error('Basecoat resizable needs two panels around a separator');
  if (control === 'command' && (!root.querySelector('header input') || root.querySelectorAll('[role=listbox],[role=menu]').length !== 1)) throw Error('Basecoat command needs a search field and one item list');
  if (control === 'select' && (!root.querySelector(':scope > button > span') || !root.querySelector(':scope > input[type=hidden]') || root.querySelectorAll(':scope > [data-popover] [role=listbox]').length !== 1)) throw Error('Basecoat select needs a trigger label, hidden field and listbox');
  if (control === 'dropdown-menu' || control === 'popover') {
    const content = root.querySelector(':scope > [data-popover]');
    if (!content || !popupTrigger(control, root)) throw Error('Basecoat popup needs a trigger and content');
    if (control === 'dropdown-menu' && !content.querySelector('[role="menu"]')) throw Error('Basecoat dropdown needs a menu');
  }
  if (control === 'combobox') {
    const list = root.querySelector(':scope > [data-popover] [role=listbox]');
    const editors = root.querySelectorAll(':scope > input[role=combobox], :scope > .input-group > input[role=combobox], :scope > [data-popover] input[role=combobox]');
    const popup = root.querySelector(':scope > button[aria-haspopup=listbox]');
    if (!list || editors.length !== 1 || !root.querySelector(':scope > input[type=hidden]')) throw Error('Basecoat combobox needs one editor, a hidden field and a listbox');
    if (Boolean(popup) !== Boolean(editors[0].closest('[data-popover]'))) throw Error('A popup combobox needs a direct trigger and an editor inside its popup');
    if (popup && (popup.querySelectorAll('[data-value],[data-basecoat-value-label]').length !== 1 || popup.matches('[data-value]') || !popup.querySelector(':scope > span:is([data-value=""],[data-basecoat-value-label]):not(:has(*))'))) throw Error('A popup combobox needs one plain value span inside its trigger');
    if (list.getAttribute('aria-multiselectable') === 'true' || root.querySelector('.combobox-chips')) throw Error('Basecoat combobox supports single selection');
    const group = editors[0].closest('.input-group');
    for (const selector of ['[data-clear]', 'button[aria-haspopup=listbox]']) {
      const buttons = root.querySelectorAll(selector);
      if (!buttons.length) continue;
      const button = buttons[0];
      if (buttons.length !== 1 || !button.matches('button[type=button]') ||
          button.matches('[data-clear][aria-haspopup=listbox]') || button.closest('.combobox') !== root ||
          (button !== popup && (!group || group.parentElement !== root || !group.contains(button))) || button.closest('template,[data-live]')) {
        throw Error('Basecoat combobox buttons must be distinct static buttons inside its editor group');
      }
    }
  }
  if (control === 'date-picker') {
    const fields = root.querySelectorAll('input[type=date]');
    const missing = [];
    if (!fields.length || fields.length > 2) missing.push('one or two input[type=date] fields');
    if (!root.querySelector('input[data-date-format],.calendar input')) missing.push('a formatted editor (input[data-date-format] or an input inside .calendar)');
    if (!root.querySelector('.popover > button')) missing.push('a direct button inside .popover');
    if (!root.querySelector('.calendar')) missing.push('a .calendar element');
    if (missing.length) {
      throw Error('Basecoat date picker needs ' + missing.join(', ') +
        '. For a single date, keep the .date-picker root and its ID and use this inner HTML:\n' + datePickerExample);
    }
  }
  if (control === 'tabs') {
    const list = root.querySelector('[role="tablist"]');
    const tabs = list && [...list.querySelectorAll('[role="tab"]')];
    if (!tabs?.length) throw Error('Basecoat tabs need a tablist with tabs');
    for (const tab of tabs) {
      const id = tab.getAttribute('aria-controls');
      const panels = [...root.querySelectorAll('[role="tabpanel"]')].filter(el => el.id === id && el.closest('.tabs') === root);
      if (!id || panels.length !== 1) throw Error('Basecoat tab needs one panel inside its tabs root: ' + id);
    }
  }
  if (control === 'input-otp') {
    const input = root.querySelector(':scope > input[type="text"]');
    const slots = root.querySelectorAll(':scope > div > div > span');
    if (!slots.length || Number(input?.getAttribute('maxlength')) !== slots.length) {
      throw Error('Basecoat OTP needs one slot per input character');
    }
  }
}

const writers = Object.freeze({
  'date-picker': 'date', combobox: 'vendor', select: 'vendor', range: 'vendor', 'input-otp': 'vendor',
  accordion: 'parts', tabs: 'parts', resizable: 'parts',
});

export function bindingWriter(control, root, initial) {
  if (!Object.hasOwn(writers, control)) throw Error('Unsupported bound Basecoat control: ' + control);
  const fields = control === 'range' ? [root] : [...root.querySelectorAll('input')].filter(field => {
    if (control === 'select' || control === 'combobox') return field.matches('input[type=hidden]') && field.parentElement === root;
    if (control === 'input-otp') return field.matches('input[type=text]') && field.parentElement === root;
    return control === 'date-picker' && field.matches('input[type=date],input[data-date-format]');
  });
  if (fields.some(field => field.hasAttribute('data-value') || field.hasAttribute('data-value-adapter'))) {
    throw Error('Bound Basecoat value conflicts with a declarative value binding');
  }
  if (control === 'date-picker' && root.querySelectorAll('input[type=date]').length === 2) {
    const editor = root.querySelector('input[data-date-format]');
    if (editor && !root.querySelector('.calendar').contains(editor)) throw Error('A bound date range needs its flatpickr input inside the calendar');
  }
  if (control === 'select' || control === 'combobox') {
    const list = root.querySelector(':scope > [data-popover] [role=listbox]');
    if ((control === 'combobox' && list.getAttribute('aria-multiselectable') === 'true') || list.closest('[data-live]') || list.querySelector('template,[data-live]')) {
      throw Error('A bound Basecoat choice needs a static supported option list');
    }
    const options = [...list.querySelectorAll('[role=option]')];
    const values = options.map(option => {
      if (option.hasAttribute('data-value')) return option.getAttribute('data-value');
      if (option.matches('[data-text]') || option.querySelector('[data-text]')) throw Error('A bound option with dynamic text needs a literal data-value');
      return option.textContent.trim();
    });
    if (values.some(value => !value || /[{}]/.test(value)) || new Set(values).size !== values.length) throw Error('Bound Basecoat options need distinct nonempty literal values');
    if (initial !== undefined && list.getAttribute('aria-multiselectable') === 'true') {
      const enabled = values.filter((_, i) => options[i].getAttribute('aria-disabled') !== 'true');
      orderedSelection(initial, enabled, value => value);
    }
  }
  if (control === 'accordion') {
    const panels = [...root.querySelectorAll(':scope > details')];
    if (!panels.length || panels.some(panel => !panel.id || /[{}]/.test(panel.id)) ||
        new Set(panels.map(panel => panel.id)).size !== panels.length) throw Error('A bound accordion needs distinct static panel IDs');
    if (root.hasAttribute('data-multiple')) {
      if (panels.some(panel => panel.getAttribute('name'))) throw Error('A bound multiple accordion needs independently openable panels without a details name');
      if (initial !== undefined) {
        const enabled = panels.filter(panel => !panel.matches('[data-disabled="true"],[aria-disabled="true"]') && !panel.querySelector(':scope > summary[aria-disabled="true"]'));
        orderedSelection(initial, enabled, panel => panel.id);
      }
    }
  }
  if (control === 'tabs') {
    const list = [...root.querySelectorAll('[role=tablist]')].find(el => el.closest('.tabs') === root);
    const tabs = [...list.querySelectorAll('[role=tab]')];
    const ids = tabs.map(tab => tab.getAttribute('aria-controls'));
    if (list.closest('[data-live]') || list.querySelector('template,[data-live]') || ids.some(id => !id || /[{}]/.test(id)) ||
        new Set(ids).size !== ids.length) throw Error('A bound tab needs a distinct static panel reference');
  }
  return writers[control];
}
