import {useComboBoxState} from 'react-stately/useComboBoxState';
import {Item} from 'react-stately/Item';
import {createElement, useEffect} from 'react';
export function useModel(row, publish, emit) {
  const state = useComboBoxState({
    items:row.options, value:row.choice || null,
    children: item => createElement(Item, {key:item.value,textValue:item.label}, item.label),
    disabledKeys:row.options.filter(item=>item.disabled).map(item=>item.value),
    defaultFilter:(text,query)=>text.toLowerCase().includes(query.toLowerCase()),
    onChange:key=> {if (key !== null && key !== row.choice) emit(key);},
  });
  useEffect(()=> {
    publish(JSON.stringify({input:state.inputValue,value:state.value,open:state.isOpen,focused:state.isFocused,
      highlighted:state.selectionManager.focusedKey,items:[...state.collection].map(item=>({value:item.key,label:item.textValue,disabled:state.disabledKeys.has(item.key)}))}), {
      input: value=>state.setInputValue(value), focus:value=>state.setFocused(value),
      select:value=>state.selectionManager.select(value), highlight:value=>state.selectionManager.setFocusedKey(value),
      commit:()=>state.commit(), open:()=>state.open(null,'manual'),
    });
  });
  return null;
}
export const authority = () => JSON.stringify({document:typeof document,window:typeof window,fetch:typeof fetch,setTimeout:typeof setTimeout,requestAnimationFrame:typeof requestAnimationFrame});
