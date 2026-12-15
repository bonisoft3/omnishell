import {overlayProfiles} from './overlay-profiles.js';

const popup = overlayProfiles.popover.dom.presentation.find(target => target.part === 'ui-popover-content');

export const datePickerProfile = {
  tag: 'ui-date-picker', entry: '@ui-sdk/web/date-picker',
  state: {property: 'value', event: 'valuechange', codec: 'calendar-date'},
  static: {locale: {type: 'string'}, name: {type: 'string'}, required: {type: 'boolean'}},
  forbiddenRootAttributes: ['container', 'mode', 'presentation', 'modal', 'default-open', 'default-value', 'controller'],
  requiredParts: ['ui-date-picker-input > input', 'ui-date-picker-trigger > button', 'ui-date-picker-content'],
  interactiveParts: ['ui-date-picker-input input', 'ui-date-picker-trigger button'], partAttributes: {},
  lifecycle: [{property: 'open', value: false}],
  dom: {
    opaque: [{part: 'ui-date-picker-content'}],
    presentation: [{writes: ['sdk-control-state'], attributes: ['data-package-ready', 'data-slot', 'open', 'value', 'locale', 'data-open', 'data-closed', 'data-invalid', 'data-empty', 'data-mode']},
      {part: 'ui-date-picker-input input', writes: ['sdk-control-part-state'], attributes: ['data-slot', 'type', 'value', 'autocomplete', 'autocorrect', 'spellcheck', 'placeholder', 'aria-invalid', 'aria-describedby'], styles: ['anchor-name']},
      {part: 'ui-date-picker-trigger button', writes: ['sdk-control-part-state'], attributes: ['data-slot', 'type', 'aria-label', 'aria-haspopup', 'aria-controls', 'aria-expanded', 'data-open', 'data-closed']},
      {part: 'ui-date-picker-content', writes: ['sdk-control-part-state'], attributes: [...popup.attributes, 'id', 'aria-label'], styles: popup.styles},
    ],
    selection: [{part: 'ui-date-picker-input input'}], focus: [{restore: 'previous-connected'}], scroll: [], document: ['ui-sdk-shared-styles'],
  },
};
