import {useComboBoxState} from 'react-stately/useComboBoxState';
import {Item} from 'react-stately/Item';
import {createElement,useEffect} from 'react';
import {ListKeyboardDelegate} from 'react-aria/ListKeyboardDelegate';
import {createCollectionKeyboard} from '../node_modules/react-aria/dist/private/selection/useSelectableCollection.mjs';
import {createComboKeyboard} from '../node_modules/react-aria/dist/private/combobox/useComboBox.mjs';
export function useModel(config,publish,emit){
 const state=useComboBoxState({defaultItems:config.items,value:config.value,children:item=>createElement(Item,{key:item.id,textValue:item.label},item.label),disabledKeys:config.disabledKeys,defaultFilter:(text,query)=>text.toLowerCase().includes(query.toLowerCase()),onChange:key=>{if(key!==config.value)emit(key)}});
 useEffect(()=>publish(JSON.stringify({value:state.value,input:state.inputValue,open:state.isOpen,highlighted:state.selectionManager.focusedKey,items:[...state.collection].map(item=>({id:item.key,label:item.textValue})),authority:{document:typeof document,window:typeof window,fetch:typeof fetch,setTimeout:typeof setTimeout}}),{
  input:value=>state.setInputValue(value),focus:value=>state.setFocused(value),toggle:()=>state.toggle('first','manual'),
  select:key=>{if(!state.disabledKeys.has(key))state.selectionManager.select(key)},
  key:input=>{
   if(input.platform!=='Linux x86_64'||input.key==='Tab')throw Error('Unsupported platform/Tab');
   let prevented=false,stopped=false;
   const e={...input,nativeEvent:{repeat:input.repeat,isComposing:input.isComposing},preventDefault(){prevented=true},stopPropagation(){stopped=true},isDefaultPrevented:()=>prevented,isPropagationStopped:()=>stopped};
   const delegate=new ListKeyboardDelegate({collection:state.collection,disabledKeys:state.disabledKeys,layoutDelegate:{getItemRect:key=>input.layout.rects[key]??null,getVisibleRect:()=>input.layout.visible,getContentSize:()=>input.layout.content,isScrollable:()=>input.layout.scrollable}});
   const collection=createCollectionKeyboard({manager:state.selectionManager,delegate,selectOnFocus:false,disallowEmptySelection:true,isEventWithin:event=>event.within});
   createComboKeyboard({isEventWithin:event=>event.within},state,collection)(e);
   return JSON.stringify({prevented,stopped});
  }
 }));
 return null;
}
