const tag = 'ui-tree';
const flags = ['data-level', 'data-branch', 'data-expanded', 'data-selected', 'data-disabled', 'data-current', 'data-loading', 'data-failed', 'data-pending'];
const part = (selector, attributes, styles = []) => ({
  part: selector, scope: tag, writes: ['sdk-tree-presentation'], attributes: ['id', 'role', 'data-slot', ...attributes], styles,
});

export const treeProfile = {
  tag, entry: '@ui-sdk/web/tree',
  state: {property: 'value', event: 'valuechange', codec: 'nullable-string'},
  static: {disabled: {type: 'boolean'}, 'expand-on-press': {type: 'boolean'}, activation: {type: 'enum', values: ['automatic', 'manual']}},
  partAttributes: {'ui-tree-item': {value: {type: 'string'}, disabled: {type: 'boolean'}}},
  interactiveParts: ['ui-tree-item'],
  dom: {
    opaque: [], selection: [], focus: [{}], scroll: [], document: ['ui-sdk-shared-styles'],
    presentation: [
      {writes: ['sdk-control-state'], attributes: ['id', 'role', 'data-slot', 'data-package-ready', 'data-disabled', 'aria-disabled', 'disabled', 'expand-on-press', 'activation']},
      part('ui-tree-item', [...flags, 'tabindex', 'aria-labelledby', 'aria-level', 'aria-posinset', 'aria-setsize', 'aria-expanded', 'aria-selected', 'aria-disabled', 'aria-current', 'aria-busy'], ['--tree-level']),
      part('ui-tree-item-label', flags),
      part('ui-tree-item-indicator', ['aria-hidden', ...flags]),
      part('ui-tree-group', ['hidden', 'data-open', 'data-closed', 'data-starting-style', 'data-ending-style'], ['--tree-group-height']),
    ],
  },
};
