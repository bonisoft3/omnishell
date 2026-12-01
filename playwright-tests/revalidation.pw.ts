import { expect as browserExpect } from "npm:@playwright/test@1.65.1"
import { describe, expect, it, withPage } from "./harness.ts"
import { createRenderer } from "../server/render.ts"

describe("streamed navigation with buffered SWR", () => {
  it("seeds an uncontrolled visit, revalidates warm entries and keeps them when the origin is unavailable", async () => {
    const worker = await Deno.readTextFile(new URL("../offline-first-sw.js", import.meta.url))
    const bootstrap = await Deno.readTextFile(new URL("../interpreter/revalidation.js", import.meta.url))
    let stopped = false
    let revision = 1
    let renders = 0
    const requests: string[] = []
    const statuses: number[] = []
    const listeners = new Set<() => void>()
    let renderer: ReturnType<typeof createRenderer>
    const server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, (req) => {
      const path = new URL(req.url).pathname
      if (path === "/offline-first-sw.js") return new Response(worker, { headers: { "Content-Type": "text/javascript" } })
      if (path === "/revalidation.js") return new Response(bootstrap, { headers: { "Content-Type": "text/javascript" } })
      if (path !== "/" && path !== "/cold") return new Response("missing", { status: 404 })
      requests.push(req.headers.get("Pronto-Render") ?? "foreground")
      return renderer.handle(req).then((response) => { statuses.push(response.status); return response })
    })
    const origin = `http://127.0.0.1:${server.addr.port}`
    renderer = createRenderer({ origin, capacity: 2, queue: 2,
      route: () => ({ route: { screen: "home", path: "/", ssr: "ssr" }, params: {} }),
      store: { query: async () => [], subscribe(_table: string, fn: () => void) {
        listeners.add(fn)
        return () => { listeners.delete(fn) }
      } },
      async render(_found, store, _base, stream) {
        renders++
        const stop = store.subscribe("scores", () => {})
        const prefix = `<!doctype html><html><head><title>SWR</title></head><body><h1>Score ${revision}</h1>`
        const tail = `<script type="module">import { revalidateFirstNavigation } from '/revalidation.js';
          revalidateFirstNavigation(); navigator.serviceWorker.register('/offline-first-sw.js');</script></body></html>`
        stream.onHead({ status: 200, gone: false })
        stream.onChunk(prefix)
        await new Promise((resolve) => setTimeout(resolve, 30))
        stream.onChunk(tail)
        stop()
        return { html: prefix + tail, gone: false }
      },
    })
    try {
      await withPage(async (page) => {
        const errors: string[] = []
        page.on("pageerror", (error) => errors.push(error.message))
        await page.goto(origin)
        await browserExpect.poll(() => page.evaluate(async () => {
          const cache = await caches.open("pronto-entries-v2")
          return !!(await cache.match(location.href))
        })).toBe(true)
        expect(requests).toEqual(["foreground", "buffered"])
        expect(renders).toBe(1)
        await page.waitForFunction(() => !!navigator.serviceWorker.controller)
        revision = 2
        for (const listener of [...listeners]) listener()
        await page.reload()
        expect(await page.locator("h1").textContent()).toBe("Score 1")
        const evidence = Deno.env.get("SWR_EVIDENCE_DIR")
        if (evidence) await page.screenshot({ path: `${evidence}/warm.png` })
        await browserExpect.poll(() => page.evaluate(async () => {
          const response = await (await caches.open("pronto-entries-v2")).match(location.href)
          return !!response && (await response.text()).includes("Score 2")
        })).toBe(true)
        expect(requests).toEqual(["foreground", "buffered", "buffered"])
        expect(renders).toBe(2)
        await page.goto(origin + "/cold")
        await browserExpect.poll(() => page.evaluate(async () =>
          !!(await (await caches.open("pronto-entries-v2")).match(location.href)))).toBe(true)
        expect(requests.slice(-2)).toEqual(["foreground", "buffered"])
        expect(renders).toBe(3)
        await page.reload()
        await browserExpect.poll(() => statuses.length).toBe(6)
        if (Deno.env.get("PW_BROWSER") === "webkit") {
          expect([200, 304]).toContain(statuses.at(-1))
        } else {
          expect(statuses.at(-1)).toBe(304)
        }
        expect(renders).toBe(3)
        await server.shutdown()
        stopped = true
        await page.goto(origin)
        expect(await page.locator("h1").textContent()).toBe("Score 2")
        if (evidence) await page.screenshot({ path: `${evidence}/offline.png` })
        expect(errors).toEqual([])
      })
    } finally {
      if (!stopped) await server.shutdown()
    }
  })
})
