export const candidates = {
  lion: {
    imports: ['./lion.js', '@lion/ui/define/lion-option.js'],
    row:
      '<lion-option choicevalue="&quot;{id}&quot;" data-place="{id}" data-text="{label}"></lion-option>',
    markup: (attributes, rows) =>
      `<destination-combobox id="candidate" label="Destination" ${attributes}>${rows}</destination-combobox>`,
  },
  spectrum: {
    imports: [
      '@spectrum-web-components/combobox/sp-combobox.js',
      '@spectrum-web-components/menu/sp-menu-item.js',
    ],
    row: '<sp-menu-item value="{id}" data-place="{id}" data-text="{label}"></sp-menu-item>',
    markup: (attributes, rows) =>
      `<sp-combobox id="candidate" label="Destination" autocomplete="list" ${attributes}>${rows}</sp-combobox>`,
  },
  elix: {
    imports: ['elix/define/FilterComboBox.js'],
    row: '<div value="{id}" data-place="{id}" data-text="{label}"></div>',
    markup: (attributes, rows) =>
      `<elix-filter-combo-box id="candidate" aria-label="Destination" ${attributes}>${rows}</elix-filter-combo-box>`,
  },
  basecoat: {
    imports: ['basecoat-css/basecoat', 'basecoat-css/combobox'],
    row:
      '<div role="option" aria-disabled="{disabled}" data-value="{id}" data-place="{id}" data-text="{label}"></div>',
    markup: (attributes, rows) =>
      `<div id="candidate" class="combobox"><input aria-label="Destination" role="combobox" aria-expanded="false" aria-controls="options"><div data-popover aria-hidden="true"><div id="options" role="listbox" ${attributes}>${rows}</div></div><input type="hidden"></div>`,
  },
};
