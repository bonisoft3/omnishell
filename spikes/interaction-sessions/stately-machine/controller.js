import * as React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import source from './model-source.js';
import {createSession, sessionChart} from './machine.js';

const hooks = ['useState', 'useReducer', 'useRef', 'useMemo', 'useCallback', 'useEffect', 'useContext', 'useLayoutEffect', 'useInsertionEffect', 'createContext', 'createElement', 'isValidElement'];
const Hooks = Object.fromEntries(hooks.map(name => [name, (...args) => React[name](...args)]));
Hooks.version = React.version;
Hooks.Fragment = React.Fragment;
Hooks.Children = {forEach: (...args) => React.Children.forEach(...args), toArray: (...args) => React.Children.toArray(...args)};

let model;
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

export function admit(value) {
  if (!value || typeof value !== 'object' || Object.keys(value).some(key => !['id', 'items', 'selection'].includes(key))) throw new Error('Invalid admitted list row');
  if (typeof value.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(value.id)) throw new Error('Invalid admitted list id');
  if (!Array.isArray(value.items) || value.items.length < 1 || value.items.length > 100) throw new Error('Invalid admitted list items');
  if (!Array.isArray(value.selection)) throw new Error('Invalid admitted selection');
  const ids = new Set();
  const items = value.items.map(item => {
    if (!item || typeof item !== 'object' || Object.keys(item).some(key => !['id', 'label', 'disabled'].includes(key)) || typeof item.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(item.id) || typeof item.label !== 'string' || item.label.length === 0 || (own(item, 'disabled') && typeof item.disabled !== 'boolean') || ids.has(item.id)) throw new Error('Invalid admitted list item');
    ids.add(item.id);
    return {id: item.id, label: item.label, disabled: item.disabled === true};
  });
  const selection = [...new Set(value.selection)];
  if (selection.length !== value.selection.length || selection.some(key => typeof key !== 'string' || !ids.has(key))) throw new Error('Invalid admitted selection');
  return Object.freeze({id: value.id, items: Object.freeze(items), selection: Object.freeze(selection.sort())});
}

function validOutput(row, selection) {
  const items = new Map(row.items.map(item => [item.id, item]));
  return Array.isArray(selection) && selection.every(key => typeof key === 'string') && new Set(selection).size === selection.length && selection.every(key => items.has(key) && (!items.get(key).disabled || row.selection.includes(key)));
}

function publication(json, nextCommands) {
  if (typeof json !== 'string' || json.length > 100000) throw new Error('Invalid Stately snapshot');
  let snapshot;
  try { snapshot = JSON.parse(json); } catch { throw new Error('Invalid Stately snapshot'); }
  if (!snapshot || typeof snapshot !== 'object' || Object.keys(snapshot).some(key => !['items', 'selected', 'focused'].includes(key)) || !Array.isArray(snapshot.items) || !Array.isArray(snapshot.selected) || (snapshot.focused !== null && typeof snapshot.focused !== 'string')) throw new Error('Invalid Stately snapshot');
  const ids = new Set();
  for (const item of snapshot.items) {
    if (!item || typeof item !== 'object' || Object.keys(item).some(key => !['id', 'label', 'disabled'].includes(key)) || typeof item.id !== 'string' || typeof item.label !== 'string' || typeof item.disabled !== 'boolean' || ids.has(item.id)) throw new Error('Invalid Stately snapshot');
    ids.add(item.id);
  }
  if (snapshot.selected.some(key => typeof key !== 'string' || !ids.has(key)) || new Set(snapshot.selected).size !== snapshot.selected.length || (snapshot.focused !== null && !ids.has(snapshot.focused))) throw new Error('Invalid Stately snapshot');
  if (!nextCommands || typeof nextCommands !== 'object' || Object.keys(nextCommands).length !== 4 || !['toggle', 'replace', 'focus', 'extend'].every(name => typeof nextCommands[name] === 'function')) throw new Error('Invalid Stately commands');
  return snapshot;
}

export function mount(host, record) {
  model ??= new Compartment({Hooks: harden(Hooks)}).evaluate(source);
  const root = createRoot(document.createDocumentFragment());
  let row;
  let commands;
  let snapshot;
  let publications = 0;
  let generation = 0;
  let publicCall = false;
  let recording = false;
  let currentCallbacks;
  const project = next => {
    snapshot = JSON.parse(next);
    host.querySelector('[data-selected]').textContent = snapshot.selected.join(',');
    host.querySelector('[data-items]').textContent = snapshot.items.map(item => `${item.id}${item.disabled ? ' (disabled)' : ''}`).join(',');
    host.querySelector('[data-focus]').textContent = snapshot.focused ?? '';
  };
  const session = createSession({
    onAdmit: admitted => {
      row = admitted;
      generation++;
      flushSync(() => root.render(React.createElement(Owner, {key: generation, row, generation})));
    },
    onCommand: (name, value) => {
      if (!['toggle', 'replace', 'focus', 'extend'].includes(name) || typeof value !== 'string') throw new Error('Invalid Stately command');
      flushSync(() => commands[name](value));
    },
    onOutput: selection => {
      if (!validOutput(row, selection)) throw new Error('Invalid Stately selection output');
      recording = true;
      try { record({id: row.id, selection}); } finally { recording = false; }
    },
    onDispose: () => root.unmount(),
  });
  function publish(ownerGeneration, next, nextCommands) {
    if (session.inspect().stopped || ownerGeneration !== generation) throw new Error('Stale Stately publication');
    const nextSnapshot = publication(next, nextCommands);
    commands = nextCommands;
    publications++;
    project(JSON.stringify(nextSnapshot));
  }
  function output(ownerGeneration, selection) {
    if (session.inspect().stopped || ownerGeneration !== generation) throw new Error('Stale Stately selection output');
    session.output(selection);
  }
  function Owner({row: ownerRow, generation: ownerGeneration}) {
    const ownerCallbacks = {
      publish: (next, nextCommands) => publish(ownerGeneration, next, nextCommands),
      output: selection => output(ownerGeneration, selection),
    };
    currentCallbacks = ownerCallbacks;
    model.useListModel(ownerRow, harden(ownerCallbacks.publish), harden(ownerCallbacks.output));
    return null;
  }
  const call = callback => {
    if (publicCall || recording) throw new Error('Reentrant list session call');
    publicCall = true;
    try { return callback(); } finally { publicCall = false; }
  };
  return {
    admit: value => call(() => session.admit(admit(value))),
    command: (name, value) => call(() => session.command(name, value)),
    dispose: () => call(() => session.dispose()),
    inspect: () => ({session: session.inspect(), snapshot, publications, authority: JSON.parse(model.authority()), chart: sessionChart}),
    debugCallbacks: () => currentCallbacks,
  };
}
