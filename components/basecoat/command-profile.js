import {mountInteraction} from '../interaction-adapter.js';
import {bindCommands, clickCommand, plainCommandButton} from '../action-binding.js';
import {nativeCommandSelectors, selectors} from './selectors.js';

const componentRoots = ['dialog', '[role=menu]', '[role=listbox]', '[data-live]', ...Object.values(nativeCommandSelectors), ...Object.values(selectors)].join(',');
function contentButtons(region) {
  return clickCommand((root, source) => {
    if (!root.contains(source) || !plainCommandButton(source) || !region(root, source)?.contains(source)) return false;
    for (let node = source.parentElement; node !== root; node = node.parentElement) {
      if (node.localName.includes('-') || node.matches(componentRoots)) return false;
    }
    return true;
  });
}

export const menuCommand = {
  event: 'click',
  owns(root, source) {
    const menu = source.closest('[role=menu]');
    const owner = source.closest('.context-menu,.dropdown-menu,.menubar');
    if (owner !== root || !menu) return false;
    return source.matches(':is(button,div):is([role=menuitem],[role=menuitemcheckbox],[role=menuitemradio])') &&
      (root.matches('.menubar') ? menu.matches('[data-popover]') && menu.parentElement?.parentElement === root :
       root.matches('.context-menu') ? menu.parentElement === root : menu.closest('[data-popover]')?.parentElement === root);
  },
  activated(source, event) {
    return event.button === 0 && event.target.closest?.('[role^=menuitem]') === source &&
      !source.closest(':disabled,[disabled],[aria-disabled=true],[hidden],[inert],[aria-hidden=true]');
  },
};

const dialogAction = contentButtons(root => root);

export const commandProfiles = Object.freeze({
  'dropdown-menu': menuCommand, 'context-menu': menuCommand, menubar: menuCommand,
  button: clickCommand((root, source) => root === source && plainCommandButton(source)),
  'button-group': clickCommand((root, source) => source.parentElement === root && plainCommandButton(source)),
  command: clickCommand((root, source) => source.matches('div[role=option],button[role=option],div[role=menuitem],button[role=menuitem]') &&
    source.closest('.command') === root && source.closest('[role=listbox],[role=menu]') === root.querySelector('[role=listbox],[role=menu]')),
  tabs: contentButtons((root, source) => {
    const panel = source.closest('[role=tabpanel]');
    const list = [...root.querySelectorAll('[role=tablist]')].find(list => list.closest('.tabs') === root);
    if (!panel?.id || !list) return null;
    const controlsPanel = [...list.querySelectorAll('[role=tab]')].some(tab =>
      tab.closest('[role=tablist]') === list && tab.getAttribute('aria-controls') === panel.id);
    return controlsPanel ? panel : null;
  }),
  popover: contentButtons(root => root.querySelector(':scope > [data-popover]')),
  accordion: contentButtons((root, source) => {
    const panel = source.closest('details');
    return panel?.parentElement === root && !source.closest('summary') ? panel : null;
  }),
  drawer: contentButtons(root => root.firstElementChild),
  dialog: dialogAction, 'alert-dialog': dialogAction,
});

export function commandBinding(screen, control, commands) {
  return scope => bindCommands(screen, scope, commands, commandProfiles[control]);
}

export function mountNativeCommand(screen, {signal}, id, control, commands) {
  return mountInteraction(screen, signal, id, scope => {
    if (scope.root.localName === 'dialog') {
      scope.onDispose(() => { if (scope.root.open) scope.root.close(); });
    }
    bindCommands(screen, scope, commands, commandProfiles[control]);
  });
}
