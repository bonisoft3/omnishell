import * as combobox from '@zag-js/combobox';
import { VanillaMachine, normalizeProps, spreadProps } from '@zag-js/vanilla';

const maxOptions = 100;

function fail(message) {
  throw new Error(`Invalid admitted combobox ${message}`);
}

function admitted(input) {
  if (!input || typeof input !== 'object' || typeof input.id !== 'string' || !input.id ||
      typeof input.value !== 'string' || !Array.isArray(input.options) || input.options.length > maxOptions) fail('input');
  const options = input.options.map(option => {
    if (!option || typeof option.value !== 'string' || !option.value || typeof option.label !== 'string' ||
        (option.disabled !== undefined && typeof option.disabled !== 'boolean')) fail('option');
    return Object.freeze({ value: option.value, label: option.label, disabled: option.disabled === true });
  });
  if (new Set(options.map(option => option.value)).size !== options.length ||
      (input.value && !options.some(option => option.value === input.value && !option.disabled))) fail('value');
  return { id: input.id, options, value: input.value };
}

export function mountTrustedZagDriver(root, emit) {
  const parts = Object.fromEntries(['root', 'label', 'control', 'input', 'trigger', 'positioner', 'content'].map(part => {
    const node = root.querySelector(`[data-part="${part}"]`);
    if (!node) throw new Error(`Missing static Zag part: ${part}`);
    return [part, node];
  }));
  const cleanups = new Map();
  let closed = false;
  let state = { id: 'unadmitted', options: [], value: '' };
  let items = [];
  const collection = () => combobox.collection({
    items,
    isItemDisabled: item => item.disabled,
    itemToString: item => item.label,
    itemToValue: item => item.value,
  });
  const props = () => ({
    collection: collection(),
    id: state.id,
    inputBehavior: 'none',
    selectionBehavior: 'replace',
    value: state.value ? [state.value] : [],
    onSelect({ value }) {
      if (closed || value.length !== 1 || value[0] === state.value) return;
      const option = state.options.find(candidate => candidate.value === value[0] && !candidate.disabled);
      if (!option) throw new Error('Zag selected an unadmitted option');
      emit({ type: 'combobox.commit', value: option.value });
    },
  });
  let machine;
  let unsubscribe;
  const api = () => combobox.connect(machine.service, normalizeProps);
  const apply = (node, next) => cleanups.set(node, spreadProps(node, next));
  const paint = () => {
    if (closed) return;
    const connected = api();
    for (const [part, node] of Object.entries(parts)) {
      const name = `get${part[0].toUpperCase()}${part.slice(1)}Props`;
      apply(node, connected[name]());
    }
    for (const [index, node] of [...parts.content.children].entries()) apply(node, connected.getItemProps({ item: items[index] }));
  };
  return Object.freeze({
    admit(input) {
      if (closed) throw new Error('Disposed Zag session');
      state = admitted(input);
      for (const node of parts.content.children) {
        cleanups.get(node)?.();
        cleanups.delete(node);
      }
      items = state.options;
      parts.content.replaceChildren(...items.map(item => {
        const node = root.ownerDocument.createElement('li');
        node.textContent = item.label;
        return node;
      }));
      if (!machine) {
        machine = new VanillaMachine(combobox.machine, props());
        unsubscribe = machine.subscribe(paint);
        machine.start();
      } else machine.updateProps(props());
      paint();
    },
    dispose() {
      if (closed) return;
      closed = true;
      unsubscribe?.();
      machine?.stop();
      for (const cleanup of cleanups.values()) cleanup();
      cleanups.clear();
    },
    read() {
      const connected = api();
      return Object.freeze({
        draft: parts.input.value,
        expanded: parts.input.getAttribute('aria-expanded'),
        highlighted: parts.input.getAttribute('aria-activedescendant'),
        selected: connected.value,
      });
    },
  });
}
