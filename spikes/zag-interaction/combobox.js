import * as combobox from '@zag-js/combobox';
import { VanillaMachine, normalizeProps, spreadProps } from '@zag-js/vanilla';

export function admittedSelection(value, catalogue) {
  if (!Array.isArray(value) || value.length !== 1 || typeof value[0] !== 'string' ||
      !catalogue.some(item => item.value === value[0] && !item.disabled)) {
    throw new Error('Combobox emitted an invalid selection');
  }
  return value[0];
}

let sequence = 0;
export function zagComboboxRows() {
  const prefix = `omnishell-zag-${++sequence}`;
  return {
    owns: node => node.getAttribute?.('data-presentation-leaf') === 'zag-combobox',
    create(rowNode, table, emit) {
      if (table !== 'job') return;
      const slot = rowNode.querySelector('[data-presentation-leaf="zag-combobox"]');
      if (!slot) return;
      const get = part => {
        const node = slot.querySelector(`[data-part="${part}"]`);
        if (!node) throw new Error(`Missing combobox part: ${part}`);
        return node;
      };
      const parts = Object.fromEntries(['root', 'label', 'control', 'input', 'trigger', 'positioner', 'content'].map(part => [part, get(part)]));
      const cleanups = new Map();
      let machine, unsubscribe, id, stopped = false, pending = false;
      let catalogue = [], items = [], signature, selected = '', query = '';
      const apply = (node, props) => cleanups.set(node, spreadProps(node, props));
      const paint = () => {
        if (stopped) return;
        const api = combobox.connect(machine.service, normalizeProps);
        for (const [part, node] of Object.entries(parts)) {
          const method = `get${part[0].toUpperCase()}${part.slice(1)}Props`;
          apply(node, api[method]());
        }
        [...parts.content.children].forEach((node, index) => apply(node, api.getItemProps({ item: items[index] })));
      };
      const commit = ({ value }) => {
        if (stopped) return;
        const chosen = admittedSelection(value, catalogue);
        query = '';
        schedule();
        if (chosen === selected) return;
        emit('zag-select', { value: chosen });
      };
      const schedule = () => {
        if (pending || stopped) return;
        pending = true;
        queueMicrotask(() => {
          pending = false;
          if (!stopped) refresh();
        });
      };
      const refresh = () => {
        const visible = catalogue.filter(item => item.label.toLowerCase().includes(query.toLowerCase()));
        const nextSignature = JSON.stringify(visible);
        if (signature !== nextSignature) {
          for (const node of parts.content.children) { cleanups.get(node)?.(); cleanups.delete(node); }
          items = visible;
          parts.content.replaceChildren(...items.map(item => {
            const li = slot.ownerDocument.createElement('li');
            li.textContent = item.label;
            return li;
          }));
          signature = nextSignature;
        }
        const props = {
          id,
          collection: combobox.collection({ items, itemToValue: item => item.value, itemToString: item => item.label, isItemDisabled: item => item.disabled }),
          value: selected ? [selected] : [],
          inputBehavior: 'none',
          selectionBehavior: 'replace',
          allowCustomValue: false,
          onInputValueChange({ inputValue, reason }) {
            query = reason === 'input-change' ? inputValue : '';
            schedule();
          },
          onOpenChange({ open }) {
            if (!open) { query = ''; schedule(); }
          },
          onSelect: commit,
        };
        if (!machine) {
          const draft = parts.input.value;
          const focused = slot.ownerDocument.activeElement === parts.input;
          machine = new VanillaMachine(combobox.machine, { ...props, defaultInputValue: draft, defaultOpen: focused });
          unsubscribe = machine.subscribe(paint);
          machine.start();
          if (focused) {
            combobox.connect(machine.service, normalizeProps).setInputValue(draft, 'input-change');
            query = draft === catalogue.find(item => item.value === selected)?.label ? '' : draft;
            schedule();
          }
        } else machine.updateProps(props);
        paint();
        const api = combobox.connect(machine.service, normalizeProps);
        if (!api.open && !query && selected && slot.ownerDocument.activeElement !== parts.input &&
            api.inputValue !== catalogue.find(item => item.value === selected).label) api.syncSelectedItems();
      };
      return {
        admit(row) {
          if (stopped) throw new Error('Disposed combobox');
          if (!row || typeof row.id !== 'string' || !row.id || row.id.length > 64 ||
              !Array.isArray(row.options) || row.options.length > 300 || typeof row.choice !== 'string') throw new Error('Invalid combobox data');
          const next = row.options.map(item => {
            if (!item || typeof item.value !== 'string' || !item.value || item.value.length > 64 ||
                typeof item.label !== 'string' || item.label.length > 256 ||
                (item.disabled !== undefined && typeof item.disabled !== 'boolean')) throw new Error('Invalid combobox option');
            return Object.freeze({ value: item.value, label: item.label, disabled: item.disabled === true });
          });
          if (new Set(next.map(item => item.value)).size !== next.length ||
              (row.choice && !next.some(item => item.value === row.choice))) throw new Error('Invalid combobox choice');
          if (row.choice !== selected) query = '';
          selected = row.choice;
          catalogue = next;
          id = `${prefix}-${row.id}`;
          refresh();
        },
        dispose() {
          if (stopped) return;
          stopped = true;
          unsubscribe?.();
          machine?.stop();
          for (const cleanup of cleanups.values()) cleanup();
          cleanups.clear();
        },
      };
    },
  };
}
