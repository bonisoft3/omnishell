// The worker answers an address from its copy forever and a navigation from
// the entry it kept, revalidated behind it; it touches nothing else
// (offline-first-sw.js). A release is its entry, so a kept entry is a whole
// earlier release and every file it names is an address.
import { describe, expect, it } from "@test/harness"

const source = await Deno.readTextFile(new URL("../offline-first-sw.js", import.meta.url))

function cacheStorage() {
  const named = new Map<string, Map<string, Response>>()
  let rejectWrites = false
  let rejectNextDelete = false
  const writes: string[] = []
  const key = (req: Request | string) => typeof req === "string" ? new URL(req, "https://app.test").href : req.url
  return {
    named,
    writes,
    rejectWrites: () => { rejectWrites = true },
    rejectDeleteOnce: () => { rejectNextDelete = true },
    async open(name: string) {
      if (!named.has(name)) named.set(name, new Map())
      const store = named.get(name)!
      return {
        match: async (req: Request, opts?: { ignoreSearch?: boolean }) => {
          const at = new URL(key(req))
          if (opts?.ignoreSearch) at.search = ""
          return store.get(at.href)?.clone()
        },
        async put(req: Request, response: Response) {
          if (rejectWrites) throw new Error("cache full")
          writes.push(new URL(key(req)).pathname)
          const body = await response.arrayBuffer()
          store.set(key(req), new Response(body, response))
        },
        delete: async (req: Request) => store.delete(key(req)),
        keys: async () => [...store.keys()].map((u) => new Request(u)),
      }
    },
    keys: async () => [...named.keys()],
    delete: async (name: string) => {
      if (rejectNextDelete) {
        rejectNextDelete = false
        throw new Error("delete blocked")
      }
      return named.delete(name)
    },
  }
}

/** The worker's fetch handler over an in-memory cache and a server that answers
 * `served`, or is unreachable while `served` is null. */
function worker(initial: string | null, cacheControl = "public, no-cache", respond?: (req: Request) => Promise<Response>, caches = cacheStorage()) {
  const requests: Request[] = []
  let served = initial
  let status = 200
  let control = cacheControl
  const lifetime: Promise<unknown>[] = []
  const handlers: Record<string, (e: unknown) => void> = {}
  let preloadDisabled = false
  const self = {
    location: { origin: "https://app.test" },
    addEventListener: (type: string, fn: (e: unknown) => void) => (handlers[type] = fn),
    clients: { claim: () => {} },
    registration: { navigationPreload: { disable: () => Promise.resolve(void (preloadDisabled = true)) } },
    skipWaiting: () => {},
  }
  // The network answers after the page has its answer, as it does: the copy
  // the worker answered with is read by then.
  const fetch = (req: Request) => {
    requests.push(req)
    if (respond) return respond(req)
    return new Promise<Response>((resolve, reject) =>
      setTimeout(() =>
        served === null
          ? reject(new TypeError("Failed to fetch"))
          : resolve(new Response(served, { status, headers: { "Cache-Control": control } })), 1)
    )
  }
  new Function("self", "caches", "fetch", source)(self, caches, fetch)
  const raw = async (path: string, mode = "cors", cache = "default", headers = {}): Promise<Response | undefined> => {
    let answer: Promise<Response> | undefined
    // A Request cannot be constructed in navigate mode; the worker reads only
    // these fields. Range reads clone a real Request.
    const url = `https://app.test${path}`
    const req = mode === "navigate" ? { method: "GET", url, mode, cache, headers: new Headers(headers) }
      : new Request(url, { mode: mode as RequestMode, cache: cache as RequestCache, headers, credentials: "omit" })
    handlers.fetch({ request: req, respondWith: (p: Promise<Response>) => (answer = p),
      waitUntil: (p: Promise<unknown>) => lifetime.push(p) })
    return answer && await answer
  }
  const get = async (path: string, mode = "cors", cache = "default") => {
    const text = await (await raw(path, mode, cache))!.text()
    // The revalidation outlives the answer when a cached copy was served.
    await Promise.all(lifetime.splice(0))
    return text
  }
  const serve = (next: string | null, answer = 200, cc = cacheControl) => {
    served = next
    status = answer
    control = cc
  }
  const send = (data: unknown, url = "https://app.test/", ports: { postMessage: (data: unknown) => void }[] = []) => {
    const pending: Promise<unknown>[] = []
    handlers.message({ data, ports, source: { url }, waitUntil: (p: Promise<unknown>) => pending.push(p) })
    const completed = Promise.all(pending)
    lifetime.push(completed)
    return completed
  }
  return { get, raw, serve, send, requests,
    get store() { return caches.named.get("pronto-entries-v2") ?? new Map<string, Response>() },
    purge: (reply?: (data: unknown) => void) => send({ type: "pronto:purge-entries" }, undefined, reply ? [{ postMessage: reply }] : []),
    revalidate: (url = "https://app.test/") => send({ type: "pronto:revalidate" }, url),
    message: (url: string) => handlers.message({ data: { type: "pronto:revalidate" }, source: { url },
      waitUntil: (p: Promise<unknown>) => lifetime.push(p) }),
    activate: async () => {
      handlers.activate({ waitUntil: (p: Promise<unknown>) => lifetime.push(p) })
      await Promise.all(lifetime.splice(0))
      return preloadDisabled
    },
    rejectWrites: caches.rejectWrites,
    rejectDeleteOnce: caches.rejectDeleteOnce,
    settle: () => Promise.allSettled(lifetime.splice(0)) }
}

describe("the offline service worker", () => {
  const address = "/shell/screens/_immutable-" + "b5bb199504b6fb67bd15d727a11ab6f2c776a284aa8a05d92d1bd4c717eb065d" + "-jogo.html"
  it("acknowledges purge only after the entry cache is deleted", async () => {
    const sw = worker("old")
    await sw.get("/", "navigate")
    expect(sw.store.size).toBe(1)
    const replies: unknown[] = []
    await sw.purge(data => { expect(sw.store.size).toBe(0); replies.push(data) })
    expect(replies).toEqual([{ type: "pronto:entries-purged" }])
  })

  it("does not start old cold-navigation revalidation after a purge", async () => {
    const finish = Promise.withResolvers<void>()
    const sw = worker(null, "public, no-cache", async () => new Response(new ReadableStream({
      async start(controller) {
        controller.enqueue(new TextEncoder().encode("old page"))
        await finish.promise
        controller.close()
      },
    }), { headers: { "Cache-Control": "no-store", "Pronto-Render": "streamed" } }))
    const page = await sw.raw("/", "navigate")
    await sw.purge()
    finish.resolve()
    await page!.text()
    await sw.settle()
    expect(sw.requests.length).toBe(1)
    expect(sw.store.size).toBe(0)
  })

  it("a purge separates old and new refreshes without old cleanup deleting new work", async () => {
    const replies = [Promise.withResolvers<Response>(), Promise.withResolvers<Response>()]
    const started = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]
    let calls = 0
    const sw = worker(null, "public, no-cache", () => {
      const at = calls++
      started[at].resolve()
      return replies[at].promise
    })
    const old = sw.revalidate()
    await started[0].promise
    await sw.purge()
    const current = sw.revalidate()
    await Promise.resolve()
    replies[0].resolve(new Response("old"))
    await old
    await started[1].promise
    const same = sw.revalidate()
    replies[1].resolve(new Response("current"))
    await Promise.all([current, same])
    expect(calls).toBe(2)
    expect(await sw.store.get("https://app.test/")!.text()).toBe("current")
  })

  it("old-worker cold completion cannot republish into a replacement worker's purged cache", async () => {
    const storage = cacheStorage()
    const finish = Promise.withResolvers<void>()
    const old = worker(null, "public, no-cache", async () => new Response(new ReadableStream({
      async start(controller) {
        controller.enqueue(new TextEncoder().encode("old"))
        await finish.promise
        controller.close()
      },
    }), { headers: { "Cache-Control": "no-store", "Pronto-Render": "streamed" } }), storage)
    const page = await old.raw("/", "navigate")
    const replacement = worker("new", "public, no-cache", undefined, storage)
    await replacement.purge()
    await replacement.revalidate()
    finish.resolve()
    await page!.text()
    await old.settle()
    expect(await replacement.store.get("https://app.test/")!.text()).toBe("new")
  })

  it("shares one refresh across two warm navigations", async () => {
    const reply = Promise.withResolvers<Response>()
    const started = Promise.withResolvers<void>()
    let hold = false
    const sw = worker(null, "public, no-cache", async () => {
      if (hold) { started.resolve(); return reply.promise }
      return new Response("cached")
    })
    await sw.get("/", "navigate")
    const before = sw.requests.length
    hold = true
    expect(await (await sw.raw("/", "navigate"))!.text()).toBe("cached")
    await started.promise
    expect(await (await sw.raw("/", "navigate"))!.text()).toBe("cached")
    reply.resolve(new Response("updated"))
    await sw.settle()
    expect(sw.requests.length - before).toBe(1)
    expect(await sw.store.get("https://app.test/")!.text()).toBe("updated")
  })

  it("keeps a coherent entry when a refresh body fails after its headers", async () => {
    let fail = false
    const sw = worker(null, "public, no-cache", async () => fail
      ? new Response(new ReadableStream({ start(controller) { controller.error(new Error("truncated refresh")) } }))
      : new Response("coherent"))
    await sw.get("/", "navigate")
    fail = true
    expect(await (await sw.raw("/", "navigate"))!.text()).toBe("coherent")
    expect((await sw.settle())[0].status).toBe("rejected")
    expect(await sw.store.get("https://app.test/")!.text()).toBe("coherent")
  })

  it("an evicted cache stays detached and the next refresh can populate a new one", async () => {
    const storage = cacheStorage()
    const reply = Promise.withResolvers<Response>()
    const started = Promise.withResolvers<void>()
    let calls = 0
    const sw = worker(null, "public, no-cache", async () => {
      if (++calls === 1) { started.resolve(); return reply.promise }
      return new Response("new cache")
    }, storage)
    const pending = sw.revalidate()
    await started.promise
    await storage.delete("pronto-entries-v2")
    reply.resolve(new Response("detached"))
    await pending
    expect(sw.store.size).toBe(0)
    await sw.revalidate()
    expect(await sw.store.get("https://app.test/")!.text()).toBe("new cache")
  })

  it("uses the same buffered revalidation after a cold stream and behind a warm page", async () => {
    let complete!: () => void
    const finished = new Promise<void>((resolve) => { complete = resolve })
    const sw = worker(null, "public, no-cache", async (req) => {
      if (req.headers?.get("Pronto-Render") === "buffered") {
        return new Response("coherent", { headers: { "Cache-Control": "public, no-cache" } })
      }
      return new Response(new ReadableStream({
        async start(controller) {
          controller.enqueue(new TextEncoder().encode("provisional"))
          await finished
          controller.close()
        },
      }), { headers: { "Cache-Control": "no-store", "Pronto-Render": "streamed" } })
    })
    const response = await sw.raw("/", "navigate")
    expect(sw.requests.length).toBe(1)
    expect(sw.store.size).toBe(0)
    complete()
    expect(await response!.text()).toBe("provisional")
    expect((await sw.settle())[0].status).toBe("fulfilled")
    expect(sw.requests.length).toBe(2)
    expect(sw.requests[1].headers.get("Pronto-Render")).toBe("buffered")
    expect(sw.requests[1].cache).toBe("no-cache")
    expect(await sw.get("/", "navigate")).toBe("coherent")
    expect(sw.requests.length).toBe(3)
    expect(sw.requests[2].headers.get("Pronto-Render")).toBe("buffered")
  })

  it("lets HTTP caching own conditional validators and evicts login redirects", async () => {
    let redirect = false
    const sw = worker(null, "public, no-cache", async () => {
      const response = new Response("page", { headers: { "Cache-Control": "public, no-cache" } })
      if (redirect) Object.defineProperty(response, "redirected", { value: true })
      return response
    })
    await sw.get("/", "navigate")
    redirect = true
    await sw.raw("/", "navigate", "default", { "If-None-Match": '"old"', "If-Modified-Since": "yesterday" })
    await sw.settle()
    expect(sw.requests.at(-1)!.headers.has("If-None-Match")).toBe(false)
    expect(sw.requests.at(-1)!.headers.has("If-Modified-Since")).toBe(false)
    expect(sw.store.size).toBe(0)
  })

  it("does not revalidate or cache a truncated foreground stream", async () => {
    const sw = worker(null, "public, no-cache", async () => new Response(new ReadableStream({
      start(controller) { controller.error(new Error("truncated")) },
    }), { headers: { "Cache-Control": "no-store", "Pronto-Render": "streamed" } }))
    const response = await sw.raw("/", "navigate")
    await expect(response!.text()).rejects.toThrow("truncated")
    expect((await sw.settle())[0].status).toBe("rejected")
    expect(sw.requests.length).toBe(1)
    expect(sw.store.size).toBe(0)
  })

  it("does not trigger buffered revalidation for a plain cold no-store response", async () => {
    const sw = worker("server-only", "no-store")
    expect(await sw.get("/server", "navigate")).toBe("server-only")
    expect(sw.requests.length).toBe(1)
    expect(sw.store.size).toBe(0)
  })

  it("isolates a failed entry purge so later purges and navigations still run", async () => {
    const sw = worker("coherent")
    await sw.get("/", "navigate")
    expect(sw.store.size).toBe(1)
    sw.rejectDeleteOnce()
    await expect(sw.purge()).rejects.toThrow("delete blocked")
    await sw.settle()
    sw.serve("fresh")
    sw.rejectDeleteOnce()
    await expect(sw.raw("/", "navigate")).rejects.toThrow("delete blocked")
    expect(await sw.get("/", "navigate")).toBe("fresh")
    expect(await sw.store.get("https://app.test/")!.text()).toContain("fresh")
    const acks: unknown[] = []
    await sw.purge((data) => acks.push(data))
    expect(acks).toEqual([{ type: "pronto:entries-purged" }])
    expect(sw.store.size).toBe(0)
  })

  it("caches an already-admitted cold navigation without issuing a second buffered request", async () => {
    const sw = worker("coherent", "public, no-cache")
    expect(await sw.get("/", "navigate")).toBe("coherent")
    expect(sw.requests.length).toBe(1)
    expect(await sw.store.get("https://app.test/")!.text()).toContain("coherent")
  })

  it("does not cache or revalidate cold non-200 or private responses", async () => {
    for (const [status, cc] of [[404, "public, no-cache"], [500, "public, no-cache"], [200, "private, no-store"]] as const) {
      const sw = worker("body")
      sw.serve("body", status, cc)
      expect(await sw.get("/", "navigate")).toBe("body")
      expect(sw.requests.length).toBe(1)
      expect(sw.store.size).toBe(0)
    }
  })

  it("retains the coherent entry when revalidation refuses cache admission", async () => {
    const sw = worker("coherent")
    await sw.get("/", "navigate")
    sw.serve("mixed", 200, "no-store")
    expect(await sw.get("/", "navigate")).toBe("coherent")
    expect(await sw.store.get("https://app.test/")!.clone().text()).toBe("coherent")
  })

  it("revalidates an uncontrolled first navigation through the same path", async () => {
    const sw = worker("coherent")
    sw.message("https://app.test/jogo/1#tab")
    await sw.settle()
    expect(sw.requests.length).toBe(1)
    expect(sw.requests[0].headers.get("Pronto-Render")).toBe("buffered")
    expect(sw.store.has("https://app.test/jogo/1")).toBe(true)
  })

  it("answers an address from its copy forever, whatever the door now serves", async () => {
    const sw = worker("<section>1</section>")
    expect(await sw.get(address)).toBe("<section>1</section>")
    sw.serve("<section>2</section>")
    expect(await sw.get(address)).toBe("<section>1</section>")
    sw.serve(null)
    expect(await sw.get(address)).toBe("<section>1</section>")
  })

  // A retried module load names its address with a query of its own
  // (jessie.js retrySpecifier); the address is the same bytes.
  it("answers an address asked with a query from the copy it keeps", async () => {
    const sw = worker("<section>1</section>")
    expect(await sw.get(address)).toBe("<section>1</section>")
    sw.serve(null)
    expect(await sw.get(address + "?retry=1")).toBe("<section>1</section>")
  })

  // A media element reads by range; the address is the digest of the whole
  // file, so hashing a 206 body refused every valid ranged read.
  it("cuts a ranged read of an address from the whole it verified", async () => {
    const sw = worker("<section>1</section>")
    const first = (await sw.raw(address, "cors", "default", { Range: "bytes=1-7" }))!
    expect(first.status).toBe(206)
    expect(first.headers.get("Content-Range")).toBe("bytes 1-7/20")
    expect(await first.text()).toBe("section")
    expect(sw.requests[0].headers.get("Range")).toBe(null)
    expect(sw.requests[0].credentials).toBe("omit")
    expect(first.headers.get("Content-Length")).toBe("7")
    await sw.settle()
    sw.serve(null)
    expect(await (await sw.raw(address, "cors", "default", { Range: "bytes=-10" }))!.text()).toBe("</section>")
    const multi = (await sw.raw(address, "cors", "default", { Range: "bytes=0-1,4-6" }))!
    expect(multi.status).toBe(200)
    expect(await multi.text()).toBe("<section>1</section>")
    const conditional = (await sw.raw(address, "cors", "default", { Range: "bytes=0-1", "If-Range": '"old"' }))!
    expect(conditional.status).toBe(200)
  })

  it("drops whole-file headers on a 416 and passes through upstream failures", async () => {
    const sw = worker(null, undefined, async () => new Response("<section>1</section>", { headers: { "Content-Length": "20" } }))
    const unsatisfied = (await sw.raw(address, "cors", "default", { Range: "bytes=20-" }))!
    expect(unsatisfied.status).toBe(416)
    expect(unsatisfied.headers.get("Content-Range")).toBe("bytes */20")
    expect(unsatisfied.headers.get("Content-Length")).toBe(null)
    const unavailable = worker(null, undefined, async () => new Response("busy", { status: 503 }))
    const error = (await unavailable.raw(address, "cors", "default", { Range: "bytes=0-1" }))!
    expect(error.status).toBe(503)
    expect(await error.text()).toBe("busy")
  })

  // An earlier worker kept addresses without checking their bytes; warming
  // that counted such a copy as kept left the page nothing to load offline.
  it("replaces an unverified copy of an address while warming", async () => {
    const caches = cacheStorage()
    await (await caches.open("pronto-addressed-v1")).put(new Request(`https://app.test${address}`), new Response("stale"))
    const sw = worker("<section>1</section>", undefined, undefined, caches)
    await sw.send({ type: "pronto:revalidate", assets: [address] })
    sw.serve(null)
    expect(await sw.get(address)).toBe("<section>1</section>")
  })

  // A first visit asks to be kept twice, as it is presented and as its rows are
  // committed. Each request rewrote every asset, and a browser closed after the
  // entry was kept, midway through replacing one, reopened offline without it.
  it("writes an address once however many requests keep it", async () => {
    const caches = cacheStorage()
    const sw = worker("<section>1</section>", undefined, undefined, caches)
    const keep = () => sw.send({ type: "pronto:revalidate", assets: [address] })
    await Promise.all([keep(), sw.get(address), keep()])
    await keep()
    await sw.settle()
    expect(caches.writes.filter((path) => path === address)).toEqual([address])
  })

  it("keeps no copy of an address the door failed", async () => {
    const sw = worker("bad gateway")
    sw.serve("bad gateway", 502)
    expect(await (await sw.raw(address))!.status).toBe(502)
    sw.serve("<section>1</section>")
    expect(await sw.get(address)).toBe("<section>1</section>")
  })

  it("evicts kept entries when an addressed file returns 404", async () => {
    const sw = worker("cached page")
    await sw.get("/", "navigate")
    expect(sw.store.has("https://app.test/")).toBe(true)
    sw.serve("missing", 404)
    expect(await (await sw.raw(address))!.status).toBe(404)
    await sw.settle()
    expect(sw.store.has("https://app.test/")).toBe(false)
  })

  // Every file a release names is an address; a name that is not one is the
  // door's to answer, current, and never stands in for a release's file.
  it("leaves a file that is no address, and the data plane, to the network", async () => {
    const sw = worker("x")
    expect(await sw.raw("/shell/screens/jogo.html")).toBe(undefined)
    expect(await sw.raw("/crud/team")).toBe(undefined)
  })

  it("returns a successful uncached navigation when Cache Storage cannot retain it", async () => {
    const sw = worker("ready")
    sw.rejectWrites()
    const response = await sw.raw("/", "navigate")
    expect(await response!.text()).toBe("ready")
    expect((await sw.settle())[0].status).toBe("rejected")
  })

  it("drops a navigation made private", async () => {
    const sw = worker("public")
    await sw.get("/conta", "navigate")
    sw.serve("mine", 200, "private, no-store")
    expect(await sw.get("/conta", "navigate")).toBe("public")
    expect(sw.store.has("https://app.test/conta")).toBe(false)
  })

  // A navigation went to the network first for a round, so a returning reader
  // waited on the door for a page the worker already held, and offline-first
  // kept only its offline half. The copy paints at once; the rows a document
  // carries are brought current by the shell taking it over
  // (served-adoption.test.ts).
  it("paints a navigation from the copy it keeps and refreshes the copy behind it", async () => {
    const sw = worker("<p>0-0</p>")
    expect(await sw.get("/jogo/1", "navigate")).toBe("<p>0-0</p>")
    sw.serve("<p>2-1</p>")
    expect(await sw.get("/jogo/1", "navigate")).toBe("<p>0-0</p>")
    expect(await sw.get("/jogo/1", "navigate")).toBe("<p>2-1</p>")
  })

  // The reads a server-rendered document carries are current as it arrives
  // (interpreter/data-sync.js): a copy painted later answering its regions from them
  // would draw rows any number of changes old.
  it("keeps its copy of a document without the reads it was served with", async () => {
    const reads = `<script type="application/json" id="pronto-reads">{"/crud/team":"[]"}</script>`
    const sw = worker(`<head></head><body><main>2-1</main>${reads}</body>`)
    expect(await sw.get("/jogo/1", "navigate")).toBe(`<head></head><body><main>2-1</main>${reads}</body>`)
    expect(await sw.get("/jogo/1", "navigate")).toBe(`<head><meta name="pronto-kept"></head><body><main>2-1</main></body>`)
  })

  it("answers a navigation from the copy it keeps when the network is gone, and fails one it never kept", async () => {
    const sw = worker("<p>0-0</p>")
    await sw.get("/jogo/1", "navigate")
    sw.serve(null)
    expect(await sw.get("/jogo/1", "navigate")).toBe("<p>0-0</p>")
    await expect(sw.get("/jogo/2", "navigate")).rejects.toThrow("Failed to fetch")
  })

  it("drops its copy of an address that stops existing", async () => {
    // A game deleted after a visit painted from the copy on every visit after,
    // since no answer but a 200 ever touched it.
    const sw = worker("<p>0-0</p>")
    await sw.get("/jogo/1", "navigate")
    sw.serve("<p>gone</p>", 404)
    expect(await sw.get("/jogo/1", "navigate")).toBe("<p>0-0</p>")
    expect(sw.store.has("https://app.test/jogo/1")).toBe(false)
    expect(await sw.get("/jogo/1", "navigate")).toBe("<p>gone</p>")
  })

  it("drops its copy of an address answered private since", async () => {
    const sw = worker("<p>public</p>")
    await sw.get("/conta", "navigate")
    sw.serve("<p>mine</p>", 200, "private, no-store")
    await sw.get("/conta", "navigate")
    expect(sw.store.has("https://app.test/conta")).toBe(false)
  })

  it("keeps no copy of a navigation answered private", async () => {
    const sw = worker("<p>mine</p>", "private, no-store")
    await sw.get("/conta", "navigate")
    expect(sw.store.has("https://app.test/conta")).toBe(false)
  })

  it("disables inherited navigationPreload on activate so bypassed OAuth callbacks are not replayed", async () => {
    const sw = worker("<p>ok</p>")
    expect(await sw.activate()).toBe(true)
  })

  it("bypasses /blobs and /img, skips caching non-HTML or attachment navigations, and purges poisoned entries on activate", async () => {
    const storage = cacheStorage()
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0xe2, 0xe3])
    const sw = worker(null, "public, max-age=3600", async (req) => {
      const path = new URL(req.url).pathname
      if (path === "/report.pdf") {
        return new Response(pdfBytes, {
          headers: { "Content-Type": "application/pdf", "Cache-Control": "public, max-age=3600" },
        })
      }
      if (path === "/download") {
        return new Response("<html>attachment</html>", {
          headers: { "Content-Type": "text/html", "Content-Disposition": 'attachment; filename="a.html"', "Cache-Control": "public, max-age=3600" },
        })
      }
      return new Response("<head></head><body>ok</body>", {
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, no-cache" },
      })
    }, storage)

    expect(await sw.raw("/blobs/mecha-objects/effects/sample.pdf", "navigate")).toBe(undefined)
    expect(await sw.raw("/img/insecure/plain/a.png", "navigate")).toBe(undefined)

    const pdfRes = await sw.raw("/report.pdf", "navigate")
    const gotBytes = new Uint8Array(await pdfRes!.arrayBuffer())
    await sw.settle()
    expect([...gotBytes]).toEqual([...pdfBytes])
    expect(sw.store.has("https://app.test/report.pdf")).toBe(false)

    await sw.raw("/download", "navigate")
    await sw.settle()
    expect(sw.store.has("https://app.test/download")).toBe(false)

    const entries = await storage.open("pronto-entries-v2")
    await entries.put(new Request("https://app.test/blobs/old.pdf"), new Response("corrupt", { headers: { "Content-Type": "application/pdf" } }))
    await entries.put(new Request("https://app.test/doc"), new Response("corrupt", { headers: { "Content-Type": "application/pdf" } }))
    await entries.put(new Request("https://app.test/"), new Response("<head><meta name=\"pronto-kept\"></head><body>ok</body>", { headers: { "Content-Type": "text/html" } }))

    await sw.activate()
    expect(sw.store.has("https://app.test/blobs/old.pdf")).toBe(false)
    expect(sw.store.has("https://app.test/doc")).toBe(false)
    expect(sw.store.has("https://app.test/")).toBe(true)
  })
})
