import { mountTrustedZagDriver } from './driver.js';

const outputs = [];
const root = document.querySelector('[data-zag-session]');
const driver = mountTrustedZagDriver(root, output => outputs.push(output));
driver.admit({
  id: 'country',
  value: 'atlas',
  options: [
    { value: 'atlas', label: 'Atlas' },
    { value: 'boreal', label: 'Boreal' },
    { value: 'cirrus', label: 'Cirrus' },
  ],
});
window.zagSession = Object.freeze({
  admit: input => driver.admit(input),
  dispose: () => driver.dispose(),
  outputs: () => [...outputs],
  read: () => driver.read(),
});
