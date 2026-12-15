import React,{useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {useListState,Item} from 'react-stately';
import {useListBox,useOption} from 'react-aria';
import {DOMLayoutDelegate} from 'react-aria/private/selection/DOMLayoutDelegate';
import {isScrollable} from 'react-aria/private/utils/isScrollable';
import {items} from '../delegate/shared.js';
let current,root,container,lastEvent,generation=0;
function Option({item,state}){
 const ref=useRef(null),{optionProps}=useOption({key:item.key},state,ref);
 return <div {...optionProps} ref={ref} style={{height:40,flexShrink:0}}>{item.textValue}</div>;
}
function List({wrap}){
 const ref=useRef(null),state=useListState({selectionMode:'single',selectionBehavior:'replace',defaultSelectedKeys:['a'],disabledKeys:['b'],items,children:item=><Item key={item.key}>{item.textValue}</Item>});
 const {listBoxProps}=useListBox({'aria-label':'Navigation',shouldFocusWrap:wrap,disallowTypeAhead:true},state,ref);
 current={state,ref};
 return <div {...listBoxProps} ref={ref} style={{height:100,width:180,overflow:'auto',display:'flex',flexDirection:'column'}} onKeyDown={e=>{listBoxProps.onKeyDown(e);lastEvent={prevented:e.isDefaultPrevented(),stopped:e.isPropagationStopped()}}}>{[...state.collection].map(item=><Option key={item.key} item={item} state={state}/>)}</div>;
}
const settled=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
window.start=async wrap=>{
 generation++;
 if(root)flushSync(()=>root.unmount());
 container?.remove();container=document.createElement('div');document.body.append(container);root=createRoot(container);
 flushSync(()=>root.render(<List wrap={wrap}/>));
 current.ref.current.querySelector('[data-key="a"]').focus();await settled();
};
window.observe=()=>{
 const {state,ref}=current,manager=state.selectionManager,layout=new DOMLayoutDelegate(ref);
 return {platform:navigator.platform,platformData:navigator.userAgentData?.platform??null,before:{focused:manager.focusedKey,selected:[...manager.selectedKeys]},layout:{rects:Object.fromEntries(items.map(i=>[i.key,layout.getItemRect(i.key)])),visible:layout.getVisibleRect(),content:layout.getContentSize(),scrollable:isScrollable(ref.current)}};
};
window.step=async spec=>{
 lastEvent=null;
 const target=document.activeElement;
 const e=new KeyboardEvent('keydown',{...spec,bubbles:true,cancelable:true});
 flushSync(()=>target.dispatchEvent(e));await settled();
 return {...observe().before,...lastEvent,active:document.activeElement?.dataset.key??null,scroll:current.ref.current.scrollTop};
};
window.passive=()=>{
 const menu=current.ref.current.cloneNode(true),key=current.state.selectionManager.focusedKey;
 flushSync(()=>root.unmount());root=null;container.append(menu);current={ref:{current:menu}};generation++;
 menu.querySelector(`[data-key="${key}"]`).focus({preventScroll:true});
};
window.passiveLayout=()=>{
 const ref=current.ref,layout=new DOMLayoutDelegate(ref);
 return {rects:Object.fromEntries(items.map(i=>[i.key,layout.getItemRect(i.key)])),visible:layout.getVisibleRect(),content:layout.getContentSize(),scrollable:isScrollable(ref.current)};
};
window.lease=()=>generation;
function applyEffects({effects,lease}){
 if(lease!==generation)throw Error('Revoked effect lease');
 const menu=current.ref.current;
 for(const effect of effects){
  if(!['focus','scroll'].includes(effect.type)||!items.some(i=>i.key===effect.key&&i.key!=='b'))throw Error('Invalid effect');
  const node=menu.querySelector(`[data-key="${effect.key}"]`);
  if(!node)throw Error('Missing effect target');
  if(effect.type==='focus')node.focus({preventScroll:true});else node.scrollIntoView({block:'nearest'});
 }
 return {active:document.activeElement?.dataset.key??null,scroll:menu.scrollTop};
}
window.apply=async command=>{const result=applyEffects(command);await settled();return result};

window.cancelDecision=decision=>{
 const target=document.createElement('button');container.append(target);
 let bubbled=false;
 const parentListener=()=>{bubbled=true};container.addEventListener('keydown',parentListener);
 target.addEventListener('keydown',event=>{if(decision.prevented)event.preventDefault();if(decision.stopped)event.stopPropagation()},{once:true});
 const event=new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true});target.dispatchEvent(event);
 container.removeEventListener('keydown',parentListener);target.remove();
 return {prevented:event.defaultPrevented,stopped:!bubbled};
};

window.installSynchronous=(source,wrap)=>{
 const model=new Compartment().evaluate(source+'\nProbe');
 const menu=current.ref.current,lease=generation;
 let before={focused:'a',selected:['a']},decision=null,dispatching=false,computedInsideDispatch=false,bubbled=false;
 const outside=()=>{bubbled=true};container.addEventListener('keydown',outside);
 const listener=event=>{
  if(lease!==generation)throw Error('Revoked effect lease');
  const input=JSON.parse(JSON.stringify({platform:navigator.platform,wrap,before,layout:passiveLayout(),event:{key:event.key,ctrlKey:event.ctrlKey,altKey:event.altKey,metaKey:event.metaKey,shiftKey:event.shiftKey,repeat:event.repeat,isComposing:event.isComposing,within:menu.contains(event.target)}}));
  decision=JSON.parse(JSON.stringify(model.run(harden(input))));
  computedInsideDispatch=dispatching;
  if(decision.prevented)event.preventDefault();if(decision.stopped)event.stopPropagation();
  applyEffects({effects:decision.effects,lease});
  before={focused:decision.focused,selected:decision.selected};
 };
 menu.addEventListener('keydown',listener);
 window.syncStep=spec=>{
  if(lease!==generation)throw Error('Revoked effect lease');
  const event=new KeyboardEvent('keydown',{...spec,bubbles:true,cancelable:true});
  bubbled=false;computedInsideDispatch=false;dispatching=true;
  document.activeElement.dispatchEvent(event);dispatching=false;
  if(!computedInsideDispatch)throw Error('Decision did not run in event dispatch');
  return {...before,prevented:event.defaultPrevented,stopped:!bubbled,active:document.activeElement?.dataset.key??null,scroll:menu.scrollTop,computedInsideDispatch,environment:decision.environment};
 };
 window.revokeSynchronous=()=>{generation++;menu.removeEventListener('keydown',listener);container.removeEventListener('keydown',outside)};
};
