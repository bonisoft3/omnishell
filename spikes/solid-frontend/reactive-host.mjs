import { createRenderer } from '@solidjs/universal';
import { createSignal, flush } from 'solid-js';

let active;
const forward = name => (...args) => {
  if (!active) throw new Error(`Solid ${name} outside an admitted host turn`);
  return active[name](...args);
};
export const createElement = forward('createElement'), createTextNode = forward('createTextNode'),
  insertNode = forward('insertNode'), insert = forward('insert'), setProp = forward('setProp'),
  effect = forward('effect'), memo = forward('memo'), createComponent = forward('createComponent'),
  spread = forward('spread'), mergeProps = forward('mergeProps');

function snapshot(value) {
  const copy = structuredClone(value);
  const freeze = node => {
    if (node && typeof node === 'object') {
      for (const child of Object.values(node)) freeze(child);
      Object.freeze(node);
    }
    return node;
  };
  return freeze(copy);
}

export function mountReactive(View, initial, dispatch, document, leaf) {
  const root = leaf ?? document.createElement('main');
  let adoptedElement = false, adoptedText = false;
  const span = leaf?.firstElementChild;
  if (leaf && (leaf.childNodes.length !== 1 || span?.localName !== 'span' ||
      span.childNodes.length > 1 || (span.firstChild && span.firstChild.nodeType !== 3))) {
    throw new Error('Presentation leaf must contain exactly one span with at most one text node');
  }
  const nodes = new WeakMap(), handles = new WeakMap();
  const handle = node => {
    if (!node) return null;
    if (!handles.has(node)) {
      const key = Object.freeze(Object.create(null));
      handles.set(node, key);
      nodes.set(key, node);
    }
    return handles.get(node);
  };
  const nodeOf = key => {
    const node = nodes.get(key);
    if (!node) throw new Error('Foreign presentation handle');
    return node;
  };
  let admitted = false, stopped = false, mutations = 0;
  const write = fn => (...args) => {
    if (!admitted) throw new Error('Host mutation outside an admitted turn');
    mutations++;
    return fn(...args);
  };
  const renderer = createRenderer({
    ...(leaf ? { cleanupNodes: () => {} } : {}),
    createElement: write((tag, props = {}) => {
      if (leaf && (tag !== 'span' || adoptedElement)) throw new Error('Presentation leaf created another element');
      const node = leaf ? span : document.createElement(tag);
      adoptedElement = true;
      for (const [key, value] of Object.entries(props)) setProperty(node, key, value);
      return handle(node);
    }),
    createTextNode: write(value => {
      if (leaf && adoptedText) throw new Error('Presentation leaf created another text node');
      adoptedText = true;
      const node = leaf && span.firstChild ? span.firstChild : document.createTextNode(value);
      if (node.data !== String(value)) node.data = String(value);
      return handle(node);
    }),
    replaceText: write((key, value) => { nodeOf(key).data = value; }),
    setProperty: write((key, ...args) => setProperty(nodeOf(key), ...args)),
    insertNode: write((parent, node, anchor) => {
      const actual = nodeOf(node), container = nodeOf(parent), before = anchor ? nodeOf(anchor) : null;
      if (actual.parentNode !== container || actual.nextSibling !== before) container.insertBefore(actual, before);
    }),
    removeNode: write((parent, node) => nodeOf(parent).removeChild(nodeOf(node))),
    isTextNode: key => nodeOf(key).nodeType === 3,
    getParentNode: key => handle(nodeOf(key).parentNode),
    getFirstChild: key => handle(nodeOf(key).firstChild),
    getNextSibling: key => handle(nodeOf(key).nextSibling),
  });
  function setProperty(node, name, value) {
    if (name === 'onClick') {
      if (node._click) node.removeEventListener('click', node._click);
      node._click = () => { if (!stopped) value(); };
      node.addEventListener('click', node._click);
    } else if (name.startsWith('on') || name === 'ref' || typeof value === 'function') {
      throw new Error(`Unsupported host property ${name}`);
    } else if (value === null || value === undefined || value === false) node.removeAttribute(name);
    else node.setAttribute(name, String(value));
  }
  function turn(fn) {
    if (stopped) throw new Error('Disposed host');
    if (active) throw new Error('Reentrant host turn');
    active = renderer;
    admitted = true;
    try { return fn(); }
    finally { admitted = false; active = undefined; }
  }
  const [read, publish] = createSignal(snapshot(initial));
  const dispose = turn(() => renderer.render(() => View({ snapshot: read, dispatch }), handle(root)));
  return {
    root,
    get mutations() { return mutations; },
    admit(next) { turn(() => { publish(snapshot(next)); flush(); }); },
    stop() {
      if (stopped) return;
      turn(dispose);
      stopped = true;
    },
  };
}

export function descriptions(root) {
  return [...root.childNodes].filter(node => node.nodeType === 1 || node.nodeType === 3).map(node =>
    node.nodeType === 3 ? node.data : {
      tag: node.localName,
      attrs: Object.fromEntries([...node.attributes].map(attr => [attr.name, attr.value])),
      children: descriptions(node),
    });
}
