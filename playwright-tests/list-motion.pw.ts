import { describe, expect, it, withPage } from "./harness.ts"

const interpreter = new URL("../interpreter/", import.meta.url)
const html = `<section data-screen="list"><ul data-live="item"><template data-item><li data-text="{id}"></li></template></ul></section>`
const css = `@keyframes arriving { from { opacity: 0 } to { opacity: 1 } }
@keyframes leaving { from { opacity: 1 } to { opacity: 0 } }
[data-enter] { animation: arriving 30s both }
[data-exit] { animation: leaving 30s both }`

function serve(markup = html) {
  const stop = new AbortController()
  const server = Deno.serve({ port: 0, signal: stop.signal, onListen() {} }, async (req) => {
    const path = new URL(req.url).pathname
    if (path === "/") return new Response('<!doctype html><div id="app"></div>', { headers: { "content-type": "text/html" } })
    if (path === "/favicon.ico") return new Response(null, { status: 404 })
    if (path === "/list.html") return new Response(markup)
    if (path === "/list.css") return new Response(css)
    return new Response(await Deno.readTextFile(new URL(path.slice(1), interpreter)), { headers: { "content-type": "text/javascript" } })
  })
  return { base: `http://localhost:${server.addr.port}`, close: async () => { stop.abort(); await server.finished } }
}

describe("list motion at placement", () => {
  it("resolves the render zone only when a temporal binding needs it", async () => {
    const server = serve(`<section data-screen="list"><ul data-live="item">
      <template data-item data-when="kind=eq.date"><li><span data-text="{at}" data-text-format="date"></span>
        <div data-live="detail" data-filter="id=eq.d"><b data-text="{at}" data-text-format="time"></b></div></li></template>
      <template data-item><li data-text="{id}"></li></template></ul></section>`)
    try {
      await withPage(async (page) => {
        await page.goto(server.base)
        const counts = await page.evaluate(async () => {
          const { interpretScreen } = await import("/screen.js")
          const original = Intl.DateTimeFormat
          let resolutions = 0
          Intl.DateTimeFormat = new Proxy(original, {
            apply(target, receiver, args) { if (!args.length) resolutions++; return Reflect.apply(target, receiver, args) },
            construct(target, args) { if (!args.length) resolutions++; return Reflect.construct(target, args) },
          })
          let rows = [{ id: "a", kind: "plain", at: "2026-10-16T12:00:00Z" }], notify
          const handle = await interpretScreen(document.querySelector("#app"), location.origin + "/", {
            screen: "list", files: { html: "list.html", css: "list.css", handlers: [] },
          }, {
            query: async (table) => table === "item" ? rows : [{ id: "d", at: "2026-10-16T12:00:00Z" }],
            subscribe: (table, fn) => { if (table === "item") notify = fn; return () => {} },
          })
          try {
            const plain = resolutions
            rows = [{ ...rows[0], kind: "date" }]
            await notify()
            const dated = resolutions
            await notify()
            return { plain, dated, repeated: resolutions, date: document.querySelector("li span").textContent, time: document.querySelector("li b").textContent }
          } finally { handle.stop(); Intl.DateTimeFormat = original }
        })
        expect(counts.plain).toBe(0)
        expect(counts.dated).toBe(1)
        expect(counts.repeated).toBe(1)
        expect(counts.date.length > 0 && counts.time.length > 0).toBe(true)
      })
    } finally { await server.close() }
  })
  it("releases still rows immediately and retains animated rows until their motion finishes", async () => {
    const server = serve()
    try {
      await withPage(async (page) => {
        await page.goto(server.base)
        await page.evaluate(async () => {
          const { interpretScreen } = await import("/screen.js")
          let rows = [{ id: "a" }]
          let notify
          const store = {
            query: async () => rows,
            subscribe: (_table, fn) => { notify = fn; return () => {} },
          }
          const handle = await interpretScreen(document.querySelector("#app"), location.origin + "/", {
            screen: "list", files: { html: "list.html", css: "list.css", handlers: [] },
          }, store)
          window.renderRows = async (ids) => { rows = ids.map((id) => ({ id })); await notify() }
          window.stopScreen = handle.stop
        })
        await page.evaluate(() => window.renderRows(["a", "b"]))
        expect(await page.locator('[data-id="b"][data-enter]').count()).toBe(1)
        expect(await page.locator('[data-id="b"]').evaluate((el) => el.getAnimations().map((a) => a.playState))).toEqual(["running"])
        await page.locator('[data-id="b"]').evaluate((el) => el.getAnimations().forEach((a) => a.finish()))
        await page.waitForFunction(() => !document.querySelector('[data-id="b"][data-enter]'))

        await page.evaluate(() => window.renderRows(["b"]))
        expect(await page.locator('[data-id="a"][data-exit][inert]').count()).toBe(1)
        await page.locator('[data-id="a"]').evaluate((el) => el.getAnimations().forEach((a) => a.finish()))
        await page.waitForFunction(() => !document.querySelector('[data-id="a"]'))

        const still = await page.evaluate(async () => {
          document.querySelector('style[id="screen-css-list"]').textContent = ""
          await window.renderRows(["b", "c"])
          const entering = document.querySelector('[data-id="c"]').hasAttribute("data-enter")
          await window.renderRows(["c"])
          const departed = document.querySelector('[data-id="b"]') === null
          window.stopScreen()
          return { entering, departed }
        })
        expect(still).toEqual({ entering: false, departed: true })
      })
    } finally { await server.close() }
  })
  it("skips invisible preparation gestures and resumes motion on presentation", async () => {
    const server = serve()
    try {
      await withPage(async (page) => {
        await page.goto(server.base)
        const prepared = await page.evaluate(async () => {
          const { interpretScreen } = await import("/screen.js")
          const mount = document.querySelector("#app")
          mount.inert = true
          let rows = [{ id: "a" }], notify
          const handle = await interpretScreen(mount, location.origin + "/", {
            screen: "list", files: { html: "list.html", css: "list.css", handlers: [] },
          }, { query: async () => rows, subscribe: (_table, fn) => { notify = fn; return () => {} } })
          let queries = 0
          const original = Element.prototype.getAnimations
          Element.prototype.getAnimations = function (options) { queries++; return original.call(this, options) }
          rows = [{ id: "b" }]
          await notify()
          const result = { queries, old: !!document.querySelector('[data-id="a"]'), entering: !!document.querySelector('[data-enter]') }
          mount.inert = false
          rows = [{ id: "b" }, { id: "c" }]
          await notify()
          window.stopScreen = handle.stop
          return result
        })
        expect(prepared).toEqual({ queries: 0, old: false, entering: false })
        expect(await page.locator('[data-id="c"][data-enter]').count()).toBe(1)
        await page.locator('[data-id="c"]').evaluate(el => el.getAnimations().forEach(a => a.finish()))
        await page.waitForFunction(() => !document.querySelector('[data-id="c"][data-enter]'))
        await page.evaluate(() => window.stopScreen())
      })
    } finally { await server.close() }
  })

  it("presents a ready region before an unrelated query resolves", async () => {
    const server = serve(`<section data-screen="list"><ul id="early" data-live="early"><template data-item><li data-text="{id}"></li></template></ul><ul id="late" data-live="late"><template data-item><li data-text="{id}"></li></template></ul></section>`)
    try {
      await withPage(async (page) => {
        await page.goto(server.base)
        await page.evaluate(async () => {
          const { interpretScreen } = await import("/screen.js")
          const late = new Promise(resolve => { window.releaseLate = () => resolve([{ id: "later" }]) })
          window.loaded = interpretScreen(document.querySelector("#app"), location.origin + "/", {
            screen: "list", files: { html: "list.html", css: "list.css", handlers: [] },
          }, { query: async table => table === "early" ? [{ id: "ready" }] : late, subscribe: () => () => {} })
        })
        await page.waitForFunction(() => document.querySelector("#early li")?.textContent === "ready")
        expect(await page.locator("#early li").isVisible()).toBe(true)
        expect(await page.locator("#late li").count()).toBe(0)
        await page.evaluate(async () => { window.releaseLate(); window.handle = await window.loaded })
        expect(await page.locator("#late li").textContent()).toBe("later")
        await page.evaluate(() => window.handle.stop())
      })
    } finally { await server.close() }
  })
})
