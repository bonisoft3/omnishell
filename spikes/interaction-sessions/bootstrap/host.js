import Tab from 'bootstrap/js/src/tab.js';
import {elementById, mountInteraction} from '../../../components/interaction-adapter.js';
import {bindSearchField} from '../four-library-probe/bind-search-field.js';
import {panels} from './targets.js';

export default function mount(screen, env) {
  return mountInteraction(screen, env.signal, 'candidate', ({root, signal, onDispose}) => {
    const list = root.querySelector('[role="tablist"]');
    const choices = new Map();
    for (const button of list.querySelectorAll('button[data-bs-toggle="tab"]')) {
      const target = button.dataset.bsTarget;
      if (!/^#[\w-]+$/.test(target)) throw Error('Bootstrap tabs require a local panel ID');
      const key = target.slice(1);
      const panel = elementById(root, key);
      if (choices.has(key) || !panel.matches('.tab-content > .tab-pane')) throw Error('Expected one distinct Bootstrap panel per tab');
      panels.set(button, panel);
      onDispose(() => panels.delete(button));
      choices.set(key, button);
    }
    for (const button of choices.values()) {
      const tab = new Tab(button);
      onDispose(() => tab.dispose());
      button.addEventListener('click', () => { if (!button.disabled) tab.show(); }, {signal});
    }
    bindSearchField(screen, {store:env.store, signal}, 'collection', {
      source:list, event:'shown.bs.tab', decode:event => panels.get(event.target)?.id,
      accepts:value => choices.has(value),
      write(value) {
        if (!choices.has(value)) throw Error('Unknown Bootstrap tab in collection row: ' + value);
        Tab.getInstance(choices.get(value)).show();
      },
    });
    root.dataset.probeReady = 'true';
    onDispose(() => { delete root.dataset.probeReady; });
  });
}
