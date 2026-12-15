import * as combobox from '@zag-js/combobox';
import { VanillaMachine, normalizeProps, spreadProps } from '@zag-js/vanilla';

const parts = Object.fromEntries(['root', 'label', 'control', 'input', 'trigger', 'positioner', 'content'].map(part => [part, document.querySelector(`[data-part="${part}"]`)]));
const cleanups = new Map();
let items = [{ value: 'atlas', label: 'Atlas' }, { value: 'boreal', label: 'Boreal' }, { value: 'cirrus', label: 'Cirrus' }];
const collection = () => combobox.collection({ items, itemToValue: item => item.value, itemToString: item => item.label });
const selections = [];
const machine = new VanillaMachine(combobox.machine, { id: 'isolated', collection: collection(), defaultValue: ['boreal'], onSelect: details => selections.push(details.value) });
const api = () => combobox.connect(machine.service, normalizeProps);
const paint = () => {
  const connected = api();
  for (const [part, node] of Object.entries(parts)) cleanups.set(node, spreadProps(node, connected[`get${part[0].toUpperCase()}${part.slice(1)}Props`]()));
  [...parts.content.children].forEach((node, index) => cleanups.set(node, spreadProps(node, connected.getItemProps({ item: items[index] }))));
};
const setItems = next => {
  for (const node of parts.content.children) { cleanups.get(node)?.(); cleanups.delete(node); }
  items = next;
  parts.content.replaceChildren(...items.map(item => {
    const node = document.createElement('li');
    node.textContent = item.label;
    return node;
  }));
  machine.updateProps({ collection: collection() });
  paint();
};
const unsubscribe = machine.subscribe(paint);
setItems(items);
machine.start();
paint();
window.probe = {
  setItems,
  open: () => api().setOpen(true),
  restart: () => machine.start(),
  close: () => api().setOpen(false),
  syncSelectedItems: () => api().syncSelectedItems(),
  read: () => ({
    input: parts.input.value,
    machineOpen: api().open,
    selections,
    role: parts.input.getAttribute('role'),
    activeDescendant: parts.input.getAttribute('aria-activedescendant'),
    contentRole: parts.content.getAttribute('role'),
    liveRegions: document.querySelectorAll('[data-live-announcer]').length,
    selectedLabels: api().selectedItems.map(item => item.label),
    expanded: parts.input.getAttribute('aria-expanded'),
    focus: document.activeElement.id,
  }),
  stop() {
    unsubscribe();
    machine.stop();
    for (const cleanup of cleanups.values()) cleanup();
  },
};
