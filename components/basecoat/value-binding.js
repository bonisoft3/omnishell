import {bindValue, orderedSelection, rowChannel} from '../interaction-adapter.js';
import {mount} from './mount.js';

function observeAttribute(elements, attribute, onDispose) {
  const target = new EventTarget();
  const observer = new MutationObserver(() => target.dispatchEvent(new Event('change')));
  onDispose(() => observer.disconnect());
  for (const element of elements) observer.observe(element, {attributeFilter: [attribute]});
  return [[target, 'change']];
}

function valueProfile(root, control, onDispose, restoreValue) {
  if (control === 'tabs') {
    const list = [...root.querySelectorAll('[role=tablist]')].find(el => el.closest('.tabs') === root);
    const tabs = [...list.querySelectorAll('[role=tab]')];
    return {
      sources: observeAttribute(tabs, 'aria-selected', onDispose),
      read: () => tabs.find(tab => tab.getAttribute('aria-selected') === 'true')?.getAttribute('aria-controls'),
      write(value) {
        const tab = tabs.find(tab => tab.getAttribute('aria-controls') === value);
        if (!tab || tab.disabled || tab.getAttribute('aria-disabled') === 'true') throw Error('Invalid stored tab');
        root.select(tab);
      },
    };
  }
  if (control === 'resizable') {
    const handle = root.children[1];
    return {
      sources: observeAttribute([handle], 'aria-valuenow', onDispose),
      read: () => handle.getAttribute('aria-valuenow'),
      write(value) {
        const size = Number(value);
        if (!Number.isFinite(size) || String(Math.round(size * 10) / 10) !== value ||
            size < Number(handle.getAttribute('aria-valuemin')) || size > Number(handle.getAttribute('aria-valuemax'))) throw Error('Invalid stored panel size');
        root.setSize(size);
      },
    };
  }
  if (control === 'accordion') {
    const panels = [...root.querySelectorAll(':scope > details')];
    const multiple = root.hasAttribute('data-multiple');
    const available = panel => panel.dataset.disabled !== 'true' && panel.getAttribute('aria-disabled') !== 'true' &&
      panel.querySelector(':scope > summary')?.getAttribute('aria-disabled') !== 'true';
    return {
      sources: panels.map(panel => [panel, 'toggle']),
      read: () => multiple ? JSON.stringify(panels.filter(panel => panel.open).map(panel => panel.id)) : panels.find(panel => panel.open)?.id ?? '',
      write(value) {
        const enabled = panels.filter(available);
        const selected = multiple ? orderedSelection(value, enabled, panel => panel.id) : enabled.filter(panel => panel.id === value);
        if (!multiple && value && !selected.length) throw Error('Invalid stored accordion panel');
        for (const panel of panels) panel.open = selected.includes(panel);
      },
    };
  }
  const choice = control === 'select' || control === 'combobox';
  const field = choice ? root.querySelector(':scope > input[type=hidden]')
    : control === 'range' ? root : root.querySelector(':scope > input[type=text]');
  const target = choice ? root : field;
  const multiple = control === 'select' && root.querySelector(':scope > [data-popover] [role=listbox]').getAttribute('aria-multiselectable') === 'true';
  return {field, sources: [[target, choice ? 'change' : 'input']], read: () => multiple ? JSON.stringify(target.value) : target.value, write: value => restoreValue(root, value)};
}

export function mountValue(screen, env, name, id, output, control, initialize, restoreValue, ...bindings) {
  return mount(screen, env, id, control, initialize, ({root, signal, onDispose}) => {
    const profile = valueProfile(root, control, onDispose, restoreValue);
    const channel = rowChannel(screen, env.store, name, output);
    const sources = profile.sources;
    let timer;
    let revision = 0;
    if (profile.field) {
      const field = profile.field;
      const reset = new EventTarget();
      sources.push([reset, 'change']);
      onDispose(() => clearTimeout(timer));
      field.getRootNode().addEventListener('reset', event => {
        if (!field.form || event.target !== field.form) return;
        clearTimeout(timer);
        const atReset = revision;
        timer = setTimeout(() => {
          if (event.defaultPrevented || signal.aborted || field.form !== event.target) return;
          if (atReset === revision) reset.dispatchEvent(new Event('change'));
          else profile.write(channel.read());
        }, 0);
      }, {signal, capture: true});
    }
    return bindValue({
      signal, read: channel.read, subscribe: channel.subscribe, sources,
      accepts: value => typeof value === 'string',
      acceptsEvent: event => event.target === event.currentTarget,
      decode: profile.read,
      write(value) {
        revision++;
        if (typeof value !== 'string') throw TypeError('Expected a string for Basecoat ' + control);
        profile.write(value);
        if (profile.read() !== value) throw Error('Basecoat ' + control + ' cannot represent its stored value');
      },
      changesOnly: true,
      commit: channel.commit,
    });
  }, ...bindings);
}
