import {overlayProfiles} from './overlay-profiles.js';
import {collectionGroupParts, itemIconPresentation} from './command-controls.js';

const scalar = type => ({type});
const choice = values => ({type: 'enum', values});
const tag = 'ui-autocomplete';
const tags = ['label', 'input', 'clear', 'trigger', 'content', 'list', 'empty', 'status', 'item', 'item-text', 'item-icon', 'group', 'group-label', 'separator', 'arrow'].map(part => `${tag}-${part}`);
const part = (selector, attributes, styles = []) => ({part: selector, scope: tag, writes: ['sdk-autocomplete-presentation'], attributes: ['data-slot', ...attributes], styles});
const formAttributes = ['data-disabled', 'data-readonly', 'data-required'];
const popup = overlayProfiles.popover.dom.presentation.find(target => target.part === 'ui-popover-content');

export const autocompleteProfile = Object.freeze({
  tag, entry: '@ui-sdk/web/autocomplete',
  state: {property: 'value', event: 'valuechange', codec: 'string'},
  defaults: {presentation: 'popover', modal: false, 'submit-on-select': false},
  static: {
    presentation: choice(['popover']), modal: choice([false]), disabled: scalar('boolean'), 'read-only': scalar('boolean'), 'submit-on-select': choice([false]),
    filter: choice([false, 'contains', 'startsWith', 'fuzzy']), 'inline-complete': scalar('boolean'), 'auto-highlight': scalar('boolean'), 'open-on-focus': scalar('boolean'),
    loop: scalar('boolean'), dismissible: scalar('boolean'), status: choice(['idle', 'loading', 'error']),
  },
  requiredParts: ['ui-autocomplete-input', 'ui-autocomplete-input > input', 'ui-autocomplete-content'],
  forbiddenRootAttributes: ['container', 'anchor', 'items', 'empty-items', 'default-open', 'default-value', 'controller'],
  forbiddenParts: [
    ...tags.map(part => `${part}[as-child], ${part}[container], ${part}[anchor]`),
    ...tags.filter(part => part !== 'ui-autocomplete-label').map(part => `${part}[for]`),
  ],
  partReferences: [{part: 'ui-autocomplete-label', attribute: 'for', target: 'ui-autocomplete-input > input'}],
  partAttributes: {'ui-autocomplete-label': {for: scalar('string')}, 'ui-autocomplete-item': {value: scalar('string'), label: scalar('string'), disabled: scalar('boolean'), index: scalar('number')}, 'ui-autocomplete-item-icon': {mirror: scalar('boolean')}},
  interactiveParts: ['ui-autocomplete-trigger button', 'ui-autocomplete-clear button'],
  lifecycle: [{property: 'open', value: false}],
  dom: {
    opaque: [{part: 'ui-autocomplete-empty', optional: true}, {part: 'ui-autocomplete-item-text', optional: true, many: true}],
    presentation: [
      {writes: ['sdk-control-state'], attributes: ['data-package-ready', 'data-slot', 'value', 'open', 'presentation', 'modal', 'disabled', 'read-only', 'submit-on-select', 'filter', 'inline-complete', 'auto-highlight', 'open-on-focus', 'loop', 'dismissible', 'status']},
      part('ui-autocomplete-label', ['id', 'for', ...formAttributes]),
      part('ui-autocomplete-input input', ['id', 'role', 'value', 'autocomplete', 'autocapitalize', 'spellcheck', 'name', 'form', 'required', 'readonly', 'disabled', 'aria-expanded', 'aria-activedescendant', 'aria-autocomplete', 'aria-controls', 'aria-labelledby', 'data-open', 'data-closed', ...formAttributes], ['anchor-name']),
      part('ui-autocomplete-clear button', ['id', 'type', 'hidden', 'disabled', 'aria-disabled', 'data-disabled', 'data-empty']),
      part('ui-autocomplete-trigger button', ['id', 'type', 'tabindex', 'disabled', 'aria-expanded', 'aria-controls', 'data-open', 'data-closed', ...formAttributes]),
      part('ui-autocomplete-content', [...popup.attributes, 'id', 'aria-multiselectable', 'aria-label', 'aria-busy'], popup.styles),
      part('ui-autocomplete-list', ['id', 'role', 'aria-multiselectable', 'aria-labelledby', 'aria-label', 'aria-busy']),
      part('ui-autocomplete-empty', ['role', 'aria-live', 'aria-atomic', 'data-empty', 'data-loading']),
      part('ui-autocomplete-status', ['role', 'aria-live', 'aria-atomic', 'data-status']),
      part('ui-autocomplete-item', ['id', 'role', 'tabindex', 'aria-disabled', 'aria-selected', 'aria-posinset', 'aria-setsize', 'hidden', 'data-disabled', 'data-highlighted', 'data-has-icon']),
      part('ui-autocomplete-item-text', ['id', 'data-matched']),
      part('ui-autocomplete-arrow', ['data-side'], ['position', 'top', 'left', 'right', 'bottom', 'transform']),
      ...collectionGroupParts('ui-autocomplete'),
      itemIconPresentation('ui-autocomplete'),
    ],
    selection: [{part: 'ui-autocomplete-input input', scope: tag}],
    scroll: [],
    focus: [{part: 'ui-autocomplete-input input', scope: tag, restore: 'previous-connected'}],
    rows: {part: 'ui-autocomplete-item', owner: 'ivm'},
    document: ['ui-sdk-shared-styles', 'ui-sdk-live-announcer'],
  },
  limitations: Object.freeze([
    'string text binding only; same-label choices do not report a distinct selected identity',
    'sheet presentation, external targets, data items, callbacks and submit projection are not admitted',
  ]),
});
