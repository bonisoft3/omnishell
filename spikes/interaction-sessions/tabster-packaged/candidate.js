import {createTabster,disposeTabster,getRestorer,getMover,getDeloser} from 'npm:tabster@8.8.1';
export function attachFocus(screen){
 const tabster=createTabster(window,{controlTab:false});getRestorer(tabster);
 screen.setAttribute('data-tabster',JSON.stringify({root:{}}));
 for(const widget of screen.querySelectorAll('[data-component-kind]')){
  const combo=widget.dataset.componentKind==='combobox';
  widget.querySelector(combo?'[data-component-role=input]':'[data-component-role=list]').setAttribute('data-tabster',JSON.stringify({restorer:{type:1}}));
  const source=widget.querySelector(combo?'.popup':'.selected-chips');
  if(source)source.setAttribute('data-tabster',JSON.stringify({restorer:{type:0}}));
 }
 return()=>disposeTabster(tabster);
}
export default function(screen,{store,signal}){
 const dispose=attachFocus(screen),stops=[];
 for(const widget of screen.querySelectorAll('[data-component-kind=combobox]')){
  const target=widget.querySelector('[data-component-role=input]');
  const table=widget.querySelector('[data-machine]').dataset.live;
  const sync=()=>{const row=store.answer(table)?.[0];if(row&&target.value!==row.draft)target.value=row.draft};
  stops.push(store.subscribe(table,sync,{}));sync();
  const outside=()=>widget.querySelector('[data-machine]').dispatchEvent(new Event('outside',{bubbles:true}));
  screen.addEventListener('pointerdown',event=>{if(!widget.contains(event.target))outside()},{signal});
  widget.addEventListener('focusout',event=>{if(!widget.contains(event.relatedTarget))outside()},{signal});
 }
 return()=>{for(const stop of stops)stop();dispose()};
}

export function attachRoving(screen,restore=false){
 const tabster=createTabster(window,{controlTab:true});getMover(tabster);if(restore)getDeloser(tabster);
 screen.setAttribute('data-tabster',JSON.stringify({root:{}}));
 screen.querySelector('[data-widget=amenities] [role=listbox]').setAttribute('data-tabster',JSON.stringify({mover:{direction:1,memorizeCurrent:true},...(restore?{deloser:{}}:{})}));
 return()=>disposeTabster(tabster);
}
