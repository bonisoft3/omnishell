import {colorPickerProfile} from './color-picker-profile.js';
import {fileInputProfile} from './file-input-profile.js';
import {waterfallProfile} from './waterfall-profile.js';
import {imageCropperProfile} from './image-cropper-profile.js';
import {notificationProfiles, rowToastProfile} from './notification-profiles.js';
import {treeProfile} from './tree-profile.js';
import {commandProfile, menubarProfile, fieldSetProfile, fieldGroupProfile, collectionGroupParts, itemIconPresentation} from './command-controls.js';
import {datePickerProfile} from './date-picker-profile.js';
import {overlayProfiles, menuProfile, navigationMenuProfile} from './overlay-profiles.js';
import {temporalProfiles} from './temporal-profiles.js';
import {fieldProfiles} from './field-profiles.js';
import {timelineProfile} from './timeline-profile.js';
import {labelProfile} from './label-profile.js';
import {carouselProfile} from './carousel-profile.js';
import {resizableProfile} from './resizable-profile.js';
import {autocompleteProfile} from './autocomplete-profile.js';

const scalar = type => ({type});
const enumValue = values => ({type: 'enum', values});

const profiles = {
  checkbox: {
    tag: 'ui-checkbox', entry: '@ui-sdk/web/checkbox',
    state: {property: 'checked', event: 'checkedchange', codec: 'checked'},
    static: {disabled: scalar('boolean'), 'read-only': scalar('boolean'), required: scalar('boolean'), name: scalar('string'), value: scalar('string'), form: scalar('string'), parent: scalar('boolean')},
  },
  'checkbox-group': {
    tag: 'ui-checkbox-group', entry: '@ui-sdk/web/checkbox', embeddedPart: 'ui-checkbox',
    state: {property: 'value', event: 'valuechange', codec: 'string-array'},
    static: {disabled: scalar('boolean'), 'read-only': scalar('boolean'), required: scalar('boolean'), name: scalar('string'), form: scalar('string')},
  },
  switch: {
    tag: 'ui-switch', entry: '@ui-sdk/web/switch',
    state: {property: 'checked', event: 'checkedchange', codec: 'boolean'},
    static: {disabled: scalar('boolean'), 'read-only': scalar('boolean'), required: scalar('boolean'), name: scalar('string'), value: scalar('string'), form: scalar('string')},
  },
  toggle: {
    tag: 'ui-toggle', entry: '@ui-sdk/web/toggle',
    state: {property: 'pressed', event: 'pressedchange', codec: 'boolean'},
    static: {disabled: scalar('boolean'), 'focusable-when-disabled': scalar('boolean')},
  },
  'toggle-group': {
    tag: 'ui-toggle-group', entry: '@ui-sdk/web/toggle', embeddedPart: 'ui-toggle',
    state: {property: 'value', event: 'valuechange', codec: 'string-array'},
    static: {multiple: scalar('boolean'), deselectable: scalar('boolean'), disabled: scalar('boolean'), orientation: enumValue(['horizontal', 'vertical']), loop: scalar('boolean')},
  },
  stepper: {
    tag: 'ui-stepper', entry: '@ui-sdk/web/stepper',
    state: {property: 'value', event: 'valuechange', codec: 'nullable-string'},
    static: {orientation: enumValue(['horizontal', 'vertical']), linear: scalar('boolean'), loop: scalar('boolean')},
  },
  'radio-group': {
    tag: 'ui-radio-group', entry: '@ui-sdk/web/radio',
    state: {property: 'value', event: 'valuechange', codec: 'nullable-string'},
    static: {disabled: scalar('boolean'), 'read-only': scalar('boolean'), required: scalar('boolean'), name: scalar('string'), form: scalar('string'), loop: scalar('boolean')},
  },
  'segmented-control': {
    tag: 'ui-segmented-control', entry: '@ui-sdk/web/segmented-control',
    state: {property: 'value', event: 'valuechange', codec: 'nullable-string'},
    static: {disabled: scalar('boolean'), 'read-only': scalar('boolean'), required: scalar('boolean'), name: scalar('string'), form: scalar('string'), loop: scalar('boolean'), orientation: enumValue(['horizontal', 'vertical'])},
  },
  tabs: {
    tag: 'ui-tabs', entry: '@ui-sdk/web/tabs',
    state: {property: 'value', event: 'valuechange', codec: 'nullable-string'},
    static: {orientation: enumValue(['horizontal', 'vertical']), activation: enumValue(['automatic', 'manual']), loop: scalar('boolean'), 'hidden-until-found': scalar('boolean')},
  },
  accordion: {
    tag: 'ui-accordion', entry: '@ui-sdk/web/accordion',
    state: {property: 'value', event: 'valuechange', codec: 'string-array'},
    static: {multiple: scalar('boolean'), collapsible: scalar('boolean'), disabled: scalar('boolean'), 'keep-mounted': scalar('boolean'), 'hidden-until-found': scalar('boolean')},
  },
  collapsible: {
    tag: 'ui-collapsible', entry: '@ui-sdk/web/collapsible',
    state: {property: 'open', event: 'openchange', codec: 'boolean'},
    static: {disabled: scalar('boolean')},
  },
  'number-input': {
    tag: 'ui-number-input', entry: '@ui-sdk/web/number-input',
    state: {property: 'value', event: 'valuechange', commit: 'valuecommit', codec: 'nullable-number'},
    static: {min: scalar('number'), max: scalar('number'), step: scalar('number'), 'large-step': scalar('number'), 'small-step': scalar('number'), locale: scalar('string'), wheel: scalar('boolean'), disabled: scalar('boolean'), 'read-only': scalar('boolean'), required: scalar('boolean'), name: scalar('string'), form: scalar('string')},
  },
  slider: {
    tag: 'ui-slider', entry: '@ui-sdk/web/slider',
    state: {property: 'value', event: 'valuechange', commit: 'valuecommit', codec: 'number-or-array'},
    static: {min: scalar('number'), max: scalar('number'), step: scalar('number'), 'large-step': scalar('number'), 'min-steps-between-thumbs': scalar('number'), orientation: enumValue(['horizontal', 'vertical']), disabled: scalar('boolean'), 'read-only': scalar('boolean'), required: scalar('boolean'), name: scalar('string'), form: scalar('string'), locale: scalar('string')},
  },
  rating: {
    tag: 'ui-rating', entry: '@ui-sdk/web/rating',
    state: {property: 'value', event: 'valuechange', codec: 'nullable-number'},
    static: {max: scalar('number'), step: scalar('number'), deselectable: scalar('boolean'), disabled: scalar('boolean'), 'read-only': scalar('boolean'), required: scalar('boolean'), name: scalar('string'), form: scalar('string'), loop: scalar('boolean')},
  },
  pagination: {
    tag: 'ui-pagination', entry: '@ui-sdk/web/pagination',
    state: {property: 'page', event: 'pagechange', codec: 'number'},
    static: {'page-count': scalar('number'), total: scalar('number'), 'page-size': scalar('number'), siblings: scalar('number'), boundaries: scalar('number'), disabled: scalar('boolean')},
  },
  input: {
    tag: 'ui-input', entry: '@ui-sdk/web/input',
    state: {property: 'value', event: 'valuechange', codec: 'string'}, static: {},
  },
  textarea: {
    tag: 'ui-textarea', entry: '@ui-sdk/web/textarea',
    state: {property: 'value', event: 'valuechange', codec: 'string'}, static: {},
  },
  'password-input': {
    tag: 'ui-password-input', entry: '@ui-sdk/web/password-input',
    state: {property: 'value', event: 'valuechange', codec: 'string'},
    static: {name: scalar('string'), form: scalar('string'), required: scalar('boolean'), disabled: scalar('boolean'), 'read-only': scalar('boolean')},
    lifecycle: [{property: 'visible', value: false}],
  },
  'otp-input': {
    tag: 'ui-otp-input', entry: '@ui-sdk/web/otp-input',
    state: {property: 'value', event: 'valuechange', codec: 'string'},
    static: {'max-length': scalar('number'), pattern: enumValue(['digits', 'letters', 'alphanumeric']), 'input-mode': enumValue(['none', 'text', 'tel', 'numeric', 'decimal']), 'text-align': enumValue(['center', 'start', 'end']), 'auto-complete': scalar('string'), disabled: scalar('boolean'), 'read-only': scalar('boolean'), required: scalar('boolean'), name: scalar('string'), form: scalar('string')},
  },
  listbox: {
    tag: 'ui-listbox', entry: '@ui-sdk/web/listbox',
    state: {property: 'value', event: 'valuechange', codec: 'item-keys'},
    static: {multiple: scalar('boolean'), activation: enumValue(['automatic', 'manual']), deselectable: scalar('boolean'), orientation: enumValue(['horizontal', 'vertical']), loop: scalar('boolean'), 'virtual-focus': scalar('boolean'), 'keep-in-view': scalar('boolean'), disabled: scalar('boolean'), 'read-only': scalar('boolean'), required: scalar('boolean'), name: scalar('string'), form: scalar('string')},
    ivmRows: true,
  },
  select: {
    tag: 'ui-select', entry: '@ui-sdk/web/select',
    state: {property: 'value', event: 'valuechange', codec: 'item-keys'},
    defaults: {presentation: 'popover', modal: false},
    static: {multiple: scalar('boolean'), filter: enumValue([false, 'startsWith', 'contains']), status: enumValue(['error', 'idle', 'loading']), placeholder: scalar('string'), loop: scalar('boolean'), 'virtual-focus': scalar('boolean'), modal: enumValue([false]), presentation: enumValue(['popover']), disabled: scalar('boolean'), 'read-only': scalar('boolean'), required: scalar('boolean'), name: scalar('string'), form: scalar('string'), 'auto-complete': scalar('string'), dismissible: scalar('boolean')},
    ivmRows: true,
    lifecycle: [{property: 'open', value: false}, {property: 'query', value: ''}],
  },
  progress: {
    tag: 'ui-progress', entry: '@ui-sdk/web/progress',
    state: {property: 'value', codec: 'nullable-number', readOnly: true},
    static: {min: scalar('number'), max: scalar('number'), locale: scalar('string')},
  },
  meter: {
    tag: 'ui-meter', entry: '@ui-sdk/web/meter',
    state: {property: 'value', codec: 'number', readOnly: true},
    static: {min: scalar('number'), max: scalar('number'), locale: scalar('string')},
  },
  button: {
    tag: 'ui-button', entry: '@ui-sdk/web/button', state: null,
    static: {disabled: scalar('boolean'), 'focusable-when-disabled': scalar('boolean'), 'pending-announcement': scalar('string')},
  },
  avatar: {tag: 'ui-avatar', entry: '@ui-sdk/web/avatar', state: null, static: {}, partAttributes: {'ui-avatar-fallback': {delay: scalar('number')}}},
  separator: {
    tag: 'ui-separator', entry: '@ui-sdk/web/separator', state: null,
    static: {orientation: enumValue(['horizontal', 'vertical']), decorative: scalar('boolean')},
  },
  toolbar: {
    tag: 'ui-toolbar', entry: '@ui-sdk/web/toolbar', state: null,
    static: {orientation: enumValue(['horizontal', 'vertical']), loop: scalar('boolean'), disabled: scalar('boolean')},
    partAttributes: {'ui-toolbar-button, ui-toolbar-input': {'focusable-when-disabled': scalar('boolean')}},
  },
  'scroll-area': {
    tag: 'ui-scroll-area', entry: '@ui-sdk/web/scroll-area', state: null,
    static: {type: enumValue(['auto', 'always', 'scroll', 'hover']), 'scroll-hide-delay': scalar('number'), 'stick-to-end': scalar('boolean')},
    partAttributes: {'ui-scroll-area-scrollbar': {orientation: enumValue(['horizontal', 'vertical'])}},
  },
};

const scrollAttributes = ['data-at-start', 'data-at-end', 'data-at-x-start', 'data-at-x-end', 'data-at-y-start', 'data-at-y-end', 'data-scrolling', 'data-hovering', 'data-sticking', 'data-overflow-x', 'data-overflow-y'];
const scrollProgressStyles = ['x', 'y'].flatMap(axis => [`--scroll-area-overflow-${axis}-start`, `--scroll-area-overflow-${axis}-end`, `--scroll-area-progress-${axis}`]);
const toolbarAttributes = ['tabindex', 'disabled', 'readonly', 'aria-disabled', 'data-disabled', 'data-orientation'];

const dom = {
  checkbox: {opaque: [], presentation: [{attributes: ['data-state', 'aria-checked', 'data-disabled', 'data-readonly']}], selection: [], focus: [{}], document: []},
  'checkbox-group': {opaque: [], presentation: [{attributes: ['data-disabled', 'data-readonly', 'data-required']}, {part: 'ui-checkbox', attributes: ['data-state', 'aria-checked', 'aria-controls', 'aria-disabled', 'aria-readonly', 'tabindex', 'data-disabled', 'data-readonly']}, {part: 'ui-checkbox-indicator', attributes: ['data-state', 'data-disabled']}], selection: [], focus: [{}], document: []},
  switch: {opaque: [], presentation: [{attributes: ['data-state', 'aria-checked', 'data-disabled', 'data-readonly']}, {part: 'ui-switch-thumb', attributes: ['data-state']}], selection: [], focus: [{}], document: []},
  toggle: {opaque: [], presentation: [{part: 'button', attributes: ['data-state', 'aria-pressed', 'data-disabled']}], selection: [], focus: [{part: 'button'}], document: []},
  'toggle-group': {opaque: [], presentation: [{attributes: ['data-orientation', 'data-disabled']}, {part: 'ui-toggle button', attributes: ['type', 'tabindex', 'disabled', 'aria-pressed', 'aria-disabled', 'data-pressed', 'data-mixed', 'data-disabled', 'data-orientation', 'data-has-icon']}, {part: 'ui-toggle-icon', scope: 'ui-toggle-group', attributes: ['aria-hidden', 'data-mirror']}], selection: [], focus: [{}], document: []},
  stepper: {opaque: [], presentation: [{attributes: ['data-orientation']}, {part: 'ui-stepper-list', attributes: ['data-orientation']}, {part: 'ui-stepper-item', attributes: ['data-complete', 'data-current', 'data-upcoming', 'data-disabled', 'data-orientation']}, {part: 'ui-stepper-indicator', attributes: ['data-complete', 'data-current', 'data-upcoming', 'data-disabled', 'data-orientation']}, {part: 'ui-stepper-separator', attributes: ['aria-hidden', 'data-complete', 'data-current', 'data-upcoming', 'data-disabled', 'data-orientation']}, {part: 'ui-stepper-title', attributes: ['data-complete', 'data-current', 'data-upcoming', 'data-disabled', 'data-orientation']}, {part: 'ui-stepper-description', attributes: ['data-complete', 'data-current', 'data-upcoming', 'data-disabled', 'data-orientation']}, {part: 'ui-stepper-trigger button', attributes: ['type', 'tabindex', 'aria-current', 'aria-disabled', 'aria-labelledby', 'aria-describedby', 'data-complete', 'data-current', 'data-upcoming', 'data-disabled', 'data-orientation']}, {part: 'ui-stepper-panel', attributes: ['hidden', 'aria-labelledby', 'data-orientation']}, {part: 'ui-stepper-previous button', attributes: ['type', 'aria-disabled', 'data-disabled']}, {part: 'ui-stepper-next button', attributes: ['type', 'aria-disabled', 'data-disabled']}], selection: [], focus: [{}], document: []},
  'radio-group': {opaque: [], presentation: [{attributes: ['data-disabled', 'data-readonly']}, {part: 'ui-radio', attributes: ['data-state', 'aria-checked', 'tabindex', 'data-disabled']}], selection: [], focus: [{part: 'ui-radio'}], document: []},
  'segmented-control': {opaque: [], presentation: [{attributes: ['data-disabled', 'data-readonly']}, {part: 'ui-segmented-control-item', attributes: ['data-state', 'aria-checked', 'tabindex', 'data-disabled']}], selection: [], focus: [{part: 'ui-segmented-control-item'}], document: []},
  tabs: {opaque: [], presentation: [{part: 'ui-tabs-tab button', attributes: ['aria-selected', 'aria-controls', 'tabindex', 'data-state']}, {part: 'ui-tabs-panel', attributes: ['aria-labelledby', 'hidden', 'data-state']}], selection: [], focus: [{part: 'ui-tabs-tab button'}], document: []},
  accordion: {opaque: [], presentation: [{part: 'ui-accordion-trigger button', attributes: ['aria-expanded', 'aria-controls', 'data-state', 'data-disabled']}, {part: 'ui-accordion-panel', attributes: ['aria-labelledby', 'hidden', 'data-state']}], selection: [], focus: [{part: 'ui-accordion-trigger button'}], document: []},
  collapsible: {opaque: [], presentation: [{part: 'ui-collapsible-trigger button', attributes: ['aria-expanded', 'aria-controls', 'data-state', 'data-disabled']}, {part: 'ui-collapsible-panel', attributes: ['hidden', 'data-state']}], selection: [], focus: [{part: 'ui-collapsible-trigger button'}], document: []},
  'number-input': {opaque: [], presentation: [{attributes: ['data-invalid', 'data-empty', 'data-disabled', 'data-readonly']}, {part: 'ui-number-input-increment button', attributes: ['disabled', 'aria-disabled']}, {part: 'ui-number-input-decrement button', attributes: ['disabled', 'aria-disabled']}], selection: [{part: 'ui-number-input-control input'}], focus: [{part: 'ui-number-input-control input'}], document: []},
  slider: {opaque: [{part: 'ui-slider-control', templates: 'static'}, {part: 'ui-slider-value'}], presentation: [{attributes: ['data-disabled', 'data-readonly', 'data-invalid']}], selection: [], focus: [], document: []},
  rating: {opaque: [{templates: 'static'}], presentation: [], selection: [], focus: [], document: []},
  pagination: {opaque: [{part: 'ui-pagination-list', templates: 'static'}], presentation: [], selection: [], focus: [], document: []},
  input: {opaque: [], presentation: [{part: 'input', attributes: ['aria-invalid', 'aria-describedby', 'disabled', 'readonly']}], selection: [{part: 'input'}], focus: [{part: 'input'}], document: []},
  textarea: {opaque: [], presentation: [{part: 'textarea', attributes: ['aria-invalid', 'aria-describedby', 'disabled', 'readonly']}], selection: [{part: 'textarea'}], focus: [{part: 'textarea'}], document: []},
  'password-input': {opaque: [], presentation: [{attributes: ['data-visible', 'data-empty']}, {part: 'input', attributes: ['type', 'aria-invalid', 'aria-describedby', 'disabled', 'readonly']}, {part: 'ui-password-input-toggle button', attributes: ['aria-pressed', 'aria-label']}], selection: [{part: 'input'}], focus: [{part: 'input'}], document: []},
  'otp-input': {opaque: [{part: 'ui-otp-input-slot', many: true}], presentation: [{attributes: ['data-empty', 'data-disabled', 'data-readonly', 'data-invalid']}, {part: 'ui-otp-input-separator', scope: 'ui-otp-input', attributes: ['aria-hidden', 'data-disabled']}, {part: 'ui-otp-input-control input', attributes: ['aria-invalid', 'aria-describedby', 'disabled', 'readonly']}], selection: [{part: 'ui-otp-input-control input'}], focus: [{part: 'ui-otp-input-control input'}], document: []},
  listbox: {opaque: [], presentation: [{attributes: ['aria-activedescendant', 'data-disabled', 'data-readonly']}, {part: 'ui-listbox-item', attributes: ['aria-selected', 'aria-disabled', 'tabindex', 'data-state']}], selection: [], focus: [{part: 'ui-listbox-item'}], document: [], rows: {part: 'ui-listbox-item', owner: 'ivm'}},
  select: {opaque: [{part: 'ui-select-value'}, {part: 'ui-select-value-icon', optional: true}, {part: 'ui-select-empty', optional: true}, {part: 'ui-select-item-text', optional: true, many: true}], presentation: [{attributes: ['aria-activedescendant', 'data-disabled', 'data-readonly']}, {part: 'ui-select-trigger button', attributes: ['aria-expanded', 'aria-controls', 'data-state']}, {part: 'ui-select-clear button', attributes: ['type', 'hidden', 'disabled', 'aria-disabled', 'data-disabled', 'data-empty']}, {part: 'ui-select-input input', attributes: ['type', 'value', 'role', 'autocomplete', 'autocapitalize', 'spellcheck', 'aria-controls', 'aria-expanded', 'aria-autocomplete', 'aria-activedescendant']}, {part: 'ui-select-empty', attributes: ['role', 'aria-live', 'aria-atomic', 'data-empty', 'data-loading']}, {part: 'ui-select-status', attributes: ['role', 'aria-live', 'aria-atomic', 'data-status']}, {part: 'ui-select-select-all', attributes: ['role', 'tabindex', 'aria-checked', 'aria-disabled', 'data-state', 'data-disabled', 'data-highlighted']}, {part: 'ui-select-value-icon', attributes: ['aria-hidden', 'data-mirror']}, {part: 'ui-select-arrow', attributes: ['data-side', 'style']}, {part: 'ui-select-scroll-up-arrow', attributes: ['aria-hidden', 'hidden', 'data-visible']}, {part: 'ui-select-scroll-down-arrow', attributes: ['aria-hidden', 'hidden', 'data-visible']}, {part: 'ui-select-item', attributes: ['aria-selected', 'aria-disabled', 'tabindex', 'data-state', 'data-has-icon']}], selection: [{part: 'ui-select-input input', optional: true}], focus: [{part: 'ui-select-trigger button'}], document: [{part: 'ui-select-content', portal: 'declared-container'}], rows: {part: 'ui-select-item', owner: 'ivm'}},
  progress: {opaque: [{part: 'ui-progress-value'}], presentation: [{attributes: ['aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext']}], selection: [], focus: [], document: []},
  meter: {opaque: [{part: 'ui-meter-value'}], presentation: [{attributes: ['aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext']}], selection: [], focus: [], document: []},
  button: {opaque: [], presentation: [{part: 'button, a[href]', attributes: ['type', 'tabindex', 'disabled', 'aria-disabled', 'aria-busy', 'data-disabled', 'data-pending']}], selection: [], focus: [{}], document: []},
  avatar: {opaque: [], presentation: [{attributes: ['data-loading-status']}, {part: 'img', attributes: ['data-loading-status', 'aria-hidden'], styles: ['position', 'width', 'height', 'opacity', 'pointer-events']}, {part: 'ui-avatar-fallback', attributes: ['data-loading-status', 'hidden']}], selection: [], focus: [], document: []},
  separator: {opaque: [], presentation: [{attributes: ['aria-orientation', 'data-orientation']}], selection: [], focus: [], document: []},
  toolbar: {opaque: [], presentation: [{attributes: ['aria-orientation', 'data-orientation']}, {part: 'ui-toolbar-button button, ui-toolbar-button a[href]', attributes: ['type', ...toolbarAttributes]}, {part: 'ui-toolbar-input input, ui-toolbar-input textarea', attributes: toolbarAttributes}, {part: 'ui-toolbar-link a[href], ui-toolbar-group', attributes: toolbarAttributes}, {part: 'ui-toolbar-separator', attributes: ['aria-orientation', 'data-orientation']}], selection: [], focus: [{}], document: []},
  'scroll-area': {opaque: [], presentation: [{attributes: scrollAttributes, styles: ['position', ...scrollProgressStyles, '--scroll-area-corner-width', '--scroll-area-corner-height']}, {part: 'ui-scroll-area-viewport', attributes: ['tabindex', ...scrollAttributes], styles: ['overflow', 'overflow-x', 'overflow-y', 'scrollbar-width']}, {part: 'ui-scroll-area-content', attributes: scrollAttributes, styles: ['min-width', ...scrollProgressStyles]}, {part: 'ui-scroll-area-scrollbar', attributes: ['aria-hidden', 'data-orientation', 'data-visible', 'data-dragging', ...scrollAttributes], styles: ['position', 'touch-action', 'user-select', '-webkit-user-select', 'top', 'bottom', 'inset-inline-end', 'inset-inline-start', 'display', 'pointer-events', '--scroll-area-thumb-width', '--scroll-area-thumb-height', '--scroll-area-thumb-offset']}, {part: 'ui-scroll-area-thumb', attributes: ['data-orientation', 'data-dragging'], styles: ['height', 'width', 'transform', 'display']}, {part: 'ui-scroll-area-corner', attributes: ['aria-hidden'], styles: ['position', 'bottom', 'inset-inline-end', 'width', 'height', 'display']}, {part: 'ui-scroll-area-scroll-to-end button', attributes: ['type', 'data-visible', 'inert']}], selection: [], focus: [{}], document: []},
};

const interactiveParts = {
  button: [], avatar: [], separator: [], toolbar: [], 'scroll-area': ['ui-scroll-area-scroll-to-end button'],
  checkbox: [], 'checkbox-group': ['ui-checkbox'], switch: [], toggle: ['button'], 'toggle-group': ['ui-toggle button'], stepper: ['ui-stepper-trigger button', 'ui-stepper-previous button', 'ui-stepper-next button'], 'radio-group': ['ui-radio'], 'segmented-control': ['ui-segmented-control-item'], tabs: ['ui-tabs-tab button'], accordion: ['ui-accordion-trigger button'], collapsible: ['ui-collapsible-trigger button'], 'number-input': ['ui-number-input-control input', 'ui-number-input-increment button', 'ui-number-input-decrement button'], slider: ['ui-slider-thumb input'], rating: ['ui-rating-radio'], pagination: ['ui-pagination-link button', 'ui-pagination-previous button', 'ui-pagination-next button', 'ui-pagination-first button', 'ui-pagination-last button'], input: ['input'], textarea: ['textarea'], 'password-input': ['input', 'ui-password-input-toggle button'], 'otp-input': ['ui-otp-input-control input'], listbox: ['ui-listbox-item'], select: ['ui-select-trigger button', 'ui-select-clear button', 'ui-select-input input', 'ui-select-select-all', 'ui-select-item'], progress: [], meter: [],
};

const partAttributes = {
  'checkbox-group': {'ui-checkbox': {value: scalar('string'), disabled: scalar('boolean'), parent: scalar('boolean')}},
  'toggle-group': {'ui-toggle': {value: scalar('string'), disabled: scalar('boolean'), 'focusable-when-disabled': scalar('boolean')}, 'ui-toggle-icon': {mirror: scalar('boolean')}},
  stepper: {'ui-stepper-item': {value: scalar('string'), disabled: scalar('boolean'), completed: scalar('boolean')}, 'ui-stepper-panel': {value: scalar('string'), 'keep-mounted': scalar('boolean')}},
  'radio-group': {'ui-radio': {value: scalar('string'), disabled: scalar('boolean')}},
  'segmented-control': {'ui-segmented-control-item': {value: scalar('string'), disabled: scalar('boolean')}},
  tabs: {'ui-tabs-tab': {value: scalar('string'), disabled: scalar('boolean')}, 'ui-tabs-panel': {value: scalar('string')}, 'ui-tabs-tab-icon': {mirror: scalar('boolean')}},
  accordion: {'ui-accordion-item': {value: scalar('string'), disabled: scalar('boolean')}, 'ui-accordion-trigger': {disabled: scalar('boolean')}},
  slider: {'ui-slider-thumb': {index: scalar('number')}},
  rating: {'ui-rating-item': {index: scalar('number')}, 'ui-rating-radio': {value: scalar('number')}},
  pagination: {'ui-pagination-link': {page: scalar('number')}},
  'otp-input': {'ui-otp-input-slot': {index: scalar('number')}},
  listbox: {'ui-listbox-item': {value: scalar('string'), label: scalar('string'), disabled: scalar('boolean'), index: scalar('number')}, 'ui-listbox-item-icon': {mirror: scalar('boolean')}},
  select: {'ui-select-item': {value: scalar('string'), label: scalar('string'), disabled: scalar('boolean'), index: scalar('number')}, 'ui-select-item-icon': {mirror: scalar('boolean')}, 'ui-select-trigger': {disabled: scalar('boolean')}},
};

for (const [family, profile] of Object.entries(profiles)) {
  const profileDom = dom[family];
  profileDom.scroll = family === 'scroll-area' ? [{part: 'ui-scroll-area-viewport'}] : [];
  profile.partAttributes ??= partAttributes[family] ?? {};
  for (const target of profileDom.presentation) if (target.part && profile.state) {
    target.attributes = [...new Set(['data-slot', 'id', 'role', ...target.attributes])];
  }
  if (family === 'toggle') {
    profile.partAttributes = {'ui-toggle-icon': {mirror: scalar('boolean')}};
    profileDom.presentation.push({part: 'ui-toggle-icon', scope: 'ui-toggle', attributes: ['id','data-slot','aria-hidden','data-mirror']});
    profileDom.presentation.find(target => target.part === 'button').attributes.push('data-has-icon');
  }
  if (family === 'listbox') profileDom.presentation.push(
    ...collectionGroupParts('ui-listbox'),
    itemIconPresentation('ui-listbox'),
  );
  if (family === 'tabs') profileDom.presentation.push(
    {part: 'ui-tabs-indicator', scope: profile.tag, attributes: ['data-slot', 'id', 'data-orientation', 'style']},
    {part: 'ui-tabs-tab-icon', scope: profile.tag, attributes: ['data-slot', 'id', 'aria-hidden', 'data-mirror']},
  );
  if (family === 'select') profileDom.presentation.push(
    {
      part: 'ui-select-content',
      attributes: ['data-slot', 'id', 'role', 'hidden', 'tabindex', 'data-open', 'data-closed', 'data-trigger', 'popover', 'style', 'data-side', 'data-align', 'data-starting-style', 'data-ending-style', 'inert', 'aria-labelledby', 'aria-describedby', 'aria-modal', 'data-presentation', 'data-modality'],
    },
    {
      part: 'ui-select-list', scope: profile.tag,
      attributes: ['data-slot', 'id', 'role', 'aria-multiselectable', 'aria-labelledby', 'aria-label', 'aria-busy'],
    },
    ...collectionGroupParts('ui-select'),
    itemIconPresentation('ui-select'),
  );
  profileDom.presentation = [
    {writes: ['sdk-control-state'], attributes: ['data-package-ready', 'data-slot', 'role', 'data-disabled', 'data-readonly', 'data-focused', 'data-empty', 'data-invalid', 'aria-activedescendant', 'aria-labelledby', 'aria-describedby', ...(profile.state ? [profile.state.property] : []), ...Object.keys(profile.static)]},
    ...profileDom.presentation.map(target => ({...target, writes: ['sdk-control-part-state']})),
  ];
  profileDom.focus = profileDom.focus.length ? [{}] : [];
  profileDom.document = ['ui-sdk-shared-styles'];
  if (family === 'number-input') profile.forbiddenParts = ['ui-number-input-scrub-area', 'ui-number-input-scrub-area-cursor'];
  profile.interactiveParts = interactiveParts[family];
  profile.dom = profileDom;
}

function freeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) freeze(child);
  return Object.freeze(value);
}

const inputGroup = {
  tag: 'ui-input-group', entry: '@ui-sdk/web/input', state: null, static: {}, interactiveParts: ['ui-input-clear > button'],
  requiredParts: ['ui-input > input, ui-textarea > textarea'],
  dom: {opaque: [], selection: [], scroll: [], focus: [{}], document: ['ui-sdk-shared-styles'], presentation: [
    {writes: ['sdk-control-state'], attributes: ['data-package-ready','data-slot','data-filled','data-disabled','data-readonly']},
    {part: 'ui-input-clear > button', scope: 'ui-input-group', writes: ['sdk-clear-button'], attributes: ['id','data-slot','type','hidden','data-filled','data-disabled','data-readonly']},
  ]},
};
const preferences = {
  tag: 'ui-preferences', entry: '@ui-sdk/web/preferences', state: null, static: {}, events: [], interactiveParts: [],
  dom: {opaque: [], presentation: [{writes: ['sdk-control-state'], attributes: ['data-package-ready'], styles: ['display']}], focus: [], selection: [], scroll: [], document: []},
};

export const controlProfiles = freeze({...profiles, preferences, 'file-input':fileInputProfile, waterfall:waterfallProfile, 'image-cropper':imageCropperProfile, ...notificationProfiles, 'row-toast':rowToastProfile, 'input-group':inputGroup, 'color-picker':colorPickerProfile, tree:treeProfile, 'navigation-menu':navigationMenuProfile, ...overlayProfiles, ...temporalProfiles, ...fieldProfiles, 'date-picker': datePickerProfile, timeline:timelineProfile, label:labelProfile, carousel:carouselProfile, resizable:resizableProfile, autocomplete:autocompleteProfile, menu:menuProfile, menubar:menubarProfile, command:commandProfile, 'field-group':fieldGroupProfile, 'field-set':fieldSetProfile});
export const controlProfilesJSON = JSON.stringify(controlProfiles);
