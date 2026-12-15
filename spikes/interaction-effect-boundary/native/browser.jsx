import * as React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {Country,Assignee,Timezone} from '../combobox/authored.jsx';
import {createEngine} from './engine.js';
import program from './program.json' with {type:'json'};
import source from './transform-source.js';
import {ensureSes,evaluateCaged} from '../../../interpreter/jessie.js';
await ensureSes(()=>import('../../../interpreter/vendor/ses.umd.min.js'));
const transforms=await evaluateCaged(source,{});
const fixtures={Country:{label:'Shipping country',options:program.contract.options},Assignee:{label:'Assign reviewer',options:[{id:'ada',label:'Ada Lovelace',disabled:false,order:0},{id:'grace',label:'Grace Hopper',disabled:true,order:1},{id:'linus',label:'Linus Torvalds',disabled:false,order:2}]},Timezone:{label:'Meeting time zone',options:[{id:'berlin',label:'Berlin',disabled:false,order:0},{id:'london',label:'London',disabled:true,order:1},{id:'tokyo',label:'Tokyo',disabled:false,order:2}]}};
let cleanup;
window.start=async(name,mode)=>{
 await cleanup?.();const host=document.querySelector('main');host.replaceChildren();const fixture=fixtures[name],items=fixture.options;let writes=[],stopped=false;
 if(mode==='reference'){
  let value=null;const root=createRoot(host),Component={Country,Assignee,Timezone}[name];
  const data={countries:items.map(i=>({code:i.id,name:i.label,available:!i.disabled})),people:items.map(i=>({userId:i.id,displayName:i.label,away:i.disabled})),zones:items.map(i=>({key:i.id,label:i.label,unavailable:i.disabled}))};
  const render=()=>root.render(<Component {...data} value={value} onChange={next=>{writes.push(next);value=next;render()}}/>);flushSync(render);
  cleanup=()=>{if(stopped)return;stopped=true;root.unmount();host.replaceChildren()};
  window.probe={items,get writes(){return writes},admit(next){if(stopped)throw Error('Disposed');value=next;flushSync(render)},dispose:cleanup};return;
 }
 const engine=await createEngine(items,null,transforms),owner=engine.snapshot().lease,abort=new AbortController();
 const label=document.createElement('label'),input=document.createElement('input'),button=document.createElement('button'),list=document.createElement('div');label.textContent=fixture.label;label.htmlFor='native-input';input.id='native-input';input.setAttribute('role','combobox');input.setAttribute('aria-controls','native-list');list.id='native-list';list.setAttribute('role','listbox');button.textContent='▼';button.setAttribute('aria-label','Show options');host.append(label,input,button,list);
 const project=()=>{const {row,visible}=engine.snapshot();if(input.value!==row.draft)input.value=row.draft;const open=row.phase==='open'&&visible.length>0;list.hidden=!open;input.setAttribute('aria-expanded',String(open));if(open&&row.highlighted)input.setAttribute('aria-activedescendant',`native-${row.highlighted}`);else input.removeAttribute('aria-activedescendant');list.replaceChildren(...visible.map(item=>{const node=document.createElement('div');node.id=`native-${item.id}`;node.textContent=item.label;node.dataset.key=item.id;node.setAttribute('role','option');node.setAttribute('aria-disabled',String(item.disabled));node.setAttribute('aria-selected',String(row.value===item.id));node.addEventListener('pointerdown',event=>event.preventDefault(),{signal:abort.signal});node.addEventListener('click',()=>act({kind:'SELECT',key:item.id}),{signal:abort.signal});return node}));};
 const act=(event,native)=>{if(stopped)throw Error('Disposed');const receipt=engine.turn({...event,owner});engine.apply(receipt,effect=>{if(effect.type==='commit')writes.push(effect.value);else if(effect.type==='cancel')native?.preventDefault();else if(effect.type==='focus')input.focus()});project()};
 const listen=(type,handler)=>input.addEventListener(type,handler,{signal:abort.signal});
 listen('input',()=>act({kind:'INPUT',value:input.value}));listen('focus',()=>act({kind:'FOCUS'}));listen('compositionstart',()=>act({kind:'COMPOSITION_START'}));listen('compositionend',()=>act({kind:'COMPOSITION_END',value:input.value}));
 listen('keydown',event=>{if(event.target!==input||event.isComposing||event.ctrlKey||event.metaKey||event.altKey)return;const kind={ArrowDown:'NEXT',ArrowUp:'PREVIOUS',Enter:'COMMIT',Escape:'REVERT'}[event.key];if(kind)act({kind},event)});
 button.addEventListener('pointerdown',event=>event.preventDefault(),{signal:abort.signal});button.addEventListener('click',()=>act({kind:'NEXT'}),{signal:abort.signal});
 cleanup=()=>{if(stopped)return;stopped=true;abort.abort();const pending=engine.dispose();host.replaceChildren();return pending};project();
 window.probe={items,engine,get writes(){return [...writes]},admit:value=>act({kind:'ADMIT',value}),dispose:cleanup,update:options=>{engine.apply(engine.updateOptions(options),()=>{});project()},get state(){return engine.snapshot()},authority:transforms.authority()};window.detachedInput=input;
};
window.ready=true;
