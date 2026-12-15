export function beginObservedAdmission(root, signal, observe, admissionFor, start, onReady = () => {}) {
  if (signal.aborted) return () => {};
  if (typeof start !== 'function') throw TypeError('Observed admission start must be a function');
  if (typeof onReady !== 'function') throw TypeError('Observed admission callback must be a function');
  const authoredInert = root.getAttribute('inert');
  const restoreInert = () => {
    if (authoredInert === null) root.removeAttribute('inert');
    else root.setAttribute('inert', authoredInert);
  };
  let started = false;
  let resourcesStopped = false;
  let disposed = false;
  let stopBinding = () => {};
  let stopObservation;
  let stopObservationPending = false;
  const stopResources = () => {
    if (resourcesStopped) return;
    resourcesStopped = true;
    stopBinding();
    if (stopObservation) stopObservation();
    else stopObservationPending = true;
  };
  const fail = () => {
    root.setAttribute('inert', '');
    delete root.dataset.packageReady;
    stopResources();
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    stopResources();
    signal.removeEventListener('abort', dispose);
    restoreInert();
  };
  const receive = next => {
    if (resourcesStopped) return;
    try {
      const admission = admissionFor(next, started);
      if (!admission || started) return;
      started = true;
      const stop = start(admission);
      if (typeof stop !== 'function') throw TypeError('Observed admission start must return a cleanup function');
      stopBinding = stop;
      if (resourcesStopped) {
        stopBinding();
        return;
      }
      if (disposed) return;
      onReady();
      restoreInert();
    } catch (error) {
      if (!disposed) fail();
      throw error;
    }
  };
  root.setAttribute('inert', '');
  signal.addEventListener('abort', dispose, {once: true});
  try {
    stopObservation = observe(receive);
    if (typeof stopObservation !== 'function') throw TypeError('Admission observer must return a cleanup function');
    if (stopObservationPending) stopObservation();
  } catch (error) {
    if (!disposed) fail();
    throw error;
  }
  return dispose;
}
