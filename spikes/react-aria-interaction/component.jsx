import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ComboBox, Label, Input, Button, Popover, ListBox, ListBoxItem } from 'react-aria-components';
import {admitComboBox} from './admission.js';
import {evaluateTemplate} from './authoring/descriptor.js';
import {ProgramError} from '../../interpreter/fragment.js';

let template;
function Country({ row, emit }) {
  template ??= evaluateTemplate();
  const renderPart = (node, key) => {
    if (typeof node === 'string') return node;
    const children = node.children.map(renderPart);
    switch (node.part) {
      case 'Label': return <Label key={key}>{children}</Label>;
      case 'Input': return <Input key={key} />;
      case 'Button': return <Button key={key} aria-label={node.props.label}><span aria-hidden="true">▼</span></Button>;
      case 'Popover': return <Popover key={key}>{children}</Popover>;
      case 'ListBox': return <ListBox key={key}>{item => <ListBoxItem id={item.value} textValue={item.label} isDisabled={item.disabled}>{item.label}</ListBoxItem>}</ListBox>;
      default: throw new ProgramError('Unsupported component part');
    }
  };
  const label = key => row.options.find(item => item.value === key)?.label ?? '';
  const [admitted, setAdmitted] = useState(row.choice);
  const [selected, setSelected] = useState(row.choice || null);
  const [draft, setDraft] = useState(label(row.choice));
  if (admitted !== row.choice) {
    setAdmitted(row.choice);
    setSelected(row.choice || null);
    setDraft(label(row.choice));
  }
  return <ComboBox defaultItems={row.options} value={selected} inputValue={draft}
    onInputChange={setDraft} defaultFilter={(text, query) => text.toLowerCase().includes(query.toLowerCase())}
    onChange={key => {
      setSelected(key);
      if (key === null || key === selected) return;
      const option = row.options.find(item => item.value === key && !item.disabled);
      if (!option) throw new ProgramError('Invalid country selection');
      setDraft(option.label);
      emit('country-select', { value: key });
    }}>
    {template.children.map(renderPart)}
  </ComboBox>;
}

export function reactAriaRows() {
  return {
    owns: node => node.getAttribute?.('data-presentation-leaf') === 'react-aria-combobox',
    create(rowNode, table, emit) {
      if (table !== 'job') return;
      const host = rowNode.querySelector('[data-presentation-leaf="react-aria-combobox"]');
      if (!host) return;
      const root = createRoot(host);
      let stopped = false;
      return {
        admit(row) {
          if (stopped) throw new ProgramError('Disposed React Aria island');
          const view = <Country row={admitComboBox(row)} emit={emit} />;
          flushSync(() => root.render(ISLAND_STRICT_EFFECTS ? <React.StrictMode>{view}</React.StrictMode> : view));
        },
        dispose() {
          if (stopped) return;
          stopped = true;
          root.unmount();
        },
      };
    },
  };
}
