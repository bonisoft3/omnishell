export const nativeCommandSelectors = Object.freeze({
  button: 'button.btn',
  'button-group': '.button-group',
  dialog: 'dialog.dialog',
  'alert-dialog': 'dialog.alert-dialog',
});

export const selectors = Object.freeze({
  toast: 'ol.toaster,ol#toaster',
  chart: '.chart:has(> canvas[data-chart-data])',
  sidebar: '.sidebar',
  'code-block': '.code-block:has(button[data-copy])',
  'context-menu': '.context-menu',
  menubar: '.menubar',
  'navigation-menu': '.navigation-menu',
  drawer: 'dialog.drawer,dialog.sheet',
  'carousel': '.carousel',
  'resizable': '.resizable',
  'command': '.command',
  'select': 'div.select',
  accordion: '.accordion',
  combobox: '.combobox',
  'date-picker': '.date-picker',
  'dropdown-menu': '.dropdown-menu',
  popover: '.popover',
  'input-otp': '.input-otp',
  range: 'input[type="range"]',
  tabs: '.tabs',
});
