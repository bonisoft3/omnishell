const tag = 'ui-file-input';
export const fileInputProfile = {
  tag, entry: '@ui-sdk/web/file-input', controllerFactory: 'createFileInputController', state: null,
  static: {accept: {type:'string'}, name: {type:'string'}, required: {type:'boolean'}, capture: {type:'enum', values:['user','environment']}, multiple: {type:'boolean'}, disabled: {type:'boolean'},
    'min-size': {type:'number'}, 'max-size': {type:'number'}, 'max-files': {type:'number'}},
  lifecycle: [{reset:'file-intake'}], interactiveParts: ['ui-file-input-trigger > button'],
  dom: {opaque: [{templates:'static'}], presentation: [{writes:['sdk-control-state'], attributes:['data-package-ready']}],
    focus: [{}], selection: [], scroll: [], document: ['ui-sdk-shared-styles','ui-sdk-live-announcer']},
};

export function validateFilePicker(root, authored) {
  if (root.closest('form') || root.matches('[form],[directory]')) throw Error('File input is transient. Use a declared form upload to submit file bytes.');
  if (root.querySelector('ui-file-input,[paste-target],[target],[as-child],[for]')) throw Error('File input requires local parts and a local drop zone');
  if (!authored) return;
  const trigger = root.querySelectorAll('ui-file-input-trigger');
  if (trigger.length !== 1 || trigger[0].children.length !== 1 || trigger[0].firstElementChild.localName !== 'button') throw Error('File input needs one native browse button inside its trigger');
  if (root.querySelectorAll('ui-file-input-list').length > 1 || root.querySelectorAll('ui-file-input-dropzone').length > 1) throw Error('File input supports one local list and one drop zone');
  const templates = [...root.querySelectorAll('template')];
  for (const template of templates) {
    if (templates.length !== 1 || template.parentElement.localName !== 'ui-file-input-list' || template.content.children.length !== 1 ||
        template.content.firstElementChild.localName !== 'ui-file-input-item' || template.content.querySelector('[id],template')) throw Error('File list needs a single item template');
  }
  const descendants = [...root.querySelectorAll('*'), ...templates.flatMap(template => [...template.content.querySelectorAll('*')])];
  const presentation = 'span,p,strong,em,small,div,svg,path,line,circle,polyline,rect,g,title';
  for (const node of descendants) {
    if (!node.matches(presentation + ',button,template,ui-file-input-trigger,ui-file-input-dropzone,ui-file-input-list,ui-file-input-item,ui-file-input-item-remove') ||
        node.matches('button:not(ui-file-input-trigger > button,ui-file-input-item-remove > button),[contenteditable],[command],[commandfor],[popovertarget],[form],[name]') ||
        [...node.attributes].some(attr => attr.name.startsWith('on') || attr.name.startsWith('data-') && !['data-file','data-slot','data-host-dom','data-ui-sdk-part-generated'].includes(attr.name))) {
      throw Error('File input parts must be local picker controls or static presentation');
    }
    if (node.hasAttribute('data-file') && !['name','size','type','path'].includes(node.getAttribute('data-file'))) throw Error('Unsupported file metadata slot');
    if (node.localName === 'ui-file-input-item' && !templates.some(template => template.content.firstElementChild === node)) throw Error('File items belong inside the list template');
  }
}
