import * as React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {Country,Assignee,Timezone} from './authored.jsx';
import {author as authorSource,model as modelSource} from './sources.js';
import {ensureSes,evaluateCaged} from '../../../interpreter/jessie.js';
const names=['useState','useReducer','useRef','useMemo','useCallback','useEffect','useContext','useLayoutEffect','useInsertionEffect','createContext','forwardRef','createElement','isValidElement'];
const Hooks=Object.fromEntries(names.map(name=>[name,(...args)=>React[name](...args)]));Hooks.version=React.version;Hooks.Fragment=React.Fragment;Hooks.Children={forEach:(...args)=>React.Children.forEach(...args),toArray:(...args)=>React.Children.toArray(...args)};
await ensureSes(()=>import('../../../interpreter/vendor/ses.umd.min.js'));
const model=await evaluateCaged(modelSource,{Hooks:harden(Hooks)}),author=await evaluateCaged(authorSource,{});
const fixtures={Timezone:{zones:[{key:'tokyo',label:'Tokyo',unavailable:false},{key:'london',label:'London',unavailable:true},{key:'berlin',label:'Berlin',unavailable:false}],value:null},Country:{countries:[{code:'atlas',name:'Atlas',available:true},{code:'boreal',name:'Boreal',available:false},{code:'cirrus',name:'Cirrus',available:true}],value:null},Assignee:{people:[{userId:'ada',displayName:'Ada Lovelace',away:false},{userId:'grace',displayName:'Grace Hopper',away:true},{userId:'linus',displayName:'Linus Torvalds',away:false}],value:null}};

function validateDescriptor(tree){
 const allowed={ComboBox:['value','onChange','disabledKeys'],Label:[],Input:['placeholder'],Button:['aria-label'],Popover:[],ListBox:[],ListBoxItem:['id','textValue']};
 const inspect=node=>{if(!node||typeof node!=='object'||Object.keys(node).sort().join(',')!=='children,part,props'||!Object.hasOwn(allowed,node.part)||!Array.isArray(node.children)||!node.props||typeof node.props!=='object'||Object.keys(node.props).some(key=>!allowed[node.part].includes(key)))throw Error('Invalid descriptor fields');for(const child of node.children)if(typeof child!=='string')inspect(child)};inspect(tree);
 const only=(node,names)=>{if(node.children.length!==names.length||node.children.some((child,index)=>typeof child==='string'||child.part!==names[index]))throw Error('Unsupported slot structure')};
 if(tree.part!=='ComboBox')throw Error('Expected ComboBox root');
 only(tree,['Label','Input','Button','Popover']);const [label,input,button,popover]=tree.children;
 for(const node of [label,button])if(node.children.length!==1||typeof node.children[0]!=='string')throw Error('Expected plain text');
 if(input.children.length||input.props.placeholder!==undefined&&typeof input.props.placeholder!=='string'||typeof button.props['aria-label']!=='string')throw Error('Invalid input/button');
 only(popover,['ListBox']);const list=popover.children[0];
 if(!list.children.length||list.children.some(item=>item.part!=='ListBoxItem'||typeof item.props.id!=='string'||typeof item.props.textValue!=='string'||item.children.length!==1||item.children[0]!==item.props.textValue))throw Error('Invalid list items');
 const ids=list.children.map(item=>item.props.id);
 if(new Set(ids).size!==ids.length||!Array.isArray(tree.props.disabledKeys)||tree.props.disabledKeys.some(key=>typeof key!=='string'||!ids.includes(key)))throw Error('Invalid item identity/disabled keys');
 if(tree.props.onChange!=='selection'||tree.props.value!==null&&!ids.includes(tree.props.value))throw Error('Invalid selection binding/value');
}

let dispose;
window.start=(name,mode)=>{
 dispose?.();const host=document.querySelector('main');host.replaceChildren();let data=structuredClone(fixtures[name]),writes=[],stopped=false;
 const tree=JSON.parse(author.evaluate(name,harden(structuredClone(data))));
 const parts={};function visit(node){if(typeof node==='string')return;(parts[node.part]??=[]).push(node);node.children.forEach(visit)}visit(tree);
 for(const name of ['ComboBox','Label','Input','Button','Popover','ListBox'])if(parts[name]?.length!==1)throw Error(`Expected one ${name}`);
 validateDescriptor(tree);
 const items=parts.ListBoxItem.map(item=>({id:item.props.id,label:item.props.textValue}));
 if(items.some(item=>typeof item.id!=='string'||typeof item.label!=='string')||new Set(items.map(i=>i.id)).size!==items.length)throw Error('Invalid items');
 if(tree.props.value!==data.value)throw Error('Only direct admitted value binding is supported');
 let config={items,value:tree.props.value,disabledKeys:tree.props.disabledKeys},commands,state;
 const admitValue=value=>{const nextData={...data,value},next=JSON.parse(author.evaluate(name,harden(structuredClone(nextData))));validateDescriptor(next);if(next.props.value!==value)throw Error('Only direct admitted value binding is supported');const previousShape={...tree,props:{...tree.props,value:null}},nextShape={...next,props:{...next.props,value:null}};if(JSON.stringify(previousShape)!==JSON.stringify(nextShape))throw Error('Dynamic slot changes are outside this probe');data=nextData;config={...config,value:next.props.value}};
 const accept=value=>{if(stopped)throw Error('Disposed owner');if(value!==null&&(!items.some(item=>item.id===value)||config.disabledKeys.includes(value)))throw Error('Invalid semantic selection');admitValue(value);writes.push(value);render()};
 let render,root;
 if(mode==='reference'){
  root=createRoot(host);const Component={Country,Assignee,Timezone}[name];render=()=>root.render(<Component {...data} onChange={accept}/>);flushSync(render);
 }else{
  const element=(tag,text)=>{const node=document.createElement(tag);if(text)node.textContent=text;return node};
  const label=element('label',parts.Label[0].children.join('')),input=element('input'),button=element('button',parts.Button[0].children.join('')),list=element('div');
  input.id='candidate-input';label.htmlFor=input.id;if(parts.Input[0].props.placeholder!==undefined)input.placeholder=parts.Input[0].props.placeholder;input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-controls','candidate-list');button.setAttribute('aria-label',parts.Button[0].props['aria-label']);list.id='candidate-list';list.setAttribute('role','listbox');list.style.cssText='max-height:100px;overflow:auto';host.append(label,input,button,list);
  const abort=new AbortController();root=createRoot(document.createDocumentFragment());
  const act=(name,value)=>{if(stopped)throw Error('Disposed owner');let result;flushSync(()=>{result=commands[name](value)});return result};
  const project=snapshot=>{state=snapshot;if(input.value!==state.input)input.value=state.input;input.setAttribute('aria-expanded',String(state.open));if(state.open&&state.highlighted)input.setAttribute('aria-activedescendant',`option-${state.highlighted}`);else input.removeAttribute('aria-activedescendant');list.hidden=!state.open;list.replaceChildren(...state.items.map(item=>{const node=element('div',item.label);node.id=`option-${item.id}`;node.dataset.key=item.id;node.setAttribute('role','option');node.setAttribute('aria-selected',String(state.value===item.id));node.setAttribute('aria-disabled',String(config.disabledKeys.includes(item.id)));node.style.height='40px';node.addEventListener('pointerdown',event=>event.preventDefault(),{signal:abort.signal});node.addEventListener('click',()=>act('select',item.id),{signal:abort.signal});return node}));};
  const publish=harden((json,next)=>{if(stopped)throw Error('Late model publication');commands=next;project(JSON.parse(json))});
  function Owner(){model.useModel(harden(structuredClone(config)),publish,harden(accept));return null}
  render=()=>root.render(<Owner/>);flushSync(render);
  const listen=(node,event,fn)=>node.addEventListener(event,fn,{signal:abort.signal});
  listen(input,'input',()=>act('input',input.value));listen(input,'focus',()=>act('focus',true));listen(button,'pointerdown',event=>event.preventDefault());listen(button,'click',()=>{input.focus();act('toggle')});
  listen(input,'keydown',event=>{
   const rects=Object.fromEntries([...list.children].map(node=>[node.dataset.key,{x:node.offsetLeft,y:node.offsetTop,width:node.offsetWidth,height:node.offsetHeight}]));
   const observation={platform:navigator.platform,key:event.key,ctrlKey:event.ctrlKey,altKey:event.altKey,metaKey:event.metaKey,shiftKey:event.shiftKey,repeat:event.repeat,isComposing:event.isComposing,within:event.target===input,layout:{rects,visible:{x:0,y:list.scrollTop,width:list.clientWidth,height:list.clientHeight},content:{width:list.scrollWidth,height:list.scrollHeight},scrollable:list.scrollHeight>list.clientHeight}};
   const decision=JSON.parse(act('key',harden(observation)));if(decision.prevented)event.preventDefault();if(decision.stopped)event.stopPropagation();
  });
  window.detachedInput=input;
  dispose=()=>{stopped=true;abort.abort();root.unmount();host.replaceChildren()};
 }
 if(mode==='reference')dispose=()=>{stopped=true;root.unmount();host.replaceChildren()};
 window.probe={name,mode,tree,items,get writes(){return [...writes]},get state(){return state},admit(value){if(stopped)throw Error('Disposed owner');admitValue(value);flushSync(render)},dispose:()=>dispose()};
};
window.checkDescriptor=validateDescriptor;window.checkBinding=kind=>author[kind]();
window.ready=true;
