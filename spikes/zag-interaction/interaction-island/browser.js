import '../browser.js';
import { createKineticHost } from '../../../interpreter/kinetic.js';

window.inspectKineticOwnership = () => {
  const pending = new Map(), cancelled = [], lifted = [];
  let serial = 0;
  const engine = {
    initState: () => ({ tick: 0 }),
    advanceFrame: state => ({ tick: state.tick + 1 }),
    saveState: state => ({ ...state }),
    loadState: state => ({ ...state }),
    milestones: state => state.tick === 2 ? [{ kind: 'checkpoint' }] : [],
  };
  const host = createKineticHost({
    engine,
    schedule: fn => { pending.set(++serial, fn); return serial; },
    cancel: id => { cancelled.push(id); pending.delete(id); },
    getInput: () => ({ value: 1 }),
    milestones: { width: 1, encode: input => Uint8Array.of(input.value), decode: bytes => ({ value: bytes[0] }), onLift: value => lifted.push(value) },
  });
  const deliver = time => {
    const [id, callback] = pending.entries().next().value;
    pending.delete(id);
    callback(time);
  };
  host.start();
  deliver(0);
  deliver(40);
  const beforeStop = { tick: host.getCurrentTick(), pending: pending.size, lifted: lifted.length };
  const stale = pending.values().next().value;
  host.stop();
  stale(60);
  return {
    beforeStop,
    afterStop: { tick: host.getCurrentTick(), pending: pending.size, lifted: lifted.length, cancelled },
    lifted: lifted.map(({ frame, kind }) => ({ frame, kind })),
  };
};
