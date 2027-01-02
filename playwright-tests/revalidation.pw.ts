/// <reference lib="dom" />
import { expect as browserExpect } from "npm:@playwright/test@1.65.1"
import { describe, expect, it, withPage } from "./harness.ts"
import { createRenderer } from "../server/render.ts"

describe("streamed navigation with buffered SWR", () => {
  it("seeds an uncontrolled visit, revalidates warm entries and keeps them when the origin is unavailable", async () => {
    const worker = await Deno.readTextFile(new URL("../offline-first-sw.js", import.meta.url))
    const bootstrap = await Deno.readTextFile(new URL("../interpreter/revalidation.js", import.meta.url))
    const preloads = await Deno.readTextFile(new URL("../interpreter/preloads.js", import.meta.url))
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
      if (path === "/preloads.js") return new Response(preloads, { headers: { "Content-Type": "text/javascript" } })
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
        const tail = `<script type="module">import { firstNavigationHandoff } from '/revalidation.js';
          firstNavigationHandoff()?.(); navigator.serviceWorker.register('/offline-first-sw.js');</script></body></html>`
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

Deno.test("public checkpoints share redirect updates, isolate releases and keep unvisited paths unknown", async () => {
  const source = await Deno.readTextFile(new URL("../interpreter/revalidation.js", import.meta.url))
  const preloads = await Deno.readTextFile(new URL("../interpreter/preloads.js", import.meta.url))
  const server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, req => {
    const path = new URL(req.url).pathname
    if (path === "/") return new Response("<title>Checkpoint</title>", { headers: { "Content-Type": "text/html" } })
    return new Response(path === "/revalidation.js" ? source : preloads, { headers: { "Content-Type": "text/javascript" } })
  })
  try {
    await withPage(async page => {
      await page.goto(`http://127.0.0.1:${server.addr.port}`)
      const snapshots = await page.evaluate(async () => {
        const path = "/revalidation.js"
        const { openRouteCheckpoints } = await import(path)
        const active = await openRouteCheckpoints({ shell: "release-a" })
        await active.write("first", ["/deck", "/deck/card"], { rows: [], deck: ["shared"] })
        await active.write("first", [], { rows: [1] })
        const next = await openRouteCheckpoints({ shell: "release-b" })
        const otherRelease = await next.read("/deck")
        await next.write("second", ["/deck/card"], { rows: [2] })
        await active.write("first", [], { rows: [3] })
        const fromA = await active.read("/deck")
        const fromB = await next.read("/deck/card")
        const sameVisit = await active.read("/deck/card", { pointerOnly: true })
        await next.write("second", [], {})
        const empty = await next.read("/deck/card")
        const third = await openRouteCheckpoints({ shell: "release-c" })
        await third.write("third", ["/new"], { rows: [] })
        return [fromA, fromB, otherRelease, sameVisit, empty, await active.read("/deck"), await third.read("/other")]
      })
      expect(snapshots).toEqual([{ visit: "first", collections: { rows: [3], deck: ["shared"] } },
        { visit: "second", collections: { rows: [2] } }, undefined, "first", undefined, undefined, undefined])
    })
  } finally {
    await server.shutdown()
  }
})

// One account's visit must never be handed to another. Forgetting a subject
// leaves the others' visits and the public ones in place. It reaches what any
// release kept: a store a quota error closed forgot nothing, and neither did
// a release keeping no visits or offline tables of its own. A release that
// opened the public visits at version 2 failed every older release still
// served during a handoff (VersionError), so they keep version 1 and hold
// public visits only.
Deno.test("a visit is restored for the subject it was kept under, and forgetting a subject takes only its own, from every release", async () => {
  const source = await Deno.readTextFile(new URL("../interpreter/revalidation.js", import.meta.url))
  const preloads = await Deno.readTextFile(new URL("../interpreter/preloads.js", import.meta.url))
  const server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, req => {
    const path = new URL(req.url).pathname
    if (path === "/") return new Response("<title>Checkpoint</title>", { headers: { "Content-Type": "text/html" } })
    return new Response(path === "/revalidation.js" ? source : preloads, { headers: { "Content-Type": "text/javascript" } })
  })
  try {
    await withPage(async page => {
      await page.goto(`http://127.0.0.1:${server.addr.port}`)
      const seen = await page.evaluate(async () => {
        const path = "/revalidation.js"
        const { browserShapeSnapshots, forgetAccountRows, openRouteCheckpoints } = await import(path)
        let who: string | null = "A"
        const kept = await openRouteCheckpoints({ shell: "release-a" }, () => who)
        await kept.write("a", ["/report/1"], { item: ["A's"] })
        const forA = await kept.read("/report/1")
        who = "B"
        const forB = [await kept.read("/report/1"), await kept.read("/report/1", { pointerOnly: true })]
        await kept.write("b", ["/report/2"], { item: ["B's"] })
        who = null
        await kept.write("public", ["/about"], { page: ["about"] })
        kept.close()
        const shapes = browserShapeSnapshots({ schema: { memo: { durability: "offline" } }, access: {} }, "app", "release-a", async () => false)
        for (const owner of ["A", "B"]) await shapes.applyBatch("memo", owner, [{ type: "insert", key: "m", value: { id: owner } }], true)
        await shapes.close()
        await forgetAccountRows("app", "A")
        const reopened = await openRouteCheckpoints({ shell: "release-a" }, () => who)
        const afterForget = [await (who = "A", reopened.read("/report/1")), await (who = "B", reopened.read("/report/2")), await (who = null, reopened.read("/about"))]
        reopened.close()
        const snapshotOwners = await new Promise((resolve, reject) => {
          const open = indexedDB.open("pronto-offline-shapes:app")
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const keys = open.result.transaction("shapes").objectStore("shapes").getAllKeys()
            keys.onsuccess = () => { open.result.close(); resolve([...new Set(keys.result.map(key => (key as string[])[0]))]) }
          }
        })
        const older = await new Promise<IDBDatabase>((resolve, reject) => {
          const open = indexedDB.open("pronto-public-checkpoints", 1)
          open.onerror = () => reject(open.error)
          open.onsuccess = () => resolve(open.result)
        })
        const publicRoutes = await new Promise(resolve => {
          const keys = older.transaction("routes").objectStore("routes").getAllKeys()
          keys.onsuccess = () => resolve(keys.result.map(key => (key as string[])[1]))
        })
        older.close()
        return { forA, forB, afterForget, snapshotOwners, publicRoutes }
      })
      expect(seen).toEqual({
        forA: { visit: "a", collections: { item: ["A's"] } },
        forB: [undefined, undefined],
        afterForget: [undefined, { visit: "b", collections: { item: ["B's"] } }, { visit: "public", collections: { page: ["about"] } }],
        snapshotOwners: ["B"],
        publicRoutes: ["/about"],
      })
    })
  } finally {
    await server.shutdown()
  }
})

Deno.test("a missing preload leaves the first visit usable and immutable bytes can be repaired at the origin", async () => {
  const worker = await Deno.readTextFile(new URL("../offline-first-sw.js", import.meta.url))
  const handoff = await Deno.readTextFile(new URL("../interpreter/revalidation.js", import.meta.url))
  const body = "export default true"
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body))),
    byte => byte.toString(16).padStart(2, "0")).join("")
  const asset = "/_immutable-" + hash + "-ok.js"
  const optional = "/_immutable-" + "0".repeat(64) + "-optional.js"
  const repair = "/_immutable-" + hash + "-repair.js"
  let repaired = false
  const js = { "Content-Type": "text/javascript" }
  const server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, req => {
    const path = new URL(req.url).pathname
    if (path === "/sw.js") return new Response(worker, { headers: js })
    if (path === "/handoff.js") return new Response(handoff, { headers: js })
    if (path === optional) return new Response(null, { status: 404 })
    if (path === repair || path === asset) return new Response(path === repair && !repaired ? "wrong" : body, { headers: js })
    return new Response(`<html><head><link rel="modulepreload" href="${asset}"><link rel="modulepreload" href="${optional}"></head>
      <body><script type="module">import {firstNavigationHandoff} from "/handoff.js";
      firstNavigationHandoff()?.();navigator.serviceWorker.register("/sw.js");</script></body></html>`, { headers: { "Content-Type": "text/html" } })
  })
  try {
    await withPage(async page => {
      await page.goto(`http://127.0.0.1:${server.addr.port}`)
      await browserExpect.poll(() => page.evaluate(async path => !!navigator.serviceWorker.controller &&
        !!await (await caches.open("pronto-entries-v2")).match(location.href) &&
        !!await (await caches.open("pronto-addressed-v1")).match(path), asset)).toBe(true)
      const read = () => page.evaluate(async path => (await fetch(path)).text(), repair)
      expect(await page.evaluate(async path => {
        try { await fetch(path); return "resolved" } catch (error) { return (error as Error).name }
      }, repair)).toBe("TypeError")
      repaired = true
      // Include a copy left by a worker from before digest verification.
      await page.evaluate(async path => (await caches.open("pronto-addressed-v1")).put(path, new Response("wrong")), repair)
      expect(await read()).toBe(body)
    })
  } finally { await server.shutdown() }
})

// An account's visit lives apart from the visitors' (interpreter/revalidation.js);
// a worker that consulted only the visitors' dropped the account's entry at a
// release handoff, and the account could no longer reopen it offline.
for (const subject of [null, "A"]) Deno.test(`a release can boot online while its preceding offline entry stays paired with committed data${subject ? " for an account" : ""}`, async () => {
  const worker = await Deno.readTextFile(new URL("../offline-first-sw.js", import.meta.url))
  const checkpoints = await Deno.readTextFile(new URL("../interpreter/revalidation.js", import.meta.url))
  const retired = "/_immutable-" + "0".repeat(64) + "-boot.js"
  let release = "A"
  const listen = (port: number) => Deno.serve({ port, hostname: "127.0.0.1", onListen() {} }, req => {
    const path = new URL(req.url).pathname
    if (path === "/sw.js" || path === "/checkpoints.js") return new Response(path === "/sw.js" ? worker : checkpoints,
      { headers: { "Content-Type": "text/javascript" } })
    if (path === retired) return new Response(null, { status: 410 })
    const map = JSON.stringify({ imports: { "/shell/shell.json": "/shell-" + release + ".json", "/boot.js": release === "B" ? retired : "/boot-" + release + ".js" } })
    return new Response(`<html><head><script type="importmap" id="pronto-assets">${map}</script></head><body>${release}</body></html>`,
      { headers: { "Content-Type": "text/html" } })
  })
  let server = listen(0)
  const port = server.addr.port
  try {
    await withPage(async page => {
      const url = `http://127.0.0.1:${server.addr.port}/deck`
      const publish = () => page.evaluate(async subject => {
        const module = "/checkpoints.js"
        const { openRouteCheckpoints, revalidateNavigation } = await import(module)
        const db = await openRouteCheckpoints(JSON.parse(document.querySelector("#pronto-assets")!.textContent!).imports, () => subject)
        const release = await db.write("visit", [location.pathname], { cards: { rows: [document.body.textContent] } })
        db.close()
        await revalidateNavigation(location.href, { checkpoint: release })
      }, subject)
      const restart = () => page.evaluate(async () => { const module = "/checkpoints.js"; await (await import(module)).purgeEntries(true) })
      const kept = () => page.evaluate(async () =>
        (await (await (await caches.open("pronto-entries-v2")).match(location.href))?.text())?.match(/<body>(.*?)<\/body>/)?.[1])
      await page.goto(url)
      await page.evaluate(async () => { await navigator.serviceWorker.register("/sw.js"); await navigator.serviceWorker.ready })
      await page.waitForFunction(() => !!navigator.serviceWorker.controller)
      await publish()
      await browserExpect.poll(kept).toBe("A")
      const card = url + "/card"
      await page.goto(card)
      await publish()
      await browserExpect.poll(kept).toBe("A")
      release = "B"
      await restart()
      await page.goto(url)
      expect(await page.locator("body").textContent()).toBe("B")
      expect(await kept()).toBe("A")
      await page.goto(card)
      expect(await page.locator("body").textContent()).toBe("B")
      expect(await kept()).toBe("A")
      await server.shutdown()
      await page.context().setOffline(true)
      await page.goto(card)
      expect(await page.locator("body").textContent()).toBe("A")
      server = listen(port)
      await page.context().setOffline(false)
      await restart()
      await page.reload()
      await publish()
      await browserExpect.poll(kept).toBe("B")
      await page.goto(url)
      expect(await page.locator("body").textContent()).toBe("B")
      await page.evaluate(async () => {
        const module = "/checkpoints.js"
        const { checkpointRelease, revalidateNavigation } = await import(module)
        const imports = JSON.parse(document.querySelector("#pronto-assets")!.textContent!).imports
        await revalidateNavigation(location.href, { presentedRelease: await checkpointRelease(imports) })
      })
      await browserExpect.poll(kept).toBe("B")
      await page.goto(card)
      release = "C"
      expect(await page.evaluate(async path => (await fetch(path)).status, retired)).toBe(410)
      await browserExpect.poll(kept).toBeUndefined()
      await page.reload()
      expect(await page.locator("body").textContent()).toBe("C")
    })
  } finally { await server.shutdown() }
})
