import { replayEarlyGestures } from '../../interpreter/early-replay.js';
import { interpretScreen } from '../../interpreter/screen.js';
import { reactAriaRows } from './adapter.jsx';
import { fixtureStore, route, outputManifest } from './fixture.js';
await new Promise(resolve => { window.beginHydration = resolve; });
const store = fixtureStore();
window.admissionProbe = { store };
if(window.newAdmission)Object.assign(store.rows[0],window.newAdmission);
const mount = document.querySelector('.shell-screen[data-served]');
const screen = mount.querySelector('.screen');
const roots = [...screen.querySelectorAll('[data-presentation-leaf]')];
const handle = await interpretScreen(mount, location.href, route, store, {}, { routes: [route], served: { screen, cas: document.querySelector('meta[name="pronto-cas"]').content }, rowPresentation: reactAriaRows(), presentationOutputs: outputManifest });
await handle.settle();
await replayEarlyGestures(document, () => handle.settle());
window.spike = {
 store, handle, retainedHosts: roots.every((node, i) => node === screen.querySelectorAll('[data-presentation-leaf]')[i]),
 update: async (id, changes) => { Object.assign(store.rows.find(row => row.id === id), changes); await store.wake(); await handle.settle(); },
 remove: async id => { store.rows.splice(store.rows.findIndex(row => row.id === id), 1); await store.wake(); await handle.settle(); },
};
