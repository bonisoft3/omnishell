// A handle is valid only for this synchronous key dispatch, even across mounts of the same markup.
export function moveMenubarFocus(root, signal, event, trigger, triggers, available, choose) {
  const eligible = node => node.isConnected && node.closest('.menubar') === root &&
    node.matches('.menubar > * > button[role=menuitem]') && available(node);
  if (signal.aborted || !eligible(trigger)) return;
  const nodes = triggers.filter(eligible);
  const current = nodes.indexOf(trigger);
  if (current < 0) return;
  const items = Object.freeze(nodes.map(() => Symbol()));
  const rtl = getComputedStyle(root).direction === 'rtl';
  const choice = choose(event.key, rtl, items[current], items);
  if (choice === null) return;
  const index = items.indexOf(choice);
  if (index < 0) throw TypeError('Menubar focus needs a handle from this key event');
  if (signal.aborted || !eligible(nodes[index])) return;
  event.preventDefault();
  nodes[index].focus({preventScroll: true});
}
