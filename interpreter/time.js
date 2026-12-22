// A manual advance delivers the waits already owed, once. Work those waits
// starts can arm another deadline; the driver observes it before advancing again.
export function createTime({ manual = false, epoch = Date.now(), progress = () => {} } = {}) {
  if (!Number.isFinite(epoch)) throw new Error("Invalid clock epoch");
  let instant = epoch;
  const pending = new Set();
  const time = {
    now: () => manual ? instant : Date.now(),
    after(ms, fire, label) {
      if (!Number.isFinite(ms) || ms < 0) throw new Error("Invalid clock delay");
      if (!manual) {
        const timer = setTimeout(fire, ms);
        return () => clearTimeout(timer);
      }
      if (label?.kind === undefined) throw new Error(`a held wait of ${ms}ms names no kind`);
      const wait = { at: instant + ms, fire, label };
      pending.add(wait);
      progress();
      return () => {
        if (pending.delete(wait)) progress();
      };
    },
  };
  const clock = {
    advance(ms) {
      if (!manual) throw new Error("Cannot advance a host clock");
      if (!Number.isFinite(ms) || ms < 0 || !Number.isFinite(instant + ms)) throw new Error("Invalid clock advance");
      instant += ms;
      for (const wait of [...pending]) {
        if (wait.at > instant || !pending.has(wait)) continue;
        pending.delete(wait);
        wait.fire();
      }
      progress();
      return pending.size;
    },
    due: () => [...pending].map(wait => ({ in: wait.at - instant, label: wait.label })).sort((a, b) => a.in - b.in),
    reset() {
      if (pending.size) throw new Error(`reset over ${pending.size} waits`);
      instant = epoch;
    },
  };
  return { time, clock };
}
