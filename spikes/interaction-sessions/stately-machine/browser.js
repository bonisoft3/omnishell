import {mount} from './controller.js';

lockdown();
const writes = [];
const host = document.querySelector('[data-list-session]');
const controller = mount(host, output => writes.push(output));
const initial = {
  id: 'countries',
  items: [
    {id: 'atlas', label: 'Atlas'},
    {id: 'boreal', label: 'Boreal', disabled: true},
    {id: 'cirrus', label: 'Cirrus'},
    {id: 'drift', label: 'Drift'},
    {id: 'ember', label: 'Ember'},
  ],
  selection: ['atlas'],
};
controller.admit(initial);
window.spike = {
  controller,
  writes,
  initial,
  create: onRecord => {
    const probeWrites = [];
    let probe;
    probe = mount(host.cloneNode(true), output => {
      probeWrites.push(output);
      onRecord?.(output, probe);
    });
    return {controller: probe, writes: probeWrites};
  },
};
