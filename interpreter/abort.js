/**
 * Cancel this consumer's wait without cancelling a shared producer.
 * @template T
 * @param {T | PromiseLike<T>} promise
 * @param {AbortSignal | undefined} signal
 * @returns {Promise<T>}
 */
export function withSignal(promise, signal) {
  if (!signal) return Promise.resolve(promise);
  return new Promise((resolve, reject) => {
    const finish = (fn, value) => {
      signal.removeEventListener("abort", abort);
      fn(value);
    };
    const abort = () => finish(reject, signal.reason);
    Promise.resolve(promise).then(value => finish(resolve, value), error => finish(reject, error));
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
  });
}
