import {Item, useListState} from 'react-stately';
import {createElement, useEffect} from 'react';

const keys = value => [...value].map(String).sort();

export function useListModel(row, publish, emit) {
  const state = useListState({
    items: row.items,
    selectionMode: 'multiple',
    selectionBehavior: 'toggle',
    disabledKeys: row.items.filter(item => item.disabled).map(item => item.id),
    defaultSelectedKeys: new Set(row.selection),
    onSelectionChange: selected => emit(keys(selected)),
    children: item => createElement(Item, {key: item.id, textValue: item.label}, item.label),
  });
  useEffect(() => {
    publish(JSON.stringify({
      items: [...state.collection].map(item => ({id: String(item.key), label: item.textValue, disabled: state.disabledKeys.has(item.key)})),
      selected: keys(state.selectionManager.selectedKeys),
      focused: state.selectionManager.focusedKey === null ? null : String(state.selectionManager.focusedKey),
    }), {
      toggle: key => state.selectionManager.toggleSelection(key),
      replace: key => state.selectionManager.replaceSelection(key),
      focus: key => state.selectionManager.setFocusedKey(key),
      extend: key => state.selectionManager.extendSelection(key),
    });
  });
  return null;
}

export const authority = () => JSON.stringify({
  document: typeof document,
  window: typeof window,
  fetch: typeof fetch,
  setTimeout: typeof setTimeout,
  requestAnimationFrame: typeof requestAnimationFrame,
});
