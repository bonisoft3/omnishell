import { browserName, describe, expect, it, type Page, withPage } from "./harness.ts"

const entryCache = "pronto-entries-v2"
const html = (label: string) => `<!doctype html><html><head><title>${label}</title></head><body><h1>${label}</h1></body></html>`
const documentResponse = (label: string) => new Response(html(label), {
  headers: { "Content-Type": "text/html", "Cache-Control": "public, max-age=0" },
})

// Observe native event lifetimes without exposing production worker state. The
// extra waitUntil keeps a replaced worker alive until its old fetch has settled.
function observedWorker(source: string, version: string): string {
  return `const originalListen = self.addEventListener.bind(self);
self.addEventListener = (type, listener, options) => originalListen(type, event => {
  if (type !== 'fetch' && type !== 'message') return listener(event);
  const pending = [];
  const waitUntil = event.waitUntil.bind(event);
  event.waitUntil = promise => { pending.push(promise); waitUntil(promise); };
  let response;
  if (type === 'fetch') {
    const respondWith = event.respondWith.bind(event);
    event.respondWith = promise => { response = Promise.resolve(promise); respondWith(promise); };
  }
  listener(event);
  if (type === 'message' && event.ports[0]) {
    event.ports[0].postMessage('accepted');
    waitUntil(Promise.all(pending).then(() => event.ports[0].postMessage('settled')));
  }
  if (type === 'fetch' && response && new URL(event.request.url).pathname === '/cold') {
    waitUntil(response.then(() => Promise.all(pending)).then(() =>
      fetch('/__settled?version=${version}', { method: 'POST' })));
  }
}, options);
${source}`
}


async function barrier<T>(promise: Promise<T>, stage: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Worker barrier timed out: ${stage}`)), 30_000)
  })
  try {
    return await Promise.race([promise, timeout])
  } finally {
    clearTimeout(timer!)
  }
}

async function message(page: Page, data: string, acceptedOnly = false): Promise<void> {
  await barrier(page.evaluate(({ data, acceptedOnly }) => new Promise<void>((resolve) => {
    const channel = new MessageChannel()
    channel.port1.onmessage = (event) => {
      if (event.data === (acceptedOnly ? "accepted" : "settled")) { channel.port1.close(); resolve() }
    }
    navigator.serviceWorker.controller!.postMessage({ type: data }, [channel.port2])
  }), { data, acceptedOnly }), `${data} ${acceptedOnly ? "accepted" : "settled"}`)
}

async function register(page: Page, origin: string): Promise<void> {
  await page.goto(origin + "/control")
  await barrier(page.evaluate(async () => {
    await navigator.serviceWorker.register("/worker.js?v=1")
    await navigator.serviceWorker.ready
  }), "initial worker ready")
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
}

async function cached(page: Page, path: string): Promise<string | null> {
  return await page.evaluate(async ({ name, path }) => {
    const response = await (await caches.open(name)).match(path)
    return response ? await response.text() : null
  }, { name: entryCache, path })
}

async function seed(page: Page, path: string, label: string): Promise<void> {
  await page.evaluate(async ({ name, path, body }) => {
    await (await caches.open(name)).put(path, new Response(body, { headers: { "Content-Type": "text/html" } }))
  }, { name: entryCache, path, body: html(label) })
}

describe("entry cache lifecycle", () => {
  it("purge isolates a blocked refresh and coalesces two tabs in the new generation", async () => {
    const source = await Deno.readTextFile(new URL("../offline-first-sw.js", import.meta.url))
    const oldStarted = Promise.withResolvers<void>()
    const newStarted = Promise.withResolvers<void>()
    const oldResponse = Promise.withResolvers<Response>()
    const newResponse = Promise.withResolvers<Response>()
    let refreshes = 0
    const server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, (req) => {
      const url = new URL(req.url)
      if (url.pathname === "/worker.js") return new Response(observedWorker(source, "1"), { headers: { "Content-Type": "text/javascript" } })
      if (url.pathname === "/control" && req.headers.get("Pronto-Render") === "buffered") {
        refreshes++
        if (refreshes === 1) { oldStarted.resolve(); return oldResponse.promise }
        if (refreshes === 2) { newStarted.resolve(); return newResponse.promise }
        throw new Error(`Unexpected refresh ${refreshes}`)
      }
      return documentResponse("control")
    })
    const origin = `http://127.0.0.1:${server.addr.port}`
    try {
      await withPage(async (page) => {
        const second = await page.context().newPage()
        await second.goto(origin + "/electric/control")
        await register(page, origin)
        await second.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10_000 })
        await second.evaluate(() => history.replaceState(null, "", "/control"))
        await seed(page, "/control", "initial")
        const old = message(page, "pronto:revalidate").then(() => null, (error) => error)
        await barrier(oldStarted.promise, "old refresh request")
        await message(page, "pronto:purge-entries")
        expect(await cached(page, "/control")).toBeNull()
        const fresh = message(page, "pronto:revalidate").then(() => null, (error) => error)
        // Firefox serializes identical in-flight URLs in its HTTP cache.
        // Other engines also exercise the old response arriving after the new one.
        if (browserName === "firefox") {
          await message(page, "pronto:revalidate", true)
          oldResponse.resolve(documentResponse("obsolete"))
          expect(await old).toBeNull()
          expect(await cached(page, "/control")).toBeNull()
        }
        await barrier(newStarted.promise, "new refresh request")
        await message(second, "pronto:revalidate", true)
        newResponse.resolve(documentResponse("current"))
        expect(await fresh).toBeNull()
        expect(await cached(page, "/control")).toContain("current")
        oldResponse.resolve(documentResponse("obsolete"))
        expect(await old).toBeNull()
        expect(refreshes).toBe(2)
        expect(await cached(page, "/control")).toContain("current")
        expect(await cached(page, "/control")).not.toContain("obsolete")
      })
    } finally {
      oldResponse.resolve(documentResponse("released"))
      newResponse.resolve(documentResponse("released"))
      await server.shutdown()
    }
  })

  it("worker replacement preserves a recreated cache while the old cold stream finishes", async () => {
    const source = await Deno.readTextFile(new URL("../offline-first-sw.js", import.meta.url))
    const started = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const settled = Promise.withResolvers<void>()
    let buffered = 0
    const server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, (req) => {
      const url = new URL(req.url)
      if (url.pathname === "/worker.js") return new Response(observedWorker(source, url.searchParams.get("v")!), {
        headers: { "Content-Type": "text/javascript", "Cache-Control": "no-store" },
      })
      if (url.pathname === "/__settled") {
        if (url.searchParams.get("version") === "1") settled.resolve()
        return new Response("ok")
      }
      if (url.pathname === "/cold") {
        if (req.headers.get("Pronto-Render") === "buffered") { buffered++; return documentResponse("obsolete") }
        return new Response(new ReadableStream({ async start(controller) {
          controller.enqueue(new TextEncoder().encode("<!doctype html><html><head><title>cold</title></head><body><h1>streaming</h1><!--" + "x".repeat(8192) + "-->"))
          started.resolve()
          await release.promise
          controller.enqueue(new TextEncoder().encode("</body></html>"))
          controller.close()
        } }), { headers: { "Content-Type": "text/html", "Cache-Control": "no-store", "Pronto-Render": "streamed" } })
      }
      return documentResponse("control")
    })
    const origin = `http://127.0.0.1:${server.addr.port}`
    try {
      await withPage(async (page) => {
        const streaming = await page.context().newPage()
        await streaming.goto(origin + "/electric/control")
        await register(page, origin)
        await streaming.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10_000 })
        await streaming.goto(origin + "/cold", { waitUntil: "commit" })
        await barrier(started.promise, "cold request")
        await barrier(page.evaluate(async () => {
          const registration = await navigator.serviceWorker.register("/worker.js?v=2")
          const installing = registration.installing
          if (installing && installing.state !== "installed") await new Promise<void>((resolve) => {
            installing.addEventListener("statechange", () => {
              if (installing.state === "installed") resolve()
            })
          })
        }), "replacement installed")
        // Activation can await the old fetch lifetime. Delete through native
        // CacheStorage without notifying its worker to isolate handle detachment.
        await page.evaluate((name) => caches.delete(name), entryCache)
        await seed(page, "/cold", "current")
        release.resolve()
        await barrier(Promise.all([streaming.waitForLoadState(), settled.promise]), "old cold event settled")
        await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith("?v=2"))
        expect(buffered).toBe(1)
        expect(await cached(page, "/cold")).toContain("current")
        expect(await cached(page, "/cold")).not.toContain("obsolete")
      })
    } finally {
      release.resolve()
      await server.shutdown()
    }
  })
})
