import {createOverlays} from '@ui-sdk/core/overlays';
import {createToaster} from '@ui-sdk/web/toast';
import {bindNotifications} from '../../interaction-adapter.js';

export function mountNotifications(screen, {root, signal, onDispose}) {
  const overlays = createOverlays();
  const toaster = createToaster({overlays});
  const hosted = root.localName === 'ui-overlay-host';
  const property = hosted ? 'overlays' : 'toaster';
  const owned = hosted ? overlays : toaster;
  const attach = value => {
    root[property] = value;
    if (hosted && root.isConnected) root.connectedCallback();
  };
  onDispose(() => {
    if (root[property] === owned) attach(undefined);
    for (const entry of overlays.entries()) overlays.unmount(entry.id);
    toaster.dismiss();
  });
  attach(owned);
  bindNotifications(screen, root, signal, options => toaster({...options, cancel:{label:'Dismiss'}}));
}
