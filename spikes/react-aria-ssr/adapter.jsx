import React from 'react';
import {ProgramError} from '../../interpreter/fragment.js';
import {hydrateRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {Country,admit,prefix,revision} from './component.jsx';
import {markup} from './ssr.jsx';
export function reactAriaRows() {
 return {owns: node => node.getAttribute?.('data-presentation-leaf') === 'react-aria-combobox', create(node,table,emit) {
  if(table !== 'job') return;
  const host=node.querySelector('[data-presentation-leaf]');
  let root, stopped=false;
  return {admit(value) {
   if(stopped) throw Error('Disposed island');
   const row=admit(value);
   if(root) {flushSync(()=>root.render(<Country row={row} emit={emit}/>));return;}
   if(host.dataset.revision !== revision) throw new ProgramError('SSR revision mismatch');
   let snapshot;
   try { snapshot=admit(JSON.parse(decodeURIComponent(host.dataset.snapshot))); }
   catch(cause) { throw new ProgramError('SSR snapshot mismatch',{cause}); }
   if(snapshot.id !== row.id) throw new ProgramError('SSR snapshot identity mismatch');
   const expected=document.createElement('template');expected.innerHTML=markup(snapshot);
   if(expected.innerHTML !== host.innerHTML) throw new ProgramError('SSR markup mismatch');
   const input=host.querySelector('input');
   const early={value:input.value,focused:input===document.activeElement};
   flushSync(()=>{root=hydrateRoot(host,<Country row={snapshot} emit={emit} early={early}/>,{identifierPrefix:prefix(row),onRecoverableError(error){throw error;}});});
   if(JSON.stringify(snapshot)!==JSON.stringify(row))flushSync(()=>root.render(<Country row={row} emit={emit}/>));
  },dispose(){stopped=true;root?.unmount();}};
 }};
}
