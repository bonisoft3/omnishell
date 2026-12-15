import {ListKeyboardDelegate} from 'react-aria/ListKeyboardDelegate';
import {DOMLayoutDelegate} from 'react-aria/private/selection/DOMLayoutDelegate';
import {isScrollable} from 'react-aria/private/utils/isScrollable';
import {makeCollection,exercise,items} from './shared.js';
window.capture=spec=>{
 const menu=document.createElement('div');menu.style.cssText=`position:absolute;left:80px;top:120px;width:180px;height:${spec.height??100}px;overflow:${spec.overflow??'auto'};border:3px solid;display:${spec.grid?'grid':'flex'};flex-direction:${spec.reverse?'column-reverse':spec.horizontal?'row':'column'};grid-template-columns:repeat(2,80px);gap:4px;`;
 for(const item of items){if(item.key===spec.missing)continue;const node=document.createElement('div');node.dataset.key=item.key;node.textContent=item.textValue;node.style.cssText='flex:none;width:80px;height:36px;';menu.append(node);}
 document.body.append(menu);menu.scrollTop=spec.scrollTop??0;menu.scrollLeft=spec.scrollLeft??0;
 const ref={current:menu},layout=new DOMLayoutDelegate(ref);
 const options={layout:spec.grid?'grid':'stack',orientation:spec.horizontal?'horizontal':'vertical',direction:spec.rtl?'rtl':'ltr',disabledBehavior:spec.selectionOnly?'selection':'all'};
 const disabledKeys=['b'];
 const delegate=new ListKeyboardDelegate({...options,collection:makeCollection(),disabledKeys:new Set(disabledKeys),collator:new Intl.Collator('en',{usage:'search',sensitivity:'base'}),ref});
 const snapshot={options,disabledKeys,rects:Object.fromEntries(items.map(item=>[item.key,layout.getItemRect(item.key)])),visible:layout.getVisibleRect(),content:layout.getContentSize(),scrollable:isScrollable(menu)};
 const decisions=exercise(delegate);menu.remove();return {snapshot,decisions};
};
