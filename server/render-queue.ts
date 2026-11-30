export class RenderCapacity extends Error {}

/** Bounds active work and waiting jobs independently of HTTP delivery. */
export function renderQueue(limit: number, concurrency = 1) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('invalid render queue limit')
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) throw new Error('invalid render concurrency')
  let running = 0
  let closed = false
  const waiting: { run: () => void; reject: (error: Error) => void }[] = []
  function pump() {
    if (running >= concurrency || closed) return
    const next = waiting.shift()
    if (!next) return
    running++
    next.run()
  }
  const enqueue = <T>(run: () => Promise<T>, signal?: AbortSignal): Promise<T> => {
    signal?.throwIfAborted()
    if (closed) throw new RenderCapacity('render queue reset')
    if (waiting.length + running >= limit) throw new RenderCapacity('render queue full')
    return new Promise<T>((resolve, reject) => {
      const abort = () => {
        const index = waiting.indexOf(job)
        if (index < 0) return
        waiting.splice(index, 1)
        reject(signal!.reason)
      }
      const job = { reject: (error: Error) => {
        signal?.removeEventListener('abort', abort)
        reject(error)
      }, run: () => {
        signal?.removeEventListener('abort', abort)
        Promise.resolve().then(run).finally(() => { running--; pump() }).then(resolve, reject)
      } }
      signal?.addEventListener('abort', abort, { once: true })
      waiting.push(job)
      pump()
    })
  }
  enqueue.close = () => {
    closed = true
    for (const pending of waiting.splice(0)) pending.reject(new RenderCapacity('render queue reset'))
  }
  return enqueue
}
