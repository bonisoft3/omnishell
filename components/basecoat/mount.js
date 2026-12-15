import {mountInteraction} from '../interaction-adapter.js';

const itemLists = {combobox:'[role=listbox]', select:'[role=listbox]', 'dropdown-menu':'[role=menu]', command:'[role=listbox],[role=menu]'};

export function mount(screen, {signal}, id, control, initialize, ...bindings) {
  return mountInteraction(screen, signal, id, scope => {
    const {root, onDispose} = scope;
    const marker = 'data-' + control + '-initialized';
    if (root.hasAttribute(marker) || root._destroy) throw Error('Basecoat root is already initialized: ' + id);
    initialize(root);
    const destroy = root._destroy;
    if (typeof destroy !== 'function') throw Error('Basecoat did not initialize #' + id);
    onDispose(() => {
      if (root._destroy !== destroy) return;
      destroy();
      delete root._destroy;
      root.removeAttribute(marker);
    });
    if (scope.signal.aborted) return;
    if (Object.hasOwn(itemLists, control)) {
      const observer = new MutationObserver(() => root.refresh());
      onDispose(() => observer.disconnect());
      observer.observe(root.querySelector(itemLists[control]), {
        subtree: true, childList: true, characterData: true, attributeFilter: ['disabled', 'aria-disabled', 'role', 'data-value', 'data-label', 'data-keywords', 'data-filter', 'data-disabled', 'data-force'],
      });
    }
    for (const bind of bindings) {
      if (scope.signal.aborted) break;
      const stop = bind(scope);
      if (stop) onDispose(stop);
    }
  });
}
