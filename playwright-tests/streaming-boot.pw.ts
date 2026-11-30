import { parseHTML } from "linkedom"
import { renderDocument } from "../interpreter/document.js"
import { describe, expect, it, withPage } from "./harness.ts"

// The tail stands for a region whose read and admission witness have not arrived.
describe("streamed document code acquisition", () => {
  it("downloads the module plan after paint without activating against a partial document", async () => {
    const route = { path: "/", screen: "home", nav: { strip: false }, files: { html: "shell/home.html", css: "shell/home.css" } }
    const ambientFetch = globalThis.fetch
    globalThis.fetch = (() => Promise.resolve(new Response('<section class="screen" data-screen="home"><h1>Visible prefix</h1></section>'))) as typeof fetch
    let rendered
    try {
      rendered = await renderDocument({
        entry: '<html><head><base href="/shell/"><title>Streaming</title><link rel="modulepreload" href="/ahead.js"></head><body><div id="app"></div><div id="tail"></div><script type="module" src="/boot.js"></script></body></html>',
        parse: (html: string) => parseHTML(html).document,
        cfg: { app: "Streaming", routes: [route] }, appBase: "http://renderer.test/", route,
        store: {}, messages: {}, rows: false, origin: "http://reader.test",
      })
    } finally { globalThis.fetch = ambientFetch }
    rendered.handle.stop()
    const at = rendered.html.indexOf('<div id="tail"')
    expect(at).toBeGreaterThan(0)
    const gate = Promise.withResolvers<void>()
    const encoder = new TextEncoder()
    let acquired = false
    const server = Deno.serve({ hostname: "127.0.0.1", port: 0, onListen() {} }, async (request) => {
      const path = new URL(request.url).pathname
      if (path === "/") return new Response(new ReadableStream({
        async start(controller) {
          controller.enqueue(encoder.encode(rendered.html.slice(0, at)))
          await gate.promise
          controller.enqueue(encoder.encode(rendered.html.slice(at)))
          controller.close()
        },
      }), { headers: { "content-type": "text/html" } })
      let source = ""
      if (path === "/ahead.js") { acquired = true; source = "export const ready = true;" }
      else if (path === "/boot.js") source = 'if (!document.getElementById("tail")) throw Error("partial document activation"); document.body.dataset.booted = document.readyState;'
      else if (path.startsWith("/omnishell/interpreter/")) source = await Deno.readTextFile(new URL(`../interpreter/${path.split("/").at(-1)}`, import.meta.url))
      return new Response(source, { headers: { "content-type": path.endsWith(".js") ? "text/javascript" : "text/plain" } })
    })
    try {
      await withPage(async (page) => {
        const errors: string[] = []
        page.on("pageerror", e => errors.push(e.message))
        await page.goto(`http://127.0.0.1:${server.addr.port}/`, { waitUntil: "commit" })
        await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length > 0)
        await page.waitForFunction(() => performance.getEntriesByType("resource").some(e => e.name.endsWith("/ahead.js")))
        expect(acquired).toBe(true)
        expect(await page.locator("body").getAttribute("data-booted")).toBe(null)
        expect(await page.locator("#tail").count()).toBe(0)
        gate.resolve()
        await page.waitForFunction(() => document.body.dataset.booted !== undefined)
        expect(await page.locator("body").getAttribute("data-booted")).not.toBe("loading")
        expect(errors).toEqual([])
      })
    } finally { gate.resolve(); await server.shutdown() }
  })
})
