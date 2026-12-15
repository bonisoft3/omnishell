import { replayEarlyGestures } from '../../../interpreter/early-replay.js';
import { interpretScreen } from '../../../interpreter/screen.js';
import {statelyRows,controllers} from './controller.js';
import { fixtureStore, route, outputManifest } from '../../react-aria-interaction/fixture.js';
const store = fixtureStore();
const mount = document.querySelector('.shell-screen[data-served]');
const screen = mount.querySelector('.screen');
const roots = [...screen.querySelectorAll('[data-presentation-leaf]')];
const handle = await interpretScreen(mount, location.href, route, store, {}, { routes: [route], served: { screen, cas: document.querySelector('meta[name="pronto-cas"]').content }, rowPresentation: statelyRows(), presentationOutputs: outputManifest });
await replayEarlyGestures(document, () => handle.settle());
window.spike = {
 controllers, store, handle, retainedHosts: roots.every((node, i) => node === screen.querySelectorAll('[data-presentation-leaf]')[i]),
 update: async (id, changes) => { Object.assign(store.rows.find(row => row.id === id), changes); await store.wake(); await handle.settle(); },
 remove: async id => { store.rows.splice(store.rows.findIndex(row => row.id === id), 1); await store.wake(); await handle.settle(); },
};
