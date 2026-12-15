import { replayEarlyGestures } from '../../interpreter/early-replay.js';
import { interpretScreen } from '../../interpreter/screen.js';
import { zagComboboxRows } from './combobox.js';
import { fixtureStore, route, outputManifest } from './fixture.js';
const store = fixtureStore();
const mount = document.querySelector('.shell-screen[data-served]');
const screen = mount.querySelector('.screen');
const before = [...screen.querySelectorAll('[data-part="input"]')];
const cas = document.querySelector('meta[name="pronto-cas"]').content;
const handle = await interpretScreen(mount, location.href, route, store, {}, { routes: [route], served: { screen, cas }, rowPresentation: zagComboboxRows(), presentationOutputs: outputManifest });
await replayEarlyGestures(document, () => handle.settle());
window.spike = {
  store, handle,
  retained: before.every((node, i) => node === screen.querySelectorAll('[data-part="input"]')[i]),
  update: async (id, changes) => { Object.assign(store.rows.find(row => row.id === id), changes); await store.wake(); await handle.settle(); },
  remove: async id => { store.rows.splice(store.rows.findIndex(row => row.id === id), 1); await store.wake(); await handle.settle(); },
};
