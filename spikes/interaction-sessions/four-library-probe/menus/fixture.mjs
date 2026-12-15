import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { here, packageScreen } from '../prepare.mjs';

const sdk = createRequire(new URL('../../../../components/ui-sdk/package.json', import.meta.url));
const choices = [['all', 'All places'], ['saved', 'Saved places']];
const basecoat =
  `<div id="candidate" class="dropdown-menu"><button type="button" aria-expanded="false">Options</button><div data-popover aria-hidden="true"><div role="menu" tabindex="-1"><button role="menuitem" id="favorite-action">Toggle favorite</button><div role="group" aria-label="Collection">${
    choices.map(([value, label]) =>
      `<button role="menuitemradio" data-value="${value}">${label}</button>`
    ).join('')
  }</div></div></div></div>`;
const vercel =
  `<ui-menu id="candidate"><ui-menu-trigger><button type="button">Options</button></ui-menu-trigger><ui-menu-content hidden><ui-menu-item id="favorite-action" value="toggle-saved">Toggle favorite</ui-menu-item><ui-menu-radio-group name="collection" aria-label="Collection">${
    choices.map(([value, label]) => `<ui-menu-radio-item value="${value}">${label}</ui-menu-radio-item>`)
      .join('')
  }</ui-menu-radio-group></ui-menu-content></ui-menu>`;
const machine = {field: 'saved', initial: 'false', states: {
  false: {on: {'command-toggle-saved': 'true'}},
  true: {on: {'command-toggle-saved': 'false'}},
}};
const action = `<div id="menu-save" data-live="hotel" data-filter="id=eq.casa-brisa" data-machine='${JSON.stringify(machine)}'></div>`;

export function prepareMenu(name, dir) {
  return packageScreen(dir, {
    name,
    field: 'collection',
    widget: action + (name === 'basecoat' ? basecoat : vercel),
    host: './menus/host.js',
    alias: { 'menu-adapter': resolve(here, 'menus', name + '.js') },
    imports: name === 'basecoat'
      ? ['basecoat-css/basecoat', 'basecoat-css/dropdown-menu']
      : [sdk.resolve('@ui-sdk/web/menu')],
  });
}
