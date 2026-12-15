import {clickCommand, plainCommandButton} from '../../action-binding.js';

export const buttonCommand = {
  event: 'action',
  owns: (root, source) => root === source && root.localName === 'ui-button' &&
    root.querySelectorAll(':scope > button').length === 1 && !root.querySelector(':scope > button:is([type=submit],[type=reset])'),
  activated: (source, event) => event.target === source && !source.closest('[disabled],[aria-disabled=true],[hidden],[inert]'),
};

function itemAction(owner, part) {
  return {
    event: 'action',
    eventTarget: root => root,
    sourceByValue: (root, value) => [...root.querySelectorAll(part)].find(item =>
      item.closest(owner) === root && item.getAttribute('value') === value),
    owns: (root, item) => item.matches(part + '[value]') && item.closest(owner) === root &&
      [...root.querySelectorAll(part + '[value]')].filter(other =>
        other.closest(owner) === root && other.getAttribute('value') === item.getAttribute('value')).length === 1,
    activated: (item, event, root) => event.target === root && event.detail?.value === item.getAttribute('value') &&
      !item.matches('[disabled]:not([disabled="false"]),[aria-disabled=true]'),
  };
}

export const menuCommand = itemAction('ui-menu', ':is(ui-menu-content,ui-menu-sub-content,ui-menu-group) > ui-menu-item');
const toolbar = clickCommand((root, source) => plainCommandButton(source) &&
  source.parentElement?.localName === 'ui-toolbar-button' && source.closest('ui-toolbar') === root);
const fieldGroup = clickCommand((root, source) => plainCommandButton(source) && source.parentElement === root);
const fieldSet = clickCommand((root, source) => plainCommandButton(source) &&
  source.parentElement?.localName === 'fieldset' && source.parentElement.parentElement === root);
function closeAction(tag) {
  return {
    event: 'action',
    sourceByValue(root, value) {
      const matches = [...root.querySelectorAll(tag + '-close[value]')].filter(part =>
        part.closest(tag) === root && part.getAttribute('value') === value);
      return matches.length === 1 ? matches[0] : undefined;
    },
    owns: (root, part) => part.localName === tag + '-close' && part.hasAttribute('action') && part.closest(tag) === root &&
      part.children.length === 1 && part.firstElementChild.matches('button:not([type=reset],[type=submit])'),
    activated: (source, event) => event.target === source && !source.closest('[disabled],[aria-disabled=true]'),
  };
}
export const commandProfiles = Object.freeze({
  button: buttonCommand, menu: menuCommand, toolbar,
  'field-group': fieldGroup, 'field-set': fieldSet,
  command: {
    ...itemAction('ui-command', ':is(ui-command-list,ui-command-group) > ui-command-item'),
    shortcut(root, item) {
      if (item.matches('[disabled]:not([disabled="false"]),[aria-disabled=true],[data-pending]')) return false;
      if (!item.checkVisibility({visibilityProperty:true}) && !(root.query && item.closest('[hidden]'))) return false;
      root.api.run(item.getAttribute('value'));
      return true;
    },
  },
  drawer: closeAction('ui-drawer'), dialog: closeAction('ui-dialog'), 'alert-dialog': closeAction('ui-alert-dialog'),
});
