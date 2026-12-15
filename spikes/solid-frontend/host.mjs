import { createRenderer } from '@solidjs/universal';
import { parseHTML } from 'linkedom';

const { document } = parseHTML('<html><body></body></html>');
const setProperty = (node, name, value) => {
  if (name.startsWith('on') || name === 'ref' || typeof value === 'function') {
    throw new Error(`Runtime JSX property is outside this authoring subset: ${name}`);
  }
  if (value !== undefined && value !== null && value !== false) {
    node.setAttribute(name, value === true ? '' : String(value));
  }
};
export const { render, createComponent, createElement, createTextNode, insertNode,
  insert, spread, setProp, mergeProps, effect, memo } = createRenderer({
  createElement(tag, props = {}) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(props)) setProperty(node, name, value);
    return node;
  },
  createTextNode: value => document.createTextNode(value),
  replaceText: (node, value) => { node.data = value; },
  setProperty,
  insertNode: (parent, node, anchor) => parent.insertBefore(node, anchor ?? null),
  removeNode: (parent, node) => parent.removeChild(node),
  isTextNode: node => node.nodeType === 3,
  getParentNode: node => node.parentNode,
  getFirstChild: node => node.firstChild,
  getNextSibling: node => node.nextSibling,
});

export function serialize(view) {
  const mount = document.createElement('div');
  const dispose = render(view, mount);
  try { return mount.innerHTML; }
  finally { dispose(); }
}
