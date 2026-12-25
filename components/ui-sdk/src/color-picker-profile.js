const tag = 'ui-color-picker';
const flags = ['data-disabled', 'data-readonly', 'data-required', 'data-out-of-gamut'];
const channel = {type: 'enum', values: ['hue', 'saturation', 'brightness', 'alpha', 'red', 'green', 'blue']};
const orientation = {type: 'enum', values: ['horizontal', 'vertical']};
const part = (selector, attributes, styles = []) => ({
  part: selector, scope: tag, writes: ['sdk-color-presentation'],
  attributes: ['id', 'data-slot', 'role', ...flags, ...attributes], styles,
});
const thumb = ['tabindex', 'aria-label', 'aria-disabled', 'aria-readonly', 'aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext'];
export const colorPickerProfile = {
  tag, entry: '@ui-sdk/web/color-picker',
  state: {property: 'value', event: 'valuechange', codec: 'string'},
  static: {disabled: {type: 'boolean'}, 'read-only': {type: 'boolean'}, format: {type: 'enum', values: ['hex']}},
  partAttributes: {'ui-color-picker-slider': {channel, orientation}, 'ui-color-picker-channel-input': {channel}, 'ui-color-picker-swatch-item': {value: {type: 'color-hex'}}},
  interactiveParts: ['ui-color-picker-input > input', 'ui-color-picker-channel-input > input', 'ui-color-picker-swatch-item'],
  dom: {
    opaque: [], focus: [{}], scroll: [], selection: [{part: 'ui-color-picker-input > input'}], document: ['ui-sdk-shared-styles'],
    presentation: [
      {writes: ['sdk-control-state'], attributes: ['id','role','data-slot','data-package-ready','disabled','read-only','format',...flags], styles: ['--color-picker-color']},
      part('ui-color-picker-area', [], ['position','touch-action','--color-area-background']),
      part('ui-color-picker-area-canvas', ['width','height']),
      part('ui-color-picker-area-thumb', [...thumb,'aria-roledescription','data-area-thumb'], ['position','inset-inline-start','top','--area-x','--area-y']),
      part('ui-color-picker-slider', ['data-orientation','data-channel'], ['position','touch-action','--color-slider-background']),
      part('ui-color-picker-slider-thumb', [...thumb,'aria-orientation','data-orientation','data-channel'], ['position','bottom','inset-inline-start','--color-slider-thumb-position']),
      part('ui-color-picker-input > input, ui-color-picker-channel-input > input', ['value','type','autocomplete','autocorrect','autocapitalize','spellcheck','disabled','readonly','min','max','step','inputmode','aria-label','data-channel']),
      part('ui-color-picker-swatch', ['aria-label'], ['--color-picker-color']),
      part('ui-color-picker-swatches', ['data-orientation']),
      part('ui-color-picker-swatch-item', ['tabindex','aria-label','aria-checked','data-selected','data-disabled'], ['--color-picker-swatch']),
    ],
  },
};
