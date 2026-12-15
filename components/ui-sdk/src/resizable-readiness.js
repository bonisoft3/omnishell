import {beginObservedAdmission} from './observed-admission.js';

export function beginResizableLayoutAdmission(root, signal, expected, start, onReady) {
  if (signal.aborted) return () => {};
  if (!root?.controller || typeof root.controller.subscribePanelCount !== 'function') throw Error('Resizable panel-count observation is unavailable');
  if (!Number.isInteger(expected) || expected < 2) throw Error('Resizable requires at least two declared panels');
  const admission = {accepts: value => Array.isArray(value) && value.length === expected, write: value => { root.layout = value; }};
  return beginObservedAdmission(root, signal, listener => root.controller.subscribePanelCount(listener), (count, started) => {
    if (count === null) {
      if (!started) return;
      throw Error('Resizable panel count became unavailable');
    }
    if (!Number.isInteger(count) || count < 1) throw Error('Resizable returned an invalid panel count');
    if (count !== expected) {
      if (!started && count < expected) return;
      throw Error('Resizable panel count does not match its declared structure');
    }
    return admission;
  }, start, onReady);
}
