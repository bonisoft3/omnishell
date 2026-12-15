import { createComboboxStore } from '@ariakit/components/combobox/combobox-store';

export function move({ context }, params) {
  const row = context.items[0];
  const items = row[params.source].map(({ id, label, disabled }) => ({ id, value: label, disabled }));
  const model = createComboboxStore({
    id: 'navigation', items,
    activeId: items.some(item => item.id === row.active && !item.disabled) ? row.active : null,
    focusLoop: false, focusWrap: false, compositeElementInFocusOrder: false,
  });
  model.setState('renderedItems', items);
  const next = params.edge === 'first' ? model.first()
    : params.edge === 'last' ? model.last()
    : params.direction === 1 ? model.next() : model.previous();
  return next ?? (items.some(item => item.id === row.active && !item.disabled) ? row.active : '');
}
