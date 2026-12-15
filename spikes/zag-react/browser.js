import { replayEarlyGestures } from '../../interpreter/early-replay.js';
import { interpretScreen } from '../../interpreter/screen.js';
import { reactComboboxRows, interaction } from './react-island.jsx';
import { fixtureStore, route, outputManifest } from '../zag-interaction/fixture.js';
const store = fixtureStore();
const mount = document.querySelector('.shell-screen[data-served]');
const screen = mount.querySelector('.screen');
const ssrInputs = screen.querySelectorAll('[data-part="input"]').length;
const cas = document.querySelector('meta[name="pronto-cas"]').content;
const handle = await interpretScreen(mount, location.href, route, store, {}, { routes: [route], served: { screen, cas }, rowPresentation: reactComboboxRows(), presentationOutputs: outputManifest });
await replayEarlyGestures(document, () => handle.settle());
window.spike = {
  store, handle, interaction,
  ssrInputs,
  update: async (id, changes) => { Object.assign(store.rows.find(row => row.id === id), changes); await store.wake(); await handle.settle(); },
  remove: async id => { store.rows.splice(store.rows.findIndex(row => row.id === id), 1); await store.wake(); await handle.settle(); },
};
