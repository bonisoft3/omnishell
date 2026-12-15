import React, { useId, useLayoutEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as combobox from '@zag-js/combobox';
import { useMachine, normalizeProps } from '@zag-js/react';

const controllers = new Map();
export const interaction = {
  open: id => controllers.get(id).api.setOpen(true),
  read: id => ({ ready: !!controllers.get(id)?.api, open: controllers.get(id)?.api?.open ?? false }),
};
function CountryField({ row, commit, expose }) {
  const id = useId();
  const [filter, setFilter] = useState({ choice: row.choice, text: '' });
  const query = filter.choice === row.choice ? filter.text : '';
  const items = useMemo(() => row.options.filter(item => item.label.toLowerCase().includes(query.toLowerCase())), [row.options, query]);
  const collection = useMemo(() => combobox.collection({ items, itemToValue: item => item.value, itemToString: item => item.label, isItemDisabled: item => item.disabled }), [items]);
  const service = useMachine(combobox.machine, {
    id, collection, value: row.choice ? [row.choice] : [],
    inputBehavior: 'none', selectionBehavior: 'replace', allowCustomValue: false,
    onInputValueChange({ inputValue, reason }) { setFilter({ choice: row.choice, text: reason === 'input-change' ? inputValue : '' }); },
    onOpenChange({ open }) { if (!open) setFilter({ choice: row.choice, text: '' }); },
    onSelect: commit,
  });
  const api = combobox.connect(service, normalizeProps);
  useLayoutEffect(() => { expose(api); return () => expose(null); }, [api, expose]);
  return <>
    <div {...api.getRootProps()}>
      <label {...api.getLabelProps()}>Model</label>
      <div {...api.getControlProps()}>
        <input {...api.getInputProps()} placeholder="Choose a model" />
        <button {...api.getTriggerProps()} type="button">Choices</button>
      </div>
    </div>
    <div {...api.getPositionerProps()}><ul {...api.getContentProps()}>
      {items.map(item => <li key={item.value} {...api.getItemProps({ item })}>{item.label}</li>)}
    </ul></div>
  </>;
}
export function reactComboboxRows() {
  return {
    owns: node => node.getAttribute?.('data-presentation-leaf') === 'zag-combobox',
    create(rowNode, table, emit) {
      if (table !== 'job') return;
      const host = rowNode.querySelector('[data-presentation-leaf="zag-combobox"]');
      if (!host) return;
      const root = createRoot(host);
      const controller = { api: null };
      let row, stopped = false;
      const expose = api => { controller.api = api; };
      const commit = ({ value }) => {
        if (stopped) return;
        if (!Array.isArray(value) || value.length !== 1 || !row.options.some(item => item.value === value[0] && !item.disabled)) throw new Error('Invalid selection');
        if (value[0] !== row.choice) emit('zag-select', { value: value[0] });
      };
      return {
        admit(next) {
          if (stopped) throw new Error('Disposed interaction');
          if (!next || typeof next.id !== 'string' || !next.id || next.id.length > 64 || typeof next.choice !== 'string' || !Array.isArray(next.options) || next.options.length > 300) throw new Error('Invalid row');
          const options = next.options.map(item => {
            if (!item || typeof item.value !== 'string' || !item.value || item.value.length > 64 || typeof item.label !== 'string' || item.label.length > 256 || (item.disabled !== undefined && typeof item.disabled !== 'boolean')) throw new Error('Invalid option');
            return Object.freeze({ value: item.value, label: item.label, disabled: item.disabled === true });
          });
          if (new Set(options.map(item => item.value)).size !== options.length || (next.choice && !options.some(item => item.value === next.choice))) throw new Error('Invalid choice');
          row = Object.freeze({ id: next.id, choice: next.choice, options });
          controllers.set(row.id, controller);
          root.render(<CountryField row={row} commit={commit} expose={expose} />);
        },
        dispose() {
          stopped = true;
          if (row) controllers.delete(row.id);
          root.unmount();
        },
      };
    },
  };
}
