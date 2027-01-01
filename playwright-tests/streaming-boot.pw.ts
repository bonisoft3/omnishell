import { parseHTML } from "linkedom"
import { renderDocument } from "../interpreter/document.js"
import { describe, expect, it, type Page, withPage } from "./harness.ts"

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

// The gate's answer is a round trip and the module graph is several: asked for
// one after the other, a phone held a drawn page for seconds before it answered.
describe("a gated document's code acquisition", () => {
  const route = { path: "/", screen: "home", nav: { strip: false }, files: { html: "shell/home.html", css: "shell/home.css" } }

  const nobody = () => new Response(null, { status: 401 })

  async function gated(answer: PromiseWithResolvers<Response>, run: (page: Page, asked: string[], checking: Promise<void>) => Promise<void>, signin = true) {
    const ambientFetch = globalThis.fetch
    globalThis.fetch = (() => Promise.resolve(new Response('<section class="screen" data-screen="home"><h1>Private</h1></section>'))) as typeof fetch
    let html = ""
    try {
      const rendered = await renderDocument({
        entry: '<html><head><base href="/shell/"><title>Gated</title><link rel="modulepreload" href="/ahead.js"></head><body><div id="app"></div><script type="module" src="/boot.js"></script></body></html>',
        parse: (text: string) => parseHTML(text).document,
        cfg: { app: "Gated", auth: { required: true, service: "/auth", guests: false }, routes: [route] }, appBase: "http://renderer.test/", route,
        store: {}, messages: {}, rows: false, origin: "http://reader.test",
      })
      rendered.handle.stop()
      html = rendered.html
    } finally { globalThis.fetch = ambientFetch }
    const asked: string[] = []
    const checking = Promise.withResolvers<void>()
    const server = Deno.serve({ hostname: "127.0.0.1", port: 0, onListen() {} }, async (request) => {
      const path = new URL(request.url).pathname
      asked.push(path)
      if (path === "/") return new Response(html, { headers: { "content-type": "text/html" } })
      if (path === "/auth/session") {
        checking.resolve()
        return await answer.promise
      }
      if (path.endsWith("/signin.js") && !signin) return new Response("gone", { status: 404 })
      let source = ""
      if (path === "/ahead.js") source = "document.body.dataset.ahead = 'ran';"
      else if (path === "/boot.js") source = 'document.body.dataset.booted = document.querySelector("[data-served]") ? "over the page" : "over nothing";'
      else if (path.startsWith("/omnishell/interpreter/")) source = await Deno.readTextFile(new URL(`..${path.slice("/omnishell".length)}`, import.meta.url))
      return new Response(source, { headers: { "content-type": path.endsWith(".js") ? "text/javascript" : "text/plain" } })
    })
    try {
      await withPage(async (page) => {
        await page.context().addCookies([{ name: "mecha_session_hint", value: "1", url: `http://127.0.0.1:${server.addr.port}` }])
        await page.goto(`http://127.0.0.1:${server.addr.port}/`, { waitUntil: "commit" })
        await run(page, asked, checking.promise)
      })
    } finally { answer.resolve(nobody()); await server.shutdown() }
  }
  const settled = (page: Page, asked: string[], path: string) =>
    page.waitForFunction((p) => performance.getEntriesByType("resource").some(e => new URL(e.name).pathname === p), path, { timeout: 5_000 })
      .catch(() => { throw new Error(`${path} was not asked for: ${asked.join(" ")}`) })

  it("asks for the modules while the gate is open and boots only once it closes", async () => {
    const answer = Promise.withResolvers<Response>()
    await gated(answer, async (page, asked, checking) => {
      await settled(page, asked, "/ahead.js")
      await checking
      expect(asked).not.toContain("/boot.js")
      expect(await page.locator("body").getAttribute("data-ahead")).toBe(null)
      expect(await page.locator("#pronto-gate").count()).toBe(1)
      answer.resolve(nobody())
      await page.waitForFunction(() => document.body.dataset.booted !== undefined)
      // Nobody signed in: the shell draws the way in over nothing private.
      expect(await page.locator("body").getAttribute("data-booted")).toBe("over nothing")
    })
  })

  it("never boots when the gate itself cannot run", async () => {
    await gated(Promise.withResolvers<Response>(), async (page, asked) => {
      await page.waitForFunction(() => document.body.textContent === "Unable to start sign-in. Reload the page.")
      await page.waitForLoadState("networkidle")
      expect(asked).not.toContain("/boot.js")
    }, false)
  })
})
