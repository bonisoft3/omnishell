import {createCollectionKeyboard} from '../node_modules/react-aria/dist/private/selection/useSelectableCollection.mjs';
import {ListKeyboardDelegate} from 'react-aria/ListKeyboardDelegate';
import {SelectionManager} from 'react-stately/private/selection/SelectionManager';
import {makeCollection} from '../delegate/shared.js';
export function run(input){
 if(input.platform!=='Linux x86_64')throw Error('This probe qualifies only non-Apple keyboard conventions');
 if(input.event.key==='Tab'||input.links)throw Error('Unsupported Tab/link behavior');
 const state={selectionMode:'single',selectionBehavior:'replace',disabledBehavior:'all',disabledKeys:new Set(['b']),selectedKeys:new Set(input.before.selected),focusedKey:input.before.focused,isFocused:true,
 setSelectedKeys(keys){this.selectedKeys=keys},setFocusedKey(key){this.focusedKey=key}};
 const manager=new SelectionManager(makeCollection(),state);
 const snapshot=input.layout;
 const delegate=new ListKeyboardDelegate({collection:manager.collection,disabledKeys:state.disabledKeys,layout:'stack',orientation:'vertical',layoutDelegate:{getItemRect:key=>snapshot.rects[key]??null,getVisibleRect:()=>snapshot.visible,getContentSize:()=>snapshot.content,isScrollable:()=>snapshot.scrollable}});
 let prevented=false,stopped=false;
 const event={...input.event,nativeEvent:{repeat:!!input.event.repeat,isComposing:!!input.event.isComposing},preventDefault(){prevented=true},stopPropagation(){stopped=true},isDefaultPrevented:()=>prevented,isPropagationStopped:()=>stopped};
 createCollectionKeyboard({manager,delegate,shouldFocusWrap:input.wrap,isEventWithin:e=>e.within}).onKeyDown(event);
 const effects=[];
 if(state.focusedKey!==input.before.focused && state.focusedKey!=null)effects.push({type:'focus',key:state.focusedKey},{type:'scroll',key:state.focusedKey});
 return {focused:state.focusedKey,selected:[...state.selectedKeys],prevented,stopped,effects,environment:{document:typeof document,window:typeof window,requestAnimationFrame:typeof requestAnimationFrame}};
}
