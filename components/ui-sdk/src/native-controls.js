export const localControls = Object.freeze([
  'date-picker', 'field-input', 'checkbox', 'checkbox-group', 'switch', 'toggle', 'toggle-group', 'stepper', 'input', 'textarea', 'password-input', 'otp-input',
  'radio-group', 'segmented-control', 'tabs', 'accordion', 'collapsible', 'number-input',
  'dialog', 'alert-dialog', 'popover', 'tooltip', 'hover-card', 'drawer', 'autocomplete', 'carousel', 'resizable',
  'color-picker', 'tree', 'slider', 'rating', 'pagination', 'listbox', 'select', 'progress', 'meter', 'row-toast',
]);

export const repeatedFormControls = Object.freeze([
  'date-picker', 'select', 'password-input', 'otp-input', 'slider', 'input', 'textarea',
]);

// Choices a row holds: fields of its form, or reported to a handler that writes them.
export const repeatedChoices = Object.freeze(['radio-group', 'checkbox', 'switch', 'tabs']);

// Overlays whose open state a row holds, through data-bind-open.
export const repeatedOverlays = Object.freeze(['dialog', 'alert-dialog', 'popover', 'drawer']);

// Everything whose open state a row must hold.
export const rowOpened = Object.freeze([...repeatedOverlays, 'row-toast']);

export const repeatedControls = Object.freeze([
  ...repeatedFormControls,
  ...repeatedChoices,
  ...rowOpened,
  'tooltip',
]);
