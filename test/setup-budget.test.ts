import assert from 'node:assert/strict'
import { parseHTML } from 'linkedom'
import { interpretScreen } from '../interpreter/screen.js'

for (const ending of ['settle', 'abort']) Deno.test(`startup yields retain ownership and the first-read barrier: ${ending}`, async () => {
  const { document } = parseHTML('<html><head></head><body><main></main></body></html>')
  const mount = document.querySelector('main')!
  const html = '<section class="screen" data-screen="wall"><h1 data-text="{param.title}"></h1><div data-live="item"><template data-item><p data-text="{name}"></p></template></div></section>'
  const previousDocument = globalThis.document
  const previousFetch = globalThis.fetch
  const previousNow = Object.getOwnPropertyDescriptor(performance, 'now')
  const previousScheduler = Object.getOwnPropertyDescriptor(globalThis, 'scheduler')
  let time = performance.now()
  const create = document.createElement.bind(document)
  document.createElement = ((...args: Parameters<typeof document.createElement>) => {
    if (args[0] === 'template') time += 10
    return create(...args)
  }) as typeof document.createElement
  const yielded = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  const queried = Promise.withResolvers<void>()
  const rows = Promise.withResolvers<{ id: string, name: string }[]>()
  let paused = false
  let subscriptions = 0
  const controller = new AbortController()
  globalThis.document = document as any
  globalThis.fetch = ((url: unknown) => Promise.resolve(new Response(String(url).endsWith('.html') ? html : ''))) as typeof fetch
  Object.defineProperty(performance, 'now', { configurable: true, value: () => time })
  Object.defineProperty(globalThis, 'scheduler', { configurable: true, value: { yield: () => {
    if (paused) return Promise.resolve()
    paused = true
    yielded.resolve()
    return resume.promise
  } } })
  let handle: any
  let complete = false
  const rendering = interpretScreen(mount, 'http://localhost/', {
    screen: 'wall', states: ['loading', 'empty', 'populated'],
    files: { html: 'wall.html', css: 'wall.css', handlers: [] },
  }, {
    query: () => { queried.resolve(); return rows.promise },
    subscribe: () => { subscriptions++; return () => { subscriptions-- } },
  }, { title: 'Localized title' }, { handlers: false, signal: controller.signal }).then(value => {
    handle = value
    complete = true
    return value
  })
  let timer: ReturnType<typeof setTimeout> | undefined
  const within = <T>(promise: Promise<T>) => Promise.race([promise, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('startup did not reach its boundary')), 1000)
  })]).finally(() => clearTimeout(timer))
  try {
    await within(yielded.promise)
    assert.equal(complete, false)
    assert.equal(mount.children.length, 0)
    assert.equal(subscriptions, 0)
    if (ending === 'abort') {
      controller.abort()
      await assert.rejects(rendering, { name: 'AbortError' })
      resume.resolve()
      assert.equal(mount.children.length, 0)
      assert.equal(subscriptions, 0)
    } else {
      resume.resolve()
      await within(queried.promise)
      assert.equal(complete, false)
      rows.resolve([{ id: '1', name: 'Ready' }])
      await within(rendering)
      assert.equal(mount.querySelector('h1')!.textContent, 'Localized title')
      assert.equal(mount.querySelector('p')!.textContent, 'Ready')
      assert.equal(mount.querySelector('.screen')!.getAttribute('data-state'), 'populated')
    }
  } finally {
    resume.resolve()
    rows.resolve([])
    await Promise.allSettled([rendering])
    handle?.stop()
    globalThis.document = previousDocument
    globalThis.fetch = previousFetch
    if (previousNow) Object.defineProperty(performance, 'now', previousNow)
    else Reflect.deleteProperty(performance, 'now')
    if (previousScheduler) Object.defineProperty(globalThis, 'scheduler', previousScheduler)
    else Reflect.deleteProperty(globalThis, 'scheduler')
  }
})
