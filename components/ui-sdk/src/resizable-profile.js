const scalar = type => ({type});
const choice = values => ({type: 'enum', values});
const tag = 'ui-resizable';
const part = (selector, attributes, styles = []) => ({part: selector, scope: tag, writes: ['sdk-resizable-presentation'], attributes: ['data-slot', ...attributes], styles});

export const resizableProfile = Object.freeze({
  tag, entry: '@ui-sdk/web/resizable', controllerFactory: 'createResizableController',
  state: {property: 'layout', event: 'layoutchange', commit: 'layoutcommit', codec: 'finite-number-array'},
  readiness: {kind: 'sdk-panel-count-bound-v1', observer: 'subscribePanelCount'},
  static: {orientation: choice(['horizontal', 'vertical']), disabled: scalar('boolean'), step: scalar('number'), 'large-step': scalar('number')},
  forbiddenRootAttributes: ['auto-save-id', 'default-layout', 'debug', 'as-child', 'controller', 'storage'],
  lifecycle: [{phase: 'dispose', property: 'disabled', value: true}],
  forbiddenParts: ['ui-resizable-panel[as-child], ui-resizable-handle[as-child], ui-resizable-panel[for], ui-resizable-handle[for]'],
  partAttributes: {
    'ui-resizable-panel': {'default-size': scalar('number'), 'min-size': scalar('number'), 'max-size': scalar('number'), collapsible: scalar('boolean'), 'collapsed-size': scalar('number')},
    'ui-resizable-handle': {disabled: scalar('boolean')},
  },
  interactiveParts: ['ui-resizable-handle'],
  limitations: Object.freeze([
    'layout admission requires exact engine setter readback and one value per static panel',
    'panels and handles must be static alternating direct children, with at least two panels',
    'numeric panel sizes only until scalar-or-css-length part values are modeled',
    'auto-save-id, storage, controllers, external parts, and as-child are not admitted',
    'layout change and commit callbacks are not admitted',
  ]),
  dom: {
    opaque: [],
    presentation: [
      {writes: ['sdk-control-state'], attributes: ['data-package-ready', 'data-slot', 'inert', 'layout', 'data-orientation', 'data-disabled', 'data-dragging', 'orientation', 'disabled', 'step', 'large-step'], styles: ['display', 'flex-direction']},
      part('ui-resizable-panel', ['id', 'data-orientation', 'data-collapsed', 'inert'], ['flex', 'flex-grow', 'flex-shrink', 'flex-basis', 'min-width', 'min-height', '--resizable-panel-size']),
      part('ui-resizable-handle', ['id', 'role', 'tabindex', 'aria-disabled', 'aria-orientation', 'aria-controls', 'aria-valuenow', 'aria-valuemin', 'aria-valuemax', 'data-orientation', 'data-disabled', 'data-dragging', 'data-hovering'], ['flex', 'flex-grow', 'flex-shrink', 'flex-basis', 'touch-action', 'user-select']),
    ],
    selection: [], scroll: [], focus: [{restore: 'previous-connected'}],
    document: ['ui-sdk-shared-styles', 'ui-sdk-resizable-cursor'],
  },
});
