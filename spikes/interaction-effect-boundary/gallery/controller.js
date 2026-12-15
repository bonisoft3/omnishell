import * as React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import source from './model-source.js';
import {ensureSes,evaluateCaged} from '../../../interpreter/jessie.js';
const names=['useState','useReducer','useRef','useMemo','useCallback','useEffect','useContext','useLayoutEffect','useInsertionEffect','createContext','createElement','isValidElement'];
const Hooks=Object.fromEntries(names.map(name=>[name,(...args)=>React[name](...args)]));
Hooks.version=React.version;Hooks.Fragment=React.Fragment;
Hooks.Children={forEach:(...args)=>React.Children.forEach(...args),toArray:(...args)=>React.Children.toArray(...args)};
await ensureSes(()=>import('../../../interpreter/vendor/ses.umd.min.js'));
const model=await evaluateCaged(source,{Hooks:harden(Hooks)});
export function mountCandidate(host,kind,config,record,signal) {
 const root=createRoot(document.createDocumentFragment());
 const row=harden(JSON.parse(JSON.stringify(config)));
 let commands,stopped=false;
 const act=(name,value)=>{if(stopped)throw new Error('Disposed state owner');flushSync(()=>commands[name](value));};
 const element=(tag,text,attrs={})=>{const node=document.createElement(tag);if(text)node.textContent=text;for(const[key,value]of Object.entries(attrs))node.setAttribute(key,value);return node;};
 const listen=(node,type,fn)=>node.addEventListener(type,fn,{signal});
 let project;
 if(kind==='tabs') {
  const list=element('div',null,{role:'tablist','aria-label':row.label});
  const tabs=row.items.map(item=>{const tab=element('button',item.label,{role:'tab',id:`candidate-${item.id}`,'aria-controls':`panel-${item.id}`});tab.disabled=row.disabledKeys.includes(item.id);listen(tab,'click',()=>act('select',item.id));list.append(tab);return tab;});
  const panels=row.items.map(item=>element('div',item.content,{role:'tabpanel',id:`panel-${item.id}`,'aria-labelledby':`candidate-${item.id}`,tabindex:'0'}));
  host.append(list,...panels);
  project=state=>row.items.forEach((item,index)=>{const selected=state.selectedKey===item.id;tabs[index].setAttribute('aria-selected',String(selected));tabs[index].tabIndex=selected?0:-1;panels[index].hidden=!selected;});
 } else if(kind==='combobox') {
  const label=element('label',row.label),input=element('input',null,{type:'text',maxlength:'256'}),open=element('button','▼',{'aria-label':'Show countries'}),list=element('ul'),selected=element('output',null,{'data-selection':''});
  label.append(input);host.append(label,open,list,element('p','Choose a country.'),selected);
  listen(input,'input',()=>act('input',input.value));listen(input,'focus',()=>act('focus',true));
  listen(open,'click',()=>act('open'));
  project=state=>{if(input.value!==state.inputValue)input.value=state.inputValue;selected.textContent=state.selectedKey??'None';list.hidden=!state.isOpen;
   list.replaceChildren(...state.items.map(item=>{const li=element('li'),button=element('button',item.label);button.disabled=row.disabledKeys.includes(item.id);listen(button,'click',()=>act('select',item.id));li.append(button);return li;}));};
 } else if(kind==='dialog') {
  const trigger=element('button',row.label),dialog=element('dialog',null,{'aria-labelledby':'candidate-dialog-title'}),heading=element('h2',row.heading,{id:'candidate-dialog-title'}),label=element('label','Name'),input=element('input',null,{value:'Alex'}),close=element('button','Close');
  label.append(input);dialog.append(heading,element('p',row.description),label,close);host.append(trigger,dialog);
  listen(trigger,'click',()=>act('open'));listen(close,'click',()=>act('close'));listen(dialog,'cancel',event=>{event.preventDefault();act('close');});
  project=state=>{if(state.isOpen&&!dialog.open)dialog.showModal();if(!state.isOpen&&dialog.open)dialog.close();};
 } else throw new Error('Unknown candidate');
 const publish=harden((json,next)=>{if(stopped)throw new Error('Late state publication');const state=JSON.parse(json);commands=next;project(state);host.dataset.state=json;});
 const emit=harden(value=>{if(stopped)throw new Error('Late selection');if(kind==='dialog'?typeof value!=='boolean':!row.items.some(item=>item.id===value&&!row.disabledKeys.includes(value)))throw new Error('Invalid output');record(value);});
 function Owner(){model.useWidget(kind,row,publish,emit);return null;}
 flushSync(()=>root.render(React.createElement(Owner)));
 return ()=>{if(stopped)return;stopped=true;root.unmount();host.replaceChildren();};
}
