export const localControls = Object.freeze([
  'date-picker', 'field-input', 'checkbox', 'checkbox-group', 'switch', 'toggle', 'toggle-group', 'stepper', 'input', 'textarea', 'password-input', 'otp-input',
  'radio-group', 'segmented-control', 'tabs', 'accordion', 'collapsible', 'number-input',
  'dialog', 'alert-dialog', 'popover', 'tooltip', 'hover-card', 'drawer', 'autocomplete', 'carousel', 'resizable',
  'color-picker', 'tree', 'slider', 'rating', 'pagination', 'listbox', 'select', 'progress', 'meter',
]);

export const repeatedFormControls = Object.freeze([
  'date-picker', 'select', 'password-input', 'otp-input', 'slider', 'input', 'textarea',
]);

export const repeatedControls = Object.freeze([
  ...repeatedFormControls,
  'tooltip',
]);
