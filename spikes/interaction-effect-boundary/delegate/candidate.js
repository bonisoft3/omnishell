import {ListKeyboardDelegate} from 'react-aria/ListKeyboardDelegate';
import {makeCollection,exercise} from './shared.js';
export function run(snapshot){
 const layoutDelegate={getItemRect:key=>snapshot.rects[key]??null,getVisibleRect:()=>snapshot.visible,getContentSize:()=>snapshot.content,isScrollable:()=>snapshot.scrollable};
 const delegate=new ListKeyboardDelegate({...snapshot.options,collection:makeCollection(),disabledKeys:new Set(snapshot.disabledKeys),collator:{compare},layoutDelegate});
 return {environment:{document:typeof document,window:typeof window,CSS:typeof CSS,requestAnimationFrame:typeof requestAnimationFrame},decisions:exercise(delegate)};
}
