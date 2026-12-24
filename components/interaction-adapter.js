export const PENDING = Symbol('pending row');

export function elementById(screen, id) {
  const matches = [...screen.querySelectorAll('[id]')].filter(element => element.id === id);
  if (matches.length !== 1) throw Error(`Expected one element with ID ${id}`);
  return matches[0];
}

export function mountInteraction(screen, lifetime, id, start) {
  if (lifetime.aborted) return () => {};
  const root = elementById(screen, id);
  const controller = new AbortController();
  const cleanups = [];
  function onDispose(cleanup) {
    if (controller.signal.aborted) cleanup();
    else cleanups.push(cleanup);
  }
  function dispose() {
    if (controller.signal.aborted) return;
    lifetime.removeEventListener('abort', dispose);
    controller.abort();
    const errors = [];
    for (const cleanup of cleanups.splice(0).reverse()) {
      try { cleanup(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, 'Interaction cleanup failed');
  }
  lifetime.addEventListener('abort', dispose, {once: true});
  try {
    start({root, signal: controller.signal, onDispose});
  } catch (error) {
    try { dispose(); } catch (cleanupError) { throw new AggregateError([error, cleanupError], 'Interaction mount failed'); }
    throw error;
  }
  return dispose;
}

export function bindValue({sources, read, write, subscribe, decode, accepts, commit, signal, acceptsEvent = () => true, equal = Object.is, changesOnly = false}) {
  if (signal.aborted) return () => {};
  let disposed = false;
  let initialized = false;
  let admitted;
  let revision = 0;
  let writing = false;
  const active = () => !disposed && !signal.aborted;
  const onChange = event => {
    if (writing || !active() || !acceptsEvent(event)) return;
    if (!initialized) {
      event.preventDefault();
      return;
    }
    const atDispatch = revision;
    const value = decode(event);
    if (!accepts(value)) {
      event.preventDefault();
      return;
    }
    queueMicrotask(() => {
      if (active() && atDispatch === revision && !event.defaultPrevented && accepts(value)) {
        if (changesOnly && initialized && equal(admitted, value)) return;
        admitted = value;
        initialized = true;
        commit(value);
      }
    });
  };
  const admit = () => {
    if (!active()) return;
    const value = read();
    if (value === PENDING) return;
    if (initialized && equal(admitted, value)) return;
    revision++;
    writing = true;
    try { write(value); } finally { writing = false; }
    admitted = value;
    initialized = true;
  };
  for (const [element, event] of sources) element.addEventListener(event, onChange, {signal});
  let stop = () => {};
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const [element, event] of sources) element.removeEventListener(event, onChange);
    stop();
    signal.removeEventListener('abort', dispose);
  };
  signal.addEventListener('abort', dispose, {once: true});
  try {
    const unsubscribe = subscribe(admit);
    if (typeof unsubscribe !== 'function') throw TypeError('Control subscription must return a cleanup function');
    stop = unsubscribe;
    if (disposed) stop();
    else admit();
  } catch (error) {
    dispose();
    throw error;
  }
  return dispose;
}

export function rowChannel(screen, store, name, {table, id, field}, writable = true, {suffix = 'commit', allowPending = false, missingDefault, signal, onError} = {}) {
  const bridge = writable ? elementById(screen, 'interaction-' + name + '-' + suffix) : null;
  const opts = allowPending ? {filter: `id=eq.${encodeURIComponent(id)}&limit=1`} : {};
  let initialSnapshot;
  let initialLoaded = false;
  let storeAnswered = false;
  return {
    read() {
      const rows = allowPending ? store.answer(table, null, opts) : store.answer(table);
      if (rows !== undefined) {
        storeAnswered = true;
        initialLoaded = false;
        initialSnapshot = undefined;
      }
      const effectiveRows = rows !== undefined ? rows : (!storeAnswered && initialLoaded ? initialSnapshot : undefined);
      if (effectiveRows === undefined) {
        if (allowPending) return PENDING;
        throw Error('Missing declared control row');
      }
      const row = effectiveRows.find(candidate => candidate.id === id);
      const value = row?.[field];
      if (!row || (allowPending && value == null)) {
        if (missingDefault !== undefined) return missingDefault;
        throw Error('Missing declared control row');
      }
      return value;
    },
    subscribe: admit => {
      const unsubscribe = store.subscribe(table, admit, opts);
      if (allowPending && typeof store.query === 'function' && store.answer(table, null, opts) === undefined) {
        let stopped = false;
        const controller = new AbortController();
        const querySignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
        Promise.resolve().then(() => {
          if (stopped || querySignal.aborted || storeAnswered) return undefined;
          if (store.answer(table, null, opts) !== undefined) {
            storeAnswered = true;
            admit();
            return undefined;
          }
          return store.query(table, null, opts, querySignal);
        }).then(rows => {
          if (stopped || querySignal.aborted || storeAnswered || rows === undefined) return;
          if (store.answer(table, null, opts) !== undefined) {
            storeAnswered = true;
            admit();
            return;
          }
          initialSnapshot = Array.isArray(rows) ? rows : [];
          initialLoaded = true;
          admit();
        }, error => {
          if (stopped || querySignal.aborted || storeAnswered || store.answer(table, null, opts) !== undefined) return;
          if (onError) onError(error);
          else throw error;
        });
        return () => {
          stopped = true;
          controller.abort();
          unsubscribe();
        };
      }
      return unsubscribe;
    },
    commit(value) {
      if (!bridge || typeof value !== 'string') throw TypeError('Control commit needs a writable text bridge');
      bridge.value = value;
      bridge.dispatchEvent(new Event('change', {bubbles: true}));
    },
  };
}

export function orderedSelection(serialized, options, keyOf) {
  const keys = JSON.parse(serialized);
  if (!Array.isArray(keys)) throw TypeError('Expected a JSON array of selection keys');
  const requested = new Set(keys);
  const selected = options.filter(option => requested.has(keyOf(option)));
  if (JSON.stringify(selected.map(keyOf)) !== serialized) throw Error('Expected distinct available selection keys in document order');
  return selected;
}

export function notificationSources(screen, root) {
  return [...screen.querySelectorAll('button[command="--notify"]')].filter(button => {
    if (button.getAttribute('commandfor') !== root.id) return false;
    const {title, description, duration} = button.dataset;
    if (!root.id || button.closest('section.screen') !== screen || button.closest('template,[data-live],form') ||
        !title?.trim() || [title, description].some(text => text && /[{}]/.test(text)) ||
        (duration !== undefined && (!/^\d+$/.test(duration) || Number(duration) < 1 || Number(duration) > 2147483647))) {
      throw Error('A notification invoker needs a static button, data-title and an optional positive duration in milliseconds');
    }
    return true;
  });
}

export function bindNotifications(screen, root, signal, notify) {
  const sources = new Set(notificationSources(screen, root));
  root.addEventListener('command', event => {
    if (event.command !== '--notify' || event.target !== root || !sources.has(event.source) ||
        !screen.contains(event.source) || event.source.closest('[inert],[hidden],:disabled')) return;
    const {title, description, duration} = event.source.dataset;
    queueMicrotask(() => {
      if (!signal.aborted && !event.defaultPrevented && root.isConnected) {
        notify({title, description, ...(duration === undefined ? {} : {duration:Number(duration)})});
      }
    });
  }, {signal});
}
