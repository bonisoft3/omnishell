import Leaf from './leaf.compiled.mjs';
import View, { Escape } from './reactive.compiled.mjs';
import { mountReactive, descriptions } from './reactive-host.mjs';
export function mount(document, snapshot, dispatch) {
  return mountReactive(View, snapshot, dispatch, document);
}
export { descriptions };

export function mountEscape(document, snapshot) {
  return mountReactive(Escape, snapshot, () => {}, document);
}

export function mountLeaf(target, snapshot) {
  return mountReactive(Leaf, snapshot, () => { throw new Error('Leaf has no command authority'); }, target.ownerDocument, target);
}
