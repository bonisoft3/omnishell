import * as React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import source from './model-source.js';
import {admitComboBox} from '../../react-aria-interaction/admission.js';
import {ProgramError} from '../../../interpreter/fragment.js';
const hookNames = ['useState','useReducer','useRef','useMemo','useCallback','useEffect','useContext','useLayoutEffect','useInsertionEffect','createContext','createElement','isValidElement'];
const Hooks = Object.fromEntries(hookNames.map(name=>[name, (...args)=>React[name](...args)]));
Hooks.version = React.version;
Hooks.Fragment = React.Fragment;
Hooks.Children = {forEach:(...args)=>React.Children.forEach(...args),toArray:(...args)=>React.Children.toArray(...args)};
let model;
export const controllers = new Map();
export function statelyRows() {
  return {owns:node=>node.getAttribute?.('data-presentation-leaf')==='react-aria-combobox',create(rowNode,table,emit){
    if(table!=='job') return;
    const host = rowNode.querySelector('[data-presentation-leaf]');
    if(!host) return;
    model ??= new Compartment({Hooks:harden(Hooks)}).evaluate(source);
    const root = createRoot(document.createDocumentFragment());
    const input = host.querySelector('input'), list = host.querySelector('ul');
    const abort = new AbortController();
    let stopped=false,row,commands,snapshot,publications=0;
    const act=(name,value)=>{
      if(stopped) throw new ProgramError('Disposed Stately owner');
      if(!['input','focus','select','highlight','commit','open'].includes(name)) throw new ProgramError('Unknown Stately command');
      flushSync(()=>commands[name](value));
    };
    input.addEventListener('input',()=>act('input',input.value),{signal:abort.signal});
    input.addEventListener('focus',()=>act('focus',true),{signal:abort.signal});
    input.addEventListener('blur',()=>act('focus',false),{signal:abort.signal});
    const publish=(json,next)=>{
      if(stopped) throw new ProgramError('Late Stately publication');
      if(json.length>100000) throw new ProgramError('Oversized Stately snapshot');
      snapshot=JSON.parse(json); commands=next; publications++;
      if(input.value!==snapshot.input) input.value=snapshot.input;
      list.replaceChildren(...snapshot.items.map(item=>{
        const li=document.createElement('li'); li.textContent=item.label; li.dataset.value=item.value; return li;
      }));
      host.querySelector('output').textContent=JSON.stringify(snapshot);
    };
    const select=key=>{
      if(stopped || typeof key!=='string' || !row.options.some(item=>item.value===key&&!item.disabled)) throw new ProgramError('Invalid Stately output');
      if(key!==row.choice) emit('country-select',{value:key});
    };
    function Owner(){model.useModel(row,harden(publish),harden(select));return null;}
    const handle={
      admit(value){if(stopped) throw new ProgramError('Disposed Stately admission'); row=admitComboBox(value); flushSync(()=>root.render(React.createElement(Owner)));},
      dispose(){if(stopped)return;stopped=true;abort.abort();root.unmount();controllers.delete(row.id);},
      act, inspect:()=>({snapshot,publications,stopped,authority:JSON.parse(model.authority())}),
    };
    controllers.set(rowNode.dataset.id,handle);
    return handle;
  }};
}
