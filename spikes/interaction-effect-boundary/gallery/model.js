import {useComboBoxState} from 'react-stately/useComboBoxState';
import {useTabListState} from 'react-stately/useTabListState';
import {useOverlayTriggerState} from 'react-stately/useOverlayTriggerState';
import {Item} from 'react-stately/Item';
import {createElement,useEffect} from 'react';
const children = item => createElement(Item,{key:item.id,textValue:item.label},item.label);
export function useWidget(kind,config,publish,emit) {
  if(kind==='tabs') {
    const state=useTabListState({items:config.items,children,defaultSelectedKey:config.defaultSelectedKey,disabledKeys:config.disabledKeys,onSelectionChange:emit});
    useEffect(()=>publish(JSON.stringify({selectedKey:state.selectedKey}),{select:key=>state.setSelectedKey(key)}));
  } else if(kind==='combobox') {
    const state=useComboBoxState({items:config.items,children,defaultSelectedKey:config.defaultSelectedKey,disabledKeys:config.disabledKeys,
      defaultFilter:(text,query)=>text.toLowerCase().includes(query.toLowerCase()),onSelectionChange:emit});
    useEffect(()=>publish(JSON.stringify({selectedKey:state.selectedKey,inputValue:state.inputValue,isOpen:state.isOpen,
      items:[...state.collection].map(item=>({id:item.key,label:item.textValue}))}),{
      input:value=>state.setInputValue(value),focus:value=>state.setFocused(value),open:()=>state.open(null,'manual'),select:key=>state.selectionManager.select(key)}));
  } else if(kind==='dialog') {
    const state=useOverlayTriggerState({defaultOpen:false,onOpenChange:emit});
    useEffect(()=>publish(JSON.stringify({isOpen:state.isOpen}),{open:()=>state.open(),close:()=>state.close()}));
  } else throw new Error('Unknown widget');
  return null;
}
