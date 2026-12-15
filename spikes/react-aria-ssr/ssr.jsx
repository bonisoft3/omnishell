import React from 'react';
import {renderToString} from 'react-dom/server';
import {Country,admit,prefix,revision} from './component.jsx';
export const markup = row => renderToString(<Country row={row} emit={() => {throw Error('SSR output');}}/>,{identifierPrefix:prefix(row)});
export function serverRows() {
 return {owns: node => node.getAttribute?.('data-presentation-leaf') === 'react-aria-combobox', create(node,table) {
  if(table !== 'job') return;
  const host=node.querySelector('[data-presentation-leaf]');
  return {admit(value) {const row=admit(value);host.innerHTML=markup(row);host.setAttribute('data-snapshot',encodeURIComponent(JSON.stringify(row)));host.setAttribute('data-revision',revision);},dispose(){}};
 }};
}

export {revision};
