import {ProgramError} from '../../interpreter/fragment.js';
import React, {useState, useEffect, useContext} from 'react';
import {ComboBox, Label, Input, Button, Popover, ListBox, ListBoxItem, I18nProvider, ComboBoxStateContext, Text, ComboBoxValue} from 'react-aria-components';
export const revision = __COUNTRY_REVISION__;
export const prefix = row => `country-${row.id}-`;
export {admitComboBox as admit} from '../react-aria-interaction/admission.js';
function FocusHandoff({early}) {
  const state=useContext(ComboBoxStateContext);
  useEffect(()=>{if(state && early?.focused)state.setFocused(true);},[]);
  return null;
}
export function Country({row, emit, early}) {
  const label = key => row.options.find(x => x.value === key)?.label ?? '';
  const [admitted,setAdmitted] = useState(row.choice);
  const [selected,setSelected] = useState(row.choice || null);
  const [draft,setDraft] = useState(label(row.choice));
  useEffect(() => { if (early) setDraft(early.value); }, []);
  if (admitted !== row.choice) { setAdmitted(row.choice); setSelected(row.choice || null); setDraft(label(row.choice)); }
  return <I18nProvider locale="en-US"><ComboBox defaultItems={row.options} value={selected} inputValue={draft} onInputChange={setDraft} defaultFilter={(text,query) => text.toLowerCase().includes(query.toLowerCase())} onChange={key => {
    setSelected(key); if (key === null || key === selected) return;
    const option = row.options.find(x => x.value === key && !x.disabled);
    if (!option) throw new ProgramError('Invalid selection');
    setDraft(option.label); emit('country-select',{value:key});
  }}><FocusHandoff early={early}/><Label>Country</Label><Input/><Text slot="description">Type to find a country.</Text><Text slot="errorMessage"/><ComboBoxValue>{({selectedText}) => selectedText ? `Selected: ${selectedText}` : 'No country selected.'}</ComboBoxValue><Button aria-label="Show countries">▼</Button><Popover><ListBox>{item => <ListBoxItem id={item.value} textValue={item.label} isDisabled={item.disabled}>{item.label}</ListBoxItem>}</ListBox></Popover></ComboBox></I18nProvider>;
}
