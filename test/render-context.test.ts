import { afterEach, describe, expect, it } from "@test/harness"
import { parseHTML } from "linkedom"
import { buildNodes } from "../interpreter/render.js"
import { renderDocument } from "../interpreter/document.js"
import { createRenderer, recordReads, scopeStoreReads } from "../server/render.ts"
import { renderQueue } from "../server/render-queue.ts"

await import("../interpreter/vendor/ses.umd.min.js")

const originalFetch = globalThis.fetch
const originalDocument = globalThis.document
afterEach(() => { globalThis.fetch = originalFetch; globalThis.document = originalDocument })
const gate = () => Promise.withResolvers<void>()

describe("overlapping render ownership", () => {
  it("builds renderer nodes and gradient identities in the target document", () => {
    const nodes = [{ tag: 'svg', children: [
      { tag: 'defs', children: [{ tag: 'linearGradient', attrs: { id: 'paint' }, children: [] }] },
      { tag: 'path', attrs: { d: 'M0 0', stroke: 'url(#paint)' } },
    ] }]
    const a = parseHTML('<html><body><div></div><div></div></body></html>').document
    const b = parseHTML('<html><body><div></div></body></html>').document
    globalThis.document = b
    const targets = [...a.querySelectorAll('div'), b.querySelector('div')!]
    for (const target of targets) buildNodes(nodes, target)
    const ids = targets.map(target => target.querySelector('linearGradient')!.id)
    expect(ids[0]).toBe(ids[2])
    expect(ids[0]).not.toBe(ids[1])
    for (const target of targets) {
      expect(target.firstChild!.ownerDocument).toBe(target.ownerDocument)
      expect(target.querySelector('path')!.getAttribute('stroke')).toBe(`url(#${target.querySelector('linearGradient')!.id})`)
    }
  })

  it("keeps documents, release assets, styles and late data separate without replacing the ambient document", async () => {
    const ambient = parseHTML('<html><head></head><body>ambient</body></html>').document
    globalThis.document = ambient
    const waiting = { a: gate(), b: gate() }
    const entered = { a: gate(), b: gate() }
    const seen: string[] = []
    globalThis.fetch = (async input => {
      const path = new URL(String(input)).pathname
      seen.push(path)
      const id = path.includes('/a-') ? 'a' : path.includes('/b-') ? 'b' : undefined
      if (!id) throw new Error(`unmapped asset ${path}`)
      if (path.endsWith('.js')) return new Response('(value) => [{tag: "p", children: [String(value)]}]')
      return new Response(path.endsWith('.css') ? `.screen { color: ${id === 'a' ? 'red' : 'blue'} }` :
        `<section class="screen" data-screen="home"><div data-live="item"><template data-item><article><h1 data-text="{name}"></h1><div class="formatted" data-text="{name}" data-text-format="shout"></div></article></template></div></section>`)
    }) as typeof fetch
    const route = { screen: 'home', path: '/', files: { html: 'home.html', css: 'home.css', handlers: [], renderers: ['shout.js'] }, nav: { strip: false } }
    const draw = (id: 'a' | 'b') => renderDocument({
      entry: `<html><head><title>Test</title><script id="pronto-assets" type="importmap">${JSON.stringify({ imports: { '/home.html': `/${id}-home.html`, '/home.css': `/${id}-home.css`, '/shout.js': `/${id}-shout.js` } })}</script></head><body><main id="app"></main><script type="module" src="/boot.js"></script></body></html>`,
      parse: text => parseHTML(text).document,
      cfg: { app: 'Test', routes: [route] }, route, appBase: new URL('https://context.test/'),
      params: {}, messages: {}, rows: true, origin: 'https://context.test',
      store: {
        subscribe: () => () => {},
        async query() { entered[id].resolve(); await waiting[id].promise; return [{ id, name: id }] },
      },
    })
    const first = draw('a')
    const second = draw('b')
    try {
      await Promise.race([Promise.all([entered.a.promise, entered.b.promise]), Promise.all([first, second])])
      expect(globalThis.document).toBe(ambient)
      waiting.b.resolve()
      const b = await second
      b.handle.stop()
      expect(parseHTML(b.html).document.querySelector('h1')?.textContent).toBe('b')
      expect(b.html).toContain('color: blue')
      expect(b.html).not.toContain('color: red')
      waiting.a.resolve()
      const a = await first
      a.handle.stop()
      expect(parseHTML(a.html).document.querySelector('h1')?.textContent).toBe('a')
      expect(a.html).toContain('color: red')
      expect(a.html).not.toContain('color: blue')
      expect(parseHTML(a.html).document.querySelector('.formatted p')?.textContent).toBe('a')
      expect(parseHTML(b.html).document.querySelector('.formatted p')?.textContent).toBe('b')
      expect(new Set(seen).size).toBe(6)
      expect(globalThis.document).toBe(ambient)
    } finally { waiting.a.resolve(); waiting.b.resolve(); await Promise.allSettled([first, second]) }
  })

  it("isolates per-render read capture when a shared store wakes concurrently", async () => {
    const callbacks = new Map<string, () => void>()
    const waiting = { a: gate(), b: gate() }
    const entered = { a: gate(), b: gate() }
    const store = {
      subscribe(table: string, fn: () => void) { callbacks.set(table, fn); return () => callbacks.delete(table) },
      async query(table: string, _order?: unknown, opts?: { captureRead?: (url: string) => ((rows: Record<string, unknown>[]) => void) | undefined }) {
        const capture = opts?.captureRead?.(`https://context.test/crud/${table}`)
        const rows = [{ id: table }]
        capture?.(rows)
        return rows
      },
    }
    const draw = async (id: 'a' | 'b') => {
      const reads = recordReads('https://context.test', () => { throw new Error('unexpected global fetch') }, url => url)
      const scoped = scopeStoreReads(store, reads.capture)
      reads.start()
      const woke = gate()
      let read: Promise<unknown> | undefined
      const stop = scoped.subscribe(id, () => { read = scoped.query(id); woke.resolve() })
      entered[id].resolve()
      await waiting[id].promise
      await woke.promise
      await read
      stop()
      return reads.stop()
    }
    const a = draw('a'), b = draw('b')
    await Promise.all([entered.a.promise, entered.b.promise])
    callbacks.get('b')!(); callbacks.get('a')!()
    waiting.b.resolve(); waiting.a.resolve()
    const results = await Promise.all([a, b])
    for (const [i, id] of ['a', 'b'].entries()) {
      expect([...results[i].keys()]).toEqual([`https://context.test/crud/${id}`])
    }
    expect(callbacks.size).toBe(0)
  })

  it("invalidating one overlapping document does not contaminate the other's admission", async () => {
    const callbacks = new Map<string, Set<() => void>>()
    const gates = [gate(), gate()]
    const entered = [gate(), gate()]
    const renderer = createRenderer({ origin: 'https://context.test', capacity: 4, queue: 4, concurrency: 2,
      store: { query: async () => [], subscribe(table, fn) {
        if (!callbacks.has(table)) callbacks.set(table, new Set())
        callbacks.get(table)!.add(fn)
        return () => { callbacks.get(table)!.delete(fn) }
      } },
      route: pathname => ({ route: { screen: 'home', path: '/:id', ssr: 'ssr' }, params: { id: Number(pathname.slice(1)) } }),
      async render(found, store) {
        const id = Number(found.params.id)
        const stop = store.subscribe(String(id), () => {})
        entered[id].resolve()
        try { await gates[id].promise; return { html: String(id), gone: false } } finally { stop() }
      },
    })
    const a = renderer.handle(new Request('https://context.test/0'))
    const b = renderer.handle(new Request('https://context.test/1'))
    await Promise.all(entered.map(g => g.promise))
    for (const fn of callbacks.get('0')!) fn()
    gates[1].resolve(); gates[0].resolve()
    const [first, second] = await Promise.all([a, b])
    expect(first.headers.get('cache-control')).toBe('no-store')
    expect(second.headers.get('cache-control')).toBe('public, no-cache')
    expect(renderer.held).toBe(1)
    expect(callbacks.get('0')!.size).toBe(0)
  })

  it("bounds concurrent work and admits waiting work when a failed render releases its slot", async () => {
    const schedule = renderQueue(3, 2)
    const hold = gate(), started = gate()
    let running = 0, peak = 0
    const run = async (fail: boolean) => {
      peak = Math.max(peak, ++running)
      if (running === 2) started.resolve()
      try { await hold.promise; if (fail) throw new Error('render failed') } finally { running-- }
    }
    const jobs = [schedule(() => run(true)), schedule(() => run(false)), schedule(() => run(false))]
    const results = Promise.allSettled(jobs)
    await started.promise
    expect(() => schedule(() => run(false))).toThrow('render queue full')
    expect(peak).toBe(2)
    hold.resolve()
    expect((await results).map(result => result.status)).toEqual(['rejected', 'fulfilled', 'fulfilled'])
    expect(peak).toBe(2)
    expect(running).toBe(0)
  })
})

it("allows embedded raster previews only as image sources", () => {
  const { document } = parseHTML("<html><body><div></div></body></html>")
  const target = document.querySelector("div")!
  const png = "data:image/png;base64,iVBORw0KGgo="
  buildNodes([
    { tag: "img", attrs: { src: png } },
    { tag: "img", attrs: { src: "data:image/svg+xml;base64,AA==" } },
    { tag: "img", attrs: { src: "data:image/png;base64,AA==#x" } },
    { tag: "a", attrs: { href: png } },
  ], target)
  expect([...target.querySelectorAll("img")].map(img => img.getAttribute("src"))).toEqual([png, null, null])
  expect(target.querySelector("a")!.hasAttribute("href")).toBe(false)
})
