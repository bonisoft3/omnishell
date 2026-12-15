import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import * as Ariakit from '@ariakit/react';

function Combobox({ rows, selectedKey, commit }) {
  const selected = rows.find(row => row.id === selectedKey)?.label ?? '';
  const [query, setQuery] = useState(selected);
  const store = Ariakit.useComboboxStore({
    selectedValue: selected,
    setSelectedValue: value => commit(value === '' ? '' : rows.find(row => row.label === value)?.id),
    value: query, setValue: setQuery, focusLoop: false,
  });
  useEffect(() => { setQuery(selected); }, [selectedKey, selected]);
  const matches = rows.filter(row => row.label.toLowerCase().includes(query.toLowerCase()));
  return <Ariakit.ComboboxProvider store={store}>
    <Ariakit.ComboboxLabel>Where to?</Ariakit.ComboboxLabel>
    <div className="vendor-input">
      <Ariakit.Combobox onKeyDown={event => { if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) event.preventDefault(); }} autoSelect={false} placeholder="Choose a destination" />
      <Ariakit.ComboboxDisclosure aria-label="Open destinations">▼</Ariakit.ComboboxDisclosure>
      <button type="button" onClick={() => commit('')}>Clear</button>
    </div>
    <Ariakit.ComboboxPopover gutter={8} sameWidth portal={false} className="vendor-popup">
      {matches.length ? matches.map(row => <Ariakit.ComboboxItem key={row.id} value={row.label} disabled={row.disabled} className="vendor-option">{row.label}</Ariakit.ComboboxItem>) : <p>No destinations found.</p>}
    </Ariakit.ComboboxPopover>
  </Ariakit.ComboboxProvider>;
}

export default function mount(screen, { store, signal }) {
  const root = createRoot(screen.querySelector('#vendor-root'));
  let alive = true;
  const table = 'interaction_destination_state';
  const commit = key => {
    if (!alive || signal.aborted) return;
    const row = store.answer(table)?.[0];
    if (!row || typeof key !== 'string') throw Error('Invalid combobox commit');
    if (key !== '' && !row.all.some(item => item.id === key && !item.disabled)) return;
    const bridge = screen.querySelector('#vendor-commit');
    if (!bridge) throw Error('Missing declared commit bridge');
    bridge.value = key;
    bridge.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const render = () => {
    if (!alive || signal.aborted) return;
    const row = store.answer(table)?.[0];
    if (!row) throw Error('Missing combobox admission');
    const rows = row.all.map(({id,label,disabled}) => Object.freeze({id,label,disabled}));
    flushSync(() => root.render(<Combobox rows={rows} selectedKey={row.choiceKey} commit={commit}/>));
  };
  const stop = store.subscribe(table, render, {});
  render();
  return () => { alive = false; stop(); root.unmount(); };
}
