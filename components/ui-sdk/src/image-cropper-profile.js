const tag = 'ui-image-cropper';
const choice = values => ({type:'enum', values});
const size = {type:'number'};
const positions = ['n','ne','e','se','s','sw','w','nw'];
export const imageCropperProfile = {
  tag, entry:'@ui-sdk/web/image-cropper', controllerFactory: 'createImageCropperController', state:null,
  static:{src:{type:'string'}, mode:choice(['box','frame']), shape:choice(['rectangle','circle']),
    'aspect-ratio':size, 'max-zoom':size, 'min-width':size, 'min-height':size, disabled:{type:'boolean'}},
  interactiveParts:['ui-image-cropper-rotate > button','ui-image-cropper-flip > button'],
  partAttributes:{'ui-image-cropper-handle':{position:choice(positions)},'ui-image-cropper-flip':{direction:choice(['horizontal','vertical'])}},
  lifecycle:[{reset:'crop-transient'}],
  dom:{opaque:[{}], presentation:[{writes:['sdk-control-state'], attributes:['data-package-ready']}],
    selection:[], scroll:[], focus:[{}], document:['ui-sdk-shared-styles']},
};
export function validateCropper(root) {
  if (root.closest('form') || root.querySelector('form,template,[data-live],[for],[as-child],[command],[commandfor],[popovertarget]')) throw Error('Image cropper needs static local parts');
  const viewport = root.querySelectorAll(':scope > ui-image-cropper-viewport');
  if (viewport.length !== 1 || viewport[0].querySelectorAll(':scope > ui-image-cropper-image > img[alt]').length !== 1 ||
      viewport[0].querySelectorAll(':scope > ui-image-cropper-selection').length !== 1) throw Error('Image cropper needs one viewport, labeled image and selection');
  const parts = {
    'ui-image-cropper-viewport': tag,
    'ui-image-cropper-image':'ui-image-cropper-viewport', 'ui-image-cropper-selection':'ui-image-cropper-viewport',
    'ui-image-cropper-grid':'ui-image-cropper-selection', 'ui-image-cropper-handle':'ui-image-cropper-viewport',
    'ui-image-cropper-zoom':tag, 'ui-image-cropper-rotate':tag, 'ui-image-cropper-flip':tag,
    img:'ui-image-cropper-image', input:'ui-image-cropper-zoom', button:'ui-image-cropper-rotate,ui-image-cropper-flip',
  };
  for (const node of root.querySelectorAll('*')) {
    if (!Object.hasOwn(parts,node.localName) || !node.parentElement.matches(parts[node.localName]) ||
        node.matches('img[src],img[srcset],input:not([type=range]),button[type=submit],[form],[name]')) throw Error('Unsupported image cropper part or external target: ' + node.localName);
  }
}
