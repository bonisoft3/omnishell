import {ListCollection} from 'react-stately/private/list/ListCollection';
import {SelectionManager} from 'react-stately/private/selection/SelectionManager';
import {ListKeyboardDelegate} from 'react-aria/ListKeyboardDelegate';
import {machine, collection} from '@zag-js/combobox';
import {createScope, findTransition} from '@zag-js/core';

const nodes = () => ['a', 'b', 'c'].map(key => ({key, type:'item', textValue:key, props:{}, childNodes:[]}));
export function reactPure() {
  const items = new ListCollection(nodes());
  const state = {selectionMode:'single', selectionBehavior:'replace', disabledBehavior:'all', disabledKeys:new Set(['b']), selectedKeys:new Set(),
    setSelectedKeys(keys) {this.selectedKeys = keys;}};
  const manager = new SelectionManager(items, state);
  manager.select('b');
  const rejectedDisabled = [...state.selectedKeys];
  manager.select('c');
  const delegate = new ListKeyboardDelegate({collection:items, disabledKeys:state.disabledKeys, disabledBehavior:'all', ref:{current:null}, layout:'stack', orientation:'vertical'});
  return {rejectedDisabled, selected:[...state.selectedKeys], next:delegate.getNextKey('a'), previous:delegate.getPreviousKey('c'), first:delegate.getFirstKey(), last:delegate.getLastKey()};
}
export function reactLayout() {
  const items = new ListCollection(nodes());
  const delegate = new ListKeyboardDelegate({collection:items, disabledKeys:new Set(), ref:{current:null}, layout:'stack', orientation:'vertical'});
  return delegate.getKeyBelow('a');
}
export function zagPure() {
  const items = collection({items:[{value:'a',label:'A'},{value:'b',label:'B',disabled:true},{value:'c',label:'C'}]});
  const data = new Map([['highlightedValue','a'], ['value',[]], ['inputValue','']]);
  const emitted = [];
  const props = {collection:items,loopFocus:true,multiple:false,selectionBehavior:'replace',onSelect:detail => emitted.push(detail)};
  const params = {context:{get:key=>data.get(key),set:(key,value)=>data.set(key,value)},prop:key=>props[key],event:{}};
  machine.implementations.actions.highlightNextItem(params);
  machine.implementations.actions.selectHighlightedItem(params);
  const transition = findTransition(machine, 'open.interacting', 'INPUT.ARROW_DOWN');
  return {highlighted:data.get('highlightedValue'), value:data.get('value'), input:data.get('inputValue'), emitted, transitionFound:!!transition};
}
export function zagFocus() {
  return machine.implementations.actions.setInitialFocus({scope:createScope({id:'probe'})});
}
export function zagRoot() {
  return typeof createScope({id:'probe'}).getDoc();
}
export function rootAuthority() {
  const ambient = {authority:'whole window'};
  const doc = {nodeType:9, defaultView:ambient};
  const root = {nodeType:11, ownerDocument:doc, getElementById:()=>null};
  const scope = createScope({id:'probe',getRootNode:()=>root});
  return {sameDocument:scope.getDoc() === doc, sameWindow:scope.getWin() === ambient};
}
export function environment() {
  return {document:typeof document,window:typeof window,fetch:typeof fetch,requestAnimationFrame:typeof requestAnimationFrame,setTimeout:typeof setTimeout};
}
