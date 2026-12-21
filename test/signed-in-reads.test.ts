import { describe, expect, it } from "@test/harness"
import { parseHTML } from "linkedom"
import { createStore } from "../interpreter/data-sync.js"
import { FIXTURE_CARRIERS } from "../interpreter/fixture-types.js"

// Regression: onfly's signed-in report list was read three times per screen
// with the same bytes each time: once on mount, once when its dependency
// streams caught up, once when its pager wrote its window back to a tab
// table. A server read is asked again only when something that can move the
// server's answer was reported; anything else re-runs over the answer held.

const settle = () => new Promise((r) => setTimeout(r, 10))

function server() {
  const asked: string[] = []
  const live: ((messages: unknown[]) => void)[] = []
  let cursor = 0
  const shape = (messages: unknown[]) => new Response(JSON.stringify(messages), {
    status: 200,
    headers: {
      "electric-handle": "h1",
      "electric-offset": "0_0",
      "electric-schema": JSON.stringify({ id: { type: "text" } }),
      "electric-up-to-date": "true",
      "electric-cursor": String(++cursor),
    },
  })
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    asked.push(url)
    if (url.endsWith("/auth/shape")) return Response.json({ token: "st", where: "true", expires_in: 900 })
    if (url.includes("/electric/v1/shape")) {
      if (new URL(url).searchParams.get("live") !== "true") return shape([{ headers: { control: "up-to-date" } }])
      return await new Promise<Response>((resolve, reject) => {
        live.push((messages) => resolve(shape(messages)))
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true })
      })
    }
    return Response.json([{ id: "r1", title: "march" }])
  }
  return {
    fetch, live,
    crud: () => asked.filter((u) => u.includes("/crud/")).length,
    update() {
      const answer = live.shift()!
      answer([{ key: '"public"."report"/"r1"', value: { id: "r1", title: "april" }, headers: { operation: "update" } }, { headers: { control: "up-to-date" } }])
    },
  }
}

async function signedIn(fn: (door: ReturnType<typeof server>) => Promise<void>) {
  const global = globalThis as unknown as Record<string, unknown>
  const ambient = ["document", "location", "fetch"].map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)] as const)
  const door = server()
  try {
    global.document = parseHTML("<!doctype html><html><body><main></main></body></html>").document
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
  tables: ["report"],
  carriers: FIXTURE_CARRIERS,
  read: { report: "lazy" as const },
  local: { pager: "tab" as const },
  schema: {
    report: { durability, fields },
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
})
