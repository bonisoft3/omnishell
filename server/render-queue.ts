export class RenderCapacity extends Error {}

export type RenderPriority = 'interactive' | 'prefetch' | 'crawler'

export interface RenderQueueOptions {
  crawlerLimit?: number
  crawlerWaitMs?: number
  fastRenderMs?: number
  slowRenderMs?: number
  slowReadMs?: number
  severeReadMs?: number
  cooldownMs?: number
  idleResetMs?: number
  now?: () => number
}

export interface ScheduledTask<T> extends Promise<T> {
  promote(priority: RenderPriority): void
}

// Excludes "cubot" (Android handset vendor) while matching "*bot" / "*spider" tokens such as Googlebot and Baiduspider.
const CRAWLER_UA =
  /(?!\bcubot\b)\b(?:[a-z0-9._-]*bot|crawl(?:er)?|[a-z0-9._-]*spider|slurp|archiver|facebookexternalhit|meta-externalagent|whatsapp|bytespider|chatgpt-user|claude-web|anthropic-ai|cohere-ai|perplexity-user|exasearch|googleother|google-extended|google-inspectiontool|apis-google|mediapartners-google|feedfetcher-google|bingpreview|ia_archiver)\b/i

const PREFETCH_PURPOSE = /\b(?:prefetch|prerender|preview)\b/i

export function classifyRenderRequest(req: Pick<Request, 'headers'>): RenderPriority {
  const ua = req.headers.get('user-agent') ?? ''
  if (ua !== '' && CRAWLER_UA.test(ua)) return 'crawler'
  if (req.headers.get('x-pronto-prefetch') === '1') return 'prefetch'
  const purpose = [
    req.headers.get('sec-purpose'),
    req.headers.get('purpose'),
    req.headers.get('x-purpose'),
    req.headers.get('x-moz'),
  ].filter(Boolean).join(',')
  if (purpose !== '' && PREFETCH_PURPOSE.test(purpose)) return 'prefetch'
  return 'interactive'
}

const RANK: Record<RenderPriority, number> = { interactive: 0, prefetch: 1, crawler: 2 }

function unrefTimer(timer: ReturnType<typeof setTimeout>) {
  const deno = (globalThis as { Deno?: { unrefTimer?: (id: number) => void } }).Deno
  if (typeof timer === 'number') deno?.unrefTimer?.(timer)
}

/**
 * Work-conserving priority scheduler with latency-driven AIMD background concurrency.
 * Interactive work preempts queued background work and reserves headroom; background
 * concurrency scales up only while saturated and uncongested, and yields while
 * interactive renders are active or backend reads slow down.
 */
export function renderQueue(limit: number, concurrency = 1, options: RenderQueueOptions = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('invalid render queue limit')
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) throw new Error('invalid render concurrency')
  const crawlerLimit = options.crawlerLimit ?? (limit <= 2 ? 1 : Math.min(16, Math.floor(limit / 2)))
  if (!Number.isSafeInteger(crawlerLimit) || crawlerLimit < 1 || crawlerLimit > limit) {
    throw new Error('invalid crawler queue limit')
  }
  const backgroundLimit = limit <= 2 ? 1 : Math.max(1, limit - Math.ceil(limit / 4))
  const crawlerWaitMs = options.crawlerWaitMs
  if (crawlerWaitMs !== undefined && (!Number.isSafeInteger(crawlerWaitMs) || crawlerWaitMs < 1)) {
    throw new Error('invalid crawler queue wait')
  }
  const fastRenderMs = options.fastRenderMs ?? 800
  const slowRenderMs = options.slowRenderMs ?? 1500
  const slowReadMs = options.slowReadMs ?? 400
  const severeReadMs = options.severeReadMs ?? 1000
  const cooldownMs = options.cooldownMs ?? 250
  const idleResetMs = options.idleResetMs ?? 30_000
  const now = options.now ?? (() => performance.now())
  const maxBgWindow = concurrency > 1 ? concurrency - 1 : 1

  type Entry = {
    priority: RenderPriority
    active: boolean
    done: boolean
    waitDeadline?: number
    clearWait: () => void
    run: () => void
    reject: (error: Error) => void
  }

  let running = 0
  let closed = false
  let bgWindow = 1
  let credit = 0
  let windowSaturated = false
  let congestionEpoch = 0
  let cooldownUntil = 0
  let lastBgDone = -Infinity
  let cooldownTimer: ReturnType<typeof setTimeout> | undefined
  const activeByClass: Record<RenderPriority, number> = { interactive: 0, prefetch: 0, crawler: 0 }
  const waiting: Record<RenderPriority, Entry[]> = { interactive: [], prefetch: [], crawler: [] }

  const waitingCount = () => waiting.interactive.length + waiting.prefetch.length + waiting.crawler.length
  const bgActive = () => activeByClass.prefetch + activeByClass.crawler
  const bgDemand = () => bgActive() + waiting.prefetch.length + waiting.crawler.length

  function clearCooldown() {
    if (cooldownTimer !== undefined) {
      clearTimeout(cooldownTimer)
      cooldownTimer = undefined
    }
  }

  function armCooldown(delayMs: number) {
    if (cooldownTimer !== undefined) return
    cooldownTimer = setTimeout(() => {
      cooldownTimer = undefined
      pump()
    }, Math.max(1, Math.ceil(delayMs)))
    unrefTimer(cooldownTimer)
  }

  function noteCongestion(severe: boolean) {
    congestionEpoch++
    credit = 0
    bgWindow = Math.max(1, Math.floor(bgWindow / 2))
    windowSaturated = bgDemand() > bgWindow
    if (severe) cooldownUntil = Math.max(cooldownUntil, now() + cooldownMs)
  }

  function canAdmit(priority: RenderPriority = 'interactive'): boolean {
    if (closed) return false
    expireWaitingCrawlers()
    const total = running + waitingCount()
    if (total >= limit) return false
    if (priority === 'crawler') {
      return bgDemand() < backgroundLimit && activeByClass.crawler + waiting.crawler.length < crawlerLimit
    }
    if (priority === 'prefetch') return bgDemand() < backgroundLimit
    return true
  }

  function expireWaitingCrawlers() {
    if (waiting.crawler.length === 0) return
    const current = now()
    for (let i = 0; i < waiting.crawler.length;) {
      const entry = waiting.crawler[i]
      if (entry.waitDeadline !== undefined && current >= entry.waitDeadline) {
        waiting.crawler.splice(i, 1)
        entry.reject(new RenderCapacity('crawler render queue wait exceeded'))
      } else {
        i++
      }
    }
    if (waiting.crawler.length === 0) clearCooldown()
  }

  function canStartPrefetch(): boolean {
    if (waiting.prefetch.length === 0) return false
    if (bgActive() >= bgWindow) return false
    return concurrency === 1 ? running === 0 : running < concurrency - 1
  }

  function canStartCrawler(): boolean {
    expireWaitingCrawlers()
    if (waiting.crawler.length === 0) return false
    if (activeByClass.interactive > 0 || waiting.interactive.length > 0) return false
    if (bgActive() >= bgWindow) return false
    const remainingCooldown = cooldownUntil - now()
    if (remainingCooldown > 0) {
      armCooldown(remainingCooldown)
      return false
    }
    return concurrency === 1 ? running === 0 : running < concurrency - 1
  }

  function pump() {
    if (waiting.crawler.length === 0) clearCooldown()
    if (bgActive() === 0 && lastBgDone > -Infinity && now() - lastBgDone > idleResetMs) {
      bgWindow = 1
      credit = 0
      windowSaturated = false
    }
    if (bgDemand() > bgWindow) windowSaturated = true
    while (!closed && running < concurrency) {
      let next: Entry | undefined
      if (waiting.interactive.length > 0) {
        next = waiting.interactive.shift()
      } else if (canStartPrefetch()) {
        next = waiting.prefetch.shift()
      } else if (canStartCrawler()) {
        next = waiting.crawler.shift()
      } else {
        return
      }
      if (!next) return
      next.clearWait()
      next.active = true
      running++
      activeByClass[next.priority]++
      if (bgDemand() > bgWindow) windowSaturated = true
      next.run()
    }
    if (waiting.crawler.length === 0) clearCooldown()
  }

  const enqueue = <T>(
    run: () => Promise<T>,
    signal?: AbortSignal,
    priority: RenderPriority = 'interactive',
  ): ScheduledTask<T> => {
    signal?.throwIfAborted()
    if (closed) throw new RenderCapacity('render queue reset')
    if (!canAdmit(priority)) throw new RenderCapacity('render queue full')

    let entry!: Entry
    const promise = new Promise<T>((resolve, reject) => {
      let waitTimer: ReturnType<typeof setTimeout> | undefined
      const clearWait = () => {
        if (waitTimer !== undefined) {
          clearTimeout(waitTimer)
          waitTimer = undefined
        }
      }
      const removeWaiting = () => {
        const queue = waiting[entry.priority]
        const index = queue.indexOf(entry)
        if (index < 0) return false
        queue.splice(index, 1)
        if (waiting.crawler.length === 0) clearCooldown()
        return true
      }
      const abort = () => {
        if (!removeWaiting()) return
        entry.done = true
        entry.clearWait()
        reject(signal!.reason)
      }
      entry = {
        priority,
        active: false,
        done: false,
        waitDeadline: priority === 'crawler' && crawlerWaitMs !== undefined ? now() + crawlerWaitMs : undefined,
        clearWait: () => {
          entry.waitDeadline = undefined
          clearWait()
        },
        reject: (error: Error) => {
          entry.done = true
          entry.waitDeadline = undefined
          clearWait()
          signal?.removeEventListener('abort', abort)
          reject(error)
        },
        run: () => {
          signal?.removeEventListener('abort', abort)
          const t0 = now()
          const startEpoch = congestionEpoch
          Promise.resolve().then(run).then(
            (value) => {
              const elapsed = now() - t0
              if (entry.priority !== 'interactive') lastBgDone = now()
              if (elapsed > slowRenderMs) {
                noteCongestion(elapsed > slowRenderMs * 2)
              } else if (entry.priority !== 'interactive' && windowSaturated && congestionEpoch === startEpoch && elapsed <= fastRenderMs) {
                if (++credit >= bgWindow) {
                  bgWindow = Math.min(maxBgWindow, bgWindow + 1)
                  credit = 0
                  windowSaturated = bgDemand() > bgWindow
                }
              }
              return value
            },
            (err) => {
              const elapsed = now() - t0
              if (entry.priority !== 'interactive') lastBgDone = now()
              const clientDisconnect = signal?.aborted && (signal.reason as { name?: string } | undefined)?.name === 'AbortError'
              if (!clientDisconnect || elapsed > slowRenderMs) noteCongestion(true)
              throw err
            },
          ).finally(() => {
            entry.active = false
            entry.done = true
            running--
            activeByClass[entry.priority]--
            pump()
          }).then(resolve, reject)
        },
      }
      signal?.addEventListener('abort', abort, { once: true })
      waiting[priority].push(entry)
      pump()
      if (!entry.active && !entry.done && entry.priority === 'crawler' && crawlerWaitMs !== undefined) {
        waitTimer = setTimeout(() => {
          waitTimer = undefined
          if (!removeWaiting()) return
          entry.reject(new RenderCapacity('crawler render queue wait exceeded'))
        }, crawlerWaitMs)
        unrefTimer(waitTimer)
      }
    }) as ScheduledTask<T>

    promise.promote = (nextPriority: RenderPriority) => {
      if (closed || entry.done || RANK[nextPriority] >= RANK[entry.priority]) return
      const prev = entry.priority
      if (entry.active) {
        activeByClass[prev]--
        entry.priority = nextPriority
        activeByClass[nextPriority]++
        pump()
        return
      }
      const queue = waiting[prev]
      const index = queue.indexOf(entry)
      if (index < 0) return
      queue.splice(index, 1)
      if (nextPriority !== 'crawler') entry.clearWait()
      entry.priority = nextPriority
      waiting[nextPriority].push(entry)
      pump()
    }
    return promise
  }

  enqueue.canAdmit = canAdmit
  enqueue.observeRead = (readMs: number, failed = false) => {
    if (failed || readMs > slowReadMs) noteCongestion(failed || readMs > severeReadMs)
  }
  enqueue.window = () => bgWindow
  enqueue.close = () => {
    closed = true
    clearCooldown()
    for (const cls of ['interactive', 'prefetch', 'crawler'] as const) {
      for (const pending of waiting[cls].splice(0)) pending.reject(new RenderCapacity('render queue reset'))
    }
  }
  return enqueue
}
