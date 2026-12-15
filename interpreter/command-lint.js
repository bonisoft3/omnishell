import {machineTarget} from './machine-engine.js';
import {validateCommandMachine} from './action-binding.js';

const list = value => value === undefined ? [] : [value].flat();
const parent = path => path.includes('.') ? path.slice(0, path.lastIndexOf('.')) : '';
const within = (path, ancestor) => !ancestor || path === ancestor || path.startsWith(ancestor + '.');

function ancestry(path) {
  const result = [path];
  while (path) {
    path = parent(path);
    result.push(path);
  }
  return result;
}

export function lintCommandMachine(machine, event, completion) {
  const nodes = validateCommandMachine(machine, event, completion);
  if (completion !== undefined) return;
  // Guards depend on app data. Check each possible command path, including
  // instantaneous transitions before a raised event reaches the mailbox.
  const pending = [], seen = new Set();
  function enqueue(active, key, raised, kind = 'on') {
    const id = JSON.stringify([active, key, raised, kind]);
    if (seen.has(id)) return;
    seen.add(id);
    pending.push({active, key, raised, kind});
  }
  function deferred(path) {
    throw Error(event + ' starts deferred work at ' + (path || 'the machine root') +
      '. Declare completion: {success: "<state>", failure: "<state>"}');
  }
  for (const [path, node] of nodes) if (path && !Object.keys(node.states ?? {}).length) enqueue(path, event);
  while (pending.length) {
    const {active, key, raised, kind} = pending.pop();
    const from = ancestry(active);
    // The first handler shadows inherited handlers even when its guards decline.
    const paths = kind === 'always' ? from.filter(path => nodes.get(path).always !== undefined)
      : kind === 'onDone' ? [parent(active)] : from.filter(path => Object.hasOwn(nodes.get(path).on ?? {}, key)).slice(0, 1);
    for (const origin of paths) {
      const node = nodes.get(origin);
      const arrows = kind === 'on' ? node.on[key] : node[kind];
      for (const arrow of list(arrows)) {
        const target = typeof arrow === 'string' ? arrow : arrow.target;
        let next = active;
        const actions = [...list(arrow.actions), arrow];
        if (target !== undefined) {
          const dest = machineTarget(machine, active, origin || '*', key, target);
          next = dest;
          while (nodes.get(next)?.initial) next += '.' + nodes.get(next).initial;
          if (!nodes.has(next)) throw Error(event + ' targets unknown state ' + next);
          const to = ancestry(next);
          const boundary = within(dest, origin) ? origin : dest;
          const reentered = path => arrow.reenter !== false && within(path, boundary);
          const exited = from.filter(path => !to.includes(path) || reentered(path));
          const entered = to.filter(path => !from.includes(path) || exited.includes(path)).reverse();
          actions.unshift(...exited.flatMap(path => list(nodes.get(path).exit)));
          for (const path of entered) {
            const state = nodes.get(path);
            if (state.after || state.invoke) deferred(path);
            actions.push(...list(state.entry));
          }
        }
        let follow = raised;
        for (const action of actions) {
          if (list(action.effect).length) deferred(origin);
          if (action.raise !== undefined) follow = action.raise;
        }
        if (follow !== undefined) enqueue(next, follow);
        enqueue(next, 'always', follow, 'always');
        if (nodes.get(next).type === 'final') enqueue(next, 'onDone', follow, 'onDone');
        if (arrow.guard === undefined) break;
      }
    }
  }
}
