import { describe, expect, it } from "@test/harness"
import { parseHTML } from "linkedom"
import { createStore } from "../interpreter/data-sync.js"
import { FIXTURE_CARRIERS } from "../interpreter/fixture-types.js"
import { interpretScreen } from "../interpreter/screen.js"
import { createMechaClient } from "../interpreter/vendor/mecha-client.js"

// Regression: onfly's signed-in report list was read three times per screen
// with the same bytes each time: once on mount, once when its dependency
// streams caught up, once when its pager wrote its window back to a tab
// table. A server read is asked again only when something that can move the
// server's answer was reported; anything else re-runs over the answer held.

const settle = (ms = 25) => new Promise((r) => setTimeout(r, ms))

function server() {
  const runId = crypto.randomUUID()
  const asked: string[] = []
  const live = new Map<string, ((messages: unknown[]) => void)[]>()
  const postWaiters = new Map<string, ((txid: number) => void)[]>()
  const postGates = new Map<string, (() => void)[]>()
  const heldPosts = new Set<string>()
  const getWaiters: (() => void)[] = []
  const gates: (() => void)[] = []
  let holdCrud = false
  let cursor = 0
  let tx = 0
  let reportRows = [{ id: "r1", title: "march" }]
  let expenseRows = [{ id: "e1", title: "unlinked" }]
  const shape = (table: string, messages: unknown[]) => new Response(JSON.stringify(messages), {
    status: 200,
    headers: {
      "electric-handle": `h-${table}-${runId}`,
      "electric-offset": "0_0",
      "electric-schema": JSON.stringify({ id: { type: "text" } }),
      "electric-up-to-date": "true",
      "electric-cursor": `${runId}-${++cursor}`,
    },
  })
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    asked.push(url)
    if (url.endsWith("/auth/shape")) return Response.json({ token: "st", where: "true", expires_in: 900 })
    if (url.includes("/electric/v1/shape")) {
      const parsed = new URL(url)
      const table = (parsed.searchParams.get("table") ?? "report").replaceAll('"', "").split(".").pop() || "report"
      if (parsed.searchParams.get("live") !== "true") return shape(table, [{ headers: { control: "up-to-date" } }])
      return await new Promise<Response>((resolve, reject) => {
        const queue = live.get(table) ?? []
        queue.push((messages) => resolve(shape(table, messages)))
        live.set(table, queue)
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true })
      })
    }
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase()
    const table = new URL(url).pathname.split("/").pop() || ""
    if (method === "POST") {
      const body = init?.body ?? (input instanceof Request ? await input.clone().text() : "{}")
      const parsed = JSON.parse(String(body))
      const rows = Array.isArray(parsed) ? parsed : [parsed]
      const txid = ++tx
      queueMicrotask(() => {
        const waiters = postWaiters.get(table) ?? []
        postWaiters.delete(table)
        for (const resolve of waiters) resolve(txid)
      })
      if (heldPosts.has(table)) {
        await new Promise<void>((resolve) => {
          const list = postGates.get(table) ?? []
          list.push(resolve)
          postGates.set(table, list)
        })
      }
      return new Response(JSON.stringify(rows), {
        status: 200,
        headers: { "Content-Type": "application/json", "x-txid": String(txid) },
      })
    }
    const snapshot = table === "expense" ? expenseRows : reportRows
    while (getWaiters.length) getWaiters.shift()!()
    if (holdCrud) await new Promise<void>((resolve) => gates.push(resolve))
    return Response.json(snapshot)
  }
  return {
    fetch,
    setRows(rows: { id: string; title: string }[]) { reportRows = rows },
    setExpenseRows(rows: { id: string; title: string }[]) { expenseRows = rows },
    hold(on: boolean) { holdCrud = on },
    releaseCrud() { while (gates.length) gates.shift()!() },
    holdPost(table: string, on: boolean) {
      if (on) heldPosts.add(table)
      else heldPosts.delete(table)
    },
    releasePost(table: string) {
      const list = postGates.get(table) ?? []
      postGates.delete(table)
      while (list.length) list.shift()!()
    },
    waitForGet: () => new Promise<void>((resolve) => getWaiters.push(resolve)),
    waitForPost: (table: string) => new Promise<number>((resolve) => {
      const waiters = postWaiters.get(table) ?? []
      waiters.push(resolve)
      postWaiters.set(table, waiters)
    }),
    crud: (table = "report") => asked.filter((u) => u.includes("/crud/") && new URL(u).pathname === `/crud/${table}`).length,
    update(table = "report", row = { id: "r1", title: "april" }, txids?: number[]) {
      const queue = live.get(table)
      if (!queue?.length) throw new Error(`no live stream waiting for ${table}`)
      const answer = queue.shift()!
      answer([
        { key: `"public"."${table}"/"${row.id}"`, value: row, headers: { operation: "update", ...(txids ? { txids } : {}) } },
        { headers: { control: "up-to-date" } },
      ])
    },
    insert(table: string, row: { id: string; title: string }, txids?: number[]) {
      const queue = live.get(table)
      if (!queue?.length) throw new Error(`no live stream waiting for ${table}`)
      const answer = queue.shift()!
      answer([
        { key: `"public"."${table}"/"${row.id}"`, value: row, headers: { operation: "insert", ...(txids ? { txids } : {}) } },
        { headers: { control: "up-to-date" } },
      ])
    },
  }
}

async function signedIn(fn: (door: ReturnType<typeof server>) => Promise<void>) {
  const global = globalThis as unknown as Record<string, unknown>
  const ambient = ["document", "location", "fetch"].map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)] as const)
  const door = server()
  try {
    const doc = parseHTML("<!doctype html><html><body><main></main></body></html>").document
    Object.defineProperty(doc, "visibilityState", { configurable: true, value: "visible" })
    global.document = doc
    global.location = new URL("https://onfly.example/reports")
    global.fetch = door.fetch
    localStorage.setItem("pronto-token", JSON.stringify({ token: "t", user: { id: "u1" } }))
    await fn(door)
  } finally {
    for (const [n, d] of ambient) {
      if (d === undefined) delete global[n]
      else Object.defineProperty(globalThis, n, d)
    }
    localStorage.removeItem("pronto-token")
  }
}

const fields = [{ name: "id", type: "string" }, { name: "title", type: "string" }]
const config = (durability: "live" | "server") => ({
  tables: ["report", "expense", "report_filing"],
  carriers: FIXTURE_CARRIERS,
  read: { report: "lazy" as const },
  local: { pager: "tab" as const },
  schema: {
    report: { durability, fields },
    expense: { durability: "live" as const, fields },
    report_filing: { durability: "server" as const, fields },
    pager: { durability: "tab", fields: [{ name: "id", type: "string" }, { name: "skip", type: "int32" }] },
  },
})
// A self-embed routes the read to the server, as a paged or joined list is.
const read = { select: "*,report(*)", filter: "title=neq.x" }

describe("a signed-in server read", () => {
  it("is asked again for a reported change, and not for a stream catching up that it was taken after", async () => {
    await signedIn(async (door) => {
      const store = createStore("https://onfly.example", config("live"))
      let woken = 0
      const first = store.subscribe("report", () => { woken++ }, read)
      try {
        await store.query("report", null, read)
        await settle()
        // Taken before its stream caught up: the catch-up may carry what it missed.
        expect(woken).toBe(1)
        await store.query("report", null, read)
        await settle()
        expect(door.crud()).toBe(2)

        // The next screen subscribes to the same caught-up stream within its grace.
        first()
        const second = store.subscribe("report", () => { woken++ }, read)
        try {
          await settle()
          expect(woken).toBe(2)
          await store.query("report", null, read)
          await settle()
          expect(door.crud()).toBe(2)

          door.update()
          await settle()
          expect(woken).toBe(3)
          await store.query("report", null, read)
          await settle()
          expect(door.crud()).toBe(3)
        } finally { second() }
      } finally { await store.close() }
    })
  })

  it("re-runs over its held answer when a tab table bound for its handler moves", async () => {
    await signedIn(async (door) => {
      const store = createStore("https://onfly.example", config("live"))
      let woken = 0
      const stop = store.subscribe("report", () => { woken++ }, { ...read, reads: ["pager"] })
      try {
        await store.query("report", null, read)
        await settle()
        await store.query("report", null, read)
        await settle()
        const asked = door.crud()
        const before = woken
        await store.add("pager", [{ id: "p", skip: 20 }])
        await settle()
        expect(woken).toBeGreaterThan(before)
        await store.query("report", null, read)
        await settle()
        expect(door.crud()).toBe(asked)
      } finally {
        stop()
        await store.close()
      }
    })
  })

  it("of a request-only table is asked again when a region mounts on it, not when its bound tab table moves", async () => {
    await signedIn(async (door) => {
      const store = createStore("https://onfly.example", config("server"))
      let woken = 0
      const first = store.subscribe("report", () => { woken++ }, { ...read, reads: ["pager"] })
      try {
        await store.query("report", null, read)
        await settle()
        expect(door.crud()).toBe(1)
        await store.add("pager", [{ id: "p", skip: 20 }])
        await settle()
        expect(woken).toBeGreaterThan(0)
        await store.query("report", null, read)
        await settle()
        expect(door.crud()).toBe(1)
      } finally { first() }
      const again = store.subscribe("report", () => {}, { ...read, reads: ["pager"] })
      try {
        await store.query("report", null, read)
        await settle()
        expect(door.crud()).toBe(2)
      } finally {
        again()
        await store.close()
      }
    })
  })

  it("re-reads once when a bound synced table reports a change, and never for a bound tab table", async () => {
    await signedIn(async (door) => {
      const store = createStore("https://onfly.example", config("live"))
      const opts = { ...read, reads: ["expense", "pager"] }
      let woken = 0
      const stop = store.subscribe("report", () => { woken++ }, opts)
      try {
        await store.query("report", null, opts)
        await settle()
        // Initial read was taken before streams caught up; refresh once after catch-up.
        await store.query("report", null, opts)
        await settle()
        const settledReads = door.crud("report")
        const beforeTab = woken

        // Bound tab table still re-runs over the held answer with no request.
        await store.add("pager", [{ id: "p", skip: 20 }])
        await settle()
        expect(woken).toBeGreaterThan(beforeTab)
        await store.query("report", null, opts)
        await settle()
        expect(door.crud("report")).toBe(settledReads)

        // Bound synced table change moves the stamp and re-reads once with fresh rows.
        door.setRows([{ id: "r1", title: "may" }])
        const beforeSynced = woken
        door.update("expense", { id: "e1", title: "linked" })
        await settle()
        expect(woken).toBeGreaterThan(beforeSynced)
        await store.query("report", null, opts)
        await settle()
        expect(door.crud("report")).toBe(settledReads + 1)

        // Subsequent wake/query without another reported change serves the refreshed answer.
        const after = await store.query("report", null, opts)
        await settle()
        expect(after[0].title).toBe("may")
        expect(door.crud("report")).toBe(settledReads + 1)
      } finally {
        stop()
        await store.close()
      }
    })
  })

  it("of a server base table re-reads after this tab writes a bound server table, not a bound tab table", async () => {
    await signedIn(async (door) => {
      const store = createStore("https://onfly.example", config("server"))
      const opts = { ...read, reads: ["report_filing", "pager"] }
      let woken = 0
      const stop = store.subscribe("report", () => { woken++ }, opts)
      try {
        await store.query("report", null, opts)
        await settle()
        expect(door.crud("report")).toBe(1)

        await store.add("pager", [{ id: "p", skip: 20 }])
        await settle()
        expect(woken).toBeGreaterThan(0)
        await store.query("report", null, opts)
        await settle()
        expect(door.crud("report")).toBe(1)

        door.setRows([{ id: "r1", title: "filed" }])
        const beforeWrite = woken
        await store.add("report_filing", [{ id: "rf1", title: "linked" }])
        await settle()
        expect(woken).toBeGreaterThan(beforeWrite)
        const after = await store.query("report", null, opts)
        await settle()
        expect(door.crud("report")).toBe(2)
        expect(after[0].title).toBe("filed")
      } finally {
        stop()
        await store.close()
      }
    })
  })

  it("of a server base table re-reads after this tab writes a bound synced table, not a bound tab table", async () => {
    await signedIn(async (door) => {
      const store = createStore("https://onfly.example", config("server"))
      const opts = { ...read, reads: ["expense", "pager"] }
      let woken = 0
      const stop = store.subscribe("report", () => { woken++ }, opts)
      try {
        await store.query("report", null, opts)
        await settle()
        expect(door.crud("report")).toBe(1)

        await store.add("pager", [{ id: "p", skip: 20 }])
        await settle()
        expect(woken).toBeGreaterThan(0)
        await store.query("report", null, opts)
        await settle()
        expect(door.crud("report")).toBe(1)

        door.setRows([{ id: "r1", title: "linked" }])
        const beforeWrite = woken
        const posted = door.waitForPost("expense")
        const addPromise = store.add("expense", [{ id: "e1", title: "linked" }])
        const txid = await posted
        await settle(10)
        door.insert("expense", { id: "e1", title: "linked" }, [txid])
        await addPromise
        await settle()
        expect(woken).toBeGreaterThan(beforeWrite)
        const after = await store.query("report", null, opts)
        await settle()
        expect(door.crud("report")).toBe(2)
        expect(after[0].title).toBe("linked")
      } finally {
        stop()
        await store.close()
      }
    })
  })

  it("retires a bound dependency from both stamps and write-invalidation once its reader unsubscribes", async () => {
    await signedIn(async (door) => {
      const store = createStore("https://onfly.example", config("live"), {
        createClient: (c: Record<string, unknown>) => createMechaClient({ ...c, shapeIdleMs: 10 }),
      })
      const withBoth = { ...read, reads: ["expense", "report_filing", "pager"] }
      const withoutBounds = { ...read, reads: ["pager"] }
      const first = store.subscribe("report", () => {}, withBoth)
      const second = store.subscribe("report", () => {}, withoutBounds)
      try {
        await store.query("report", null, withBoth)
        await settle()
        await store.query("report", null, withBoth)
        await settle()
        // Drop only the binding reader so report's own stream stays caught up.
        first()
        await settle(40)

        const settledReads = door.crud("report")
        await store.add("pager", [{ id: "p", skip: 20 }])
        await settle()
        await store.query("report", null, withoutBounds)
        await settle()
        expect(door.crud("report")).toBe(settledReads)

        // Writing the retired bound server table must not evict the shared answer either.
        door.setRows([{ id: "r1", title: "after-retire-write" }])
        await store.add("report_filing", [{ id: "rf1", title: "unrelated" }])
        await settle()
        await store.query("report", null, withoutBounds)
        await settle()
        expect(door.crud("report")).toBe(settledReads)

        // Rebinding the retired dependency later must revalidate instead of trusting the old stamp.
        await store.query("report", null, { ...read, reads: ["report_filing"] })
        await settle()
        const rebound = await store.query("report", null, { ...read, reads: ["report_filing"] })
        expect(door.crud("report")).toBe(settledReads + 1)
        expect(rebound[0].title).toBe("after-retire-write")
      } finally {
        second()
        await store.close()
      }
    })
  })

  it("re-refreshes when a bound synced table changes again while the first refresh is in flight", async () => {
    await signedIn(async (door) => {
      const store = createStore("https://onfly.example", config("live"))
      const opts = { ...read, reads: ["expense", "pager"] }
      let woken = 0
      const stop = store.subscribe("report", () => { woken++ }, opts)
      try {
        await store.query("report", null, opts)
        await settle()
        await store.query("report", null, opts)
        await settle()
        const settledReads = door.crud("report")

        // First expense change triggers a held refresh returning the still-old body.
        door.hold(true)
        const refreshStarted = door.waitForGet()
        door.update("expense", { id: "e1", title: "v1" })
        await settle()
        await store.query("report", null, opts)
        await refreshStarted

        // Second expense change arrives while refresh #1 is in flight.
        door.setRows([{ id: "r1", title: "v2" }])
        door.update("expense", { id: "e1", title: "v2" })
        await settle()
        await store.query("report", null, opts)

        // Release refresh #1 (old body): follow-up refresh #2 must run automatically and fetch v2.
        const secondRefresh = door.waitForGet()
        const beforeRelease = woken
        door.hold(false)
        door.releaseCrud()
        await secondRefresh
        await settle(25)

        expect(door.crud("report")).toBe(settledReads + 2)
        expect(woken).toBeGreaterThan(beforeRelease)
        const after = await store.query("report", null, opts)
        expect(after[0].title).toBe("v2")
      } finally {
        stop()
        await store.close()
      }
    })
  })

  it("does not borrow bound stamps from a newer response when an older unbound GET finishes last", async () => {
    await signedIn(async (door) => {
      const store = createStore("https://onfly.example", config("server"))
      const withFiling = { ...read, reads: ["report_filing"] }
      const withoutFiling = { ...read }
      try {
        // Unbound GET starts first and sees the pre-command rows.
        door.hold(true)
        const oldGetStarted = door.waitForGet()
        const oldUnbound = store.query("report", null, withoutFiling)
        await oldGetStarted

        // A command commits, then a bound query refreshes and writes the cache first.
        await store.add("report_filing", [{ id: "rf1", title: "linked" }])
        door.setRows([{ id: "r1", title: "post-cmd" }])
        door.hold(false)
        const freshBound = await store.query("report", null, withFiling)
        expect(freshBound[0].title).toBe("post-cmd")

        // Now let the older unbound GET finish last; it must not stamp report_filing as current.
        door.releaseCrud()
        await oldUnbound

        // If oldUnbound did not borrow report_filing's stamp, bound query triggers a background refresh
        // instead of sticking permanently on the stale pre-command body.
        await store.query("report", null, withFiling)
        await settle()
        const after = await store.query("report", null, withFiling)
        expect(door.crud("report")).toBeGreaterThanOrEqual(3)
        expect(after[0].title).toBe("post-cmd")
      } finally {
        await store.close()
      }
    })
  })

  it("preserves bound dependencies across concurrent cold misses", async () => {
    await signedIn(async (door) => {
      const store = createStore("https://onfly.example", config("server"))
      const withFiling = { ...read, reads: ["report_filing"] }
      const withoutFiling = { ...read }
      try {
        door.hold(true)
        const pA = store.query("report", null, withFiling)
        const pB = store.query("report", null, withoutFiling)
        await settle(10)
        door.hold(false)
        door.releaseCrud()
        await Promise.all([pA, pB])
        expect(door.crud("report")).toBe(1)

        door.setRows([{ id: "r1", title: "after-filing" }])
        await store.add("report_filing", [{ id: "rf1", title: "linked" }])
        await settle()
        const after = await store.query("report", null, withFiling)
        expect(door.crud("report")).toBe(2)
        expect(after[0].title).toBe("after-filing")
      } finally {
        await store.close()
      }
    })
  })

  it("re-reads a server list strictly after a bound command commits and ignores a stale in-flight GET", async () => {
    await signedIn(async (door) => {
      const store = createStore("https://onfly.example", {
        ...config("server"),
        schema: {
          ...config("server").schema,
          expense: { durability: "server" as const, fields },
        },
      })
      const expenseOpts = { filter: "limit=5", reads: ["report_filing", "pager"] }
      let woken = 0
      const stop = store.subscribe("expense", () => { woken++ }, expenseOpts)
      try {
        // Hold a pre-command GET in flight while the command is also in flight.
        door.hold(true)
        door.holdPost("report_filing", true)
        const getStarted = door.waitForGet()
        const staleGet = store.query("expense", null, expenseOpts)
        await getStarted

        const beforeCmdWakes = woken
        const postStarted = door.waitForPost("report_filing")
        const cmd = store.add("report_filing", [{ id: "rf1", title: "vincular" }])
        await postStarted
        await settle(15)
        // Nothing re-reads while the command is still uncommitted.
        expect(woken).toBe(beforeCmdWakes)
        expect(door.crud("expense")).toBe(1)

        // Commit the command alongside its in-transaction server machine write.
        door.setExpenseRows([{ id: "e1", title: "linked" }])
        door.holdPost("report_filing", false)
        door.releasePost("report_filing")
        await cmd
        await settle(15)
        expect(woken).toBeGreaterThan(beforeCmdWakes)

        // Release the stale pre-command GET afterwards: it must not poison the cache.
        door.hold(false)
        door.releaseCrud()
        await staleGet
        await settle(10)

        const fresh = await store.query("expense", null, expenseOpts)
        expect(door.crud("expense")).toBe(2)
        expect(fresh[0].title).toBe("linked")
      } finally {
        stop()
        await store.close()
      }
    })
  })

  it("does not poll in a loop when invalidation streams are not ready", async () => {
    await signedIn(async (door) => {
      const store = createStore("https://onfly.example", config("live"))
      try {
        await store.query("report", null, read)
        await store.query("report", null, read)
        await settle(40)
        // Cold miss (1) + one background refresh (2), never a recursive retry loop.
        expect(door.crud("report")).toBe(2)
      } finally {
        await store.close()
      }
    })
  })

  it("screen passes data-read-* tables into both store.query and store.subscribe", async () => {
    const { document } = parseHTML("<!doctype html><html><body><div id='mount'></div></body></html>")
    const global = globalThis as unknown as Record<string, unknown>
    const ambient = ["document", "fetch"].map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)] as const)
    const queried: Record<string, unknown>[] = []
    const subscribed: Record<string, unknown>[] = []
    try {
      global.document = document
      global.fetch = async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith("home.html")) {
          return new Response(
            `<section class="screen" data-screen="home"><ul data-live="report" data-read-filed="report_filing?id=eq.00000000-0000-0000-0000-000000000000"><template data-item><li data-text="{title}"></li></template></ul></section>`,
          )
        }
        return new Response("")
      }
      const spyStore = {
        query: async (_table: string, _order: unknown, opts: Record<string, unknown>) => {
          queried.push(opts)
          return [{ id: "r1", title: "march" }]
        },
        subscribe: (_table: string, _fn: unknown, opts: Record<string, unknown>) => {
          subscribed.push(opts)
          return () => {}
        },
      }
      const handle = await interpretScreen(
        document.getElementById("mount"),
        "https://onfly.example/",
        { screen: "home", files: { html: "home.html", css: "home.css", handlers: [] } },
        spyStore,
        {},
        { mountUnits: false },
      )
      try {
        expect(queried.length).toBeGreaterThan(0)
        expect(subscribed.length).toBeGreaterThan(0)
        expect(queried[0].reads).toEqual(["report_filing"])
        expect(subscribed[0].reads).toEqual(["report_filing"])
      } finally {
        handle.stop()
      }
    } finally {
      for (const [n, d] of ambient) {
        if (d === undefined) delete global[n]
        else Object.defineProperty(globalThis, n, d)
      }
    }
  })
})
