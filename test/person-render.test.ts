import { afterAll, beforeAll, describe, expect, it } from "@test/harness"
import { parseHTML } from "linkedom"
import { createPersonRenderer } from "../server/person.ts"
import { type Ask, personApp, SCREEN } from "./person-fixture.ts"

type App = Awaited<ReturnType<typeof personApp>>
const GATE = /<style id="pronto-gate">[^<]*<\/style>/
const carried = (html: string) => JSON.parse(parseHTML(html).document.getElementById("pronto-reads")?.textContent ?? "null")

// Serializing a parsed document may reorder a tag's attributes.
const settled = (html: string) => html.replace(GATE, "").replace(/<(\w+) ([^>]*)>/g, (_, tag, attrs) => `<${tag} ${(attrs.match(/[\w-]+(="[^"]*")?/g) ?? []).sort().join(" ")}>`)

describe("a signed-in person's first rows", () => {
  let app: App
  let before: (ask: Ask) => Promise<Response | void> = async () => {}
  let door: (req: Request) => Promise<Response | void> = async () => {}
  beforeAll(async () => { app = await personApp({ limitMs: 700, before: (ask) => before(ask), door: (req) => door(req) }) })
  afterAll(() => app.close())
  /** Reads on until `text` has arrived, answering everything so far. */
  const reading = (res: Response) => {
    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let html = ""
    return async (text: string) => {
      while (!html.includes(text)) {
        const { value, done } = await reader.read()
        if (done) throw new Error(`ended before ${text}`)
        html += decoder.decode(value, { stream: true })
      }
      return html
    }
  }
  const logged = async (count: number) => {
    for (let i = 0; i < 100 && app.log().split("firstRows").length <= count; i++) await new Promise((r) => setTimeout(r, 10))
    return app.log()
  }

  it("draws the person's rows, shows them without the gate and carries the answers", async () => {
    before = async () => {}
    const res = await app.open("ana")
    const html = await res.text()
    expect(res.headers.get("cache-control")).toBe("private, no-store")
    expect(res.headers.get("vary")).toBe("Cookie")
    expect(GATE.test(app.frame)).toBe(true)
    expect(GATE.test(html)).toBe(false)
    const { document } = parseHTML(html)
    expect(document.querySelector(".member")?.textContent).toBe("member of ana")
    expect(document.querySelector(".duty")?.textContent).toBe("duty of ana")
    expect(JSON.stringify(carried(html))).toContain("member of ana")
    expect([...document.querySelectorAll("[data-drawn-for]")].map((el: Element) => [el.getAttribute("data-live"), el.getAttribute("data-drawn-for")])).toEqual([["member", "ana"]])
    expect(html.match(/<\/html>/g)?.length).toBe(1)
  })

  it("sends the frame before the session is known, and a region before the next is read", async () => {
    const session = Promise.withResolvers<void>()
    const duty = Promise.withResolvers<void>()
    before = ({ table }) => table === "session" ? session.promise : table === "duty" ? duty.promise : Promise.resolve()
    const res = await app.open("ana")
    const through = reading(res)
    expect(await through("<h1>Household</h1>")).not.toContain("of ana")
    session.resolve()
    expect(await through("member of ana")).not.toContain("duty of ana")
    duty.resolve()
    expect(await through("</html>")).toContain("duty of ana")
  })

  // Every read of both renders is held until the other's has been asked, so a
  // render that took its identity from the process would read as whoever was
  // named last.
  it("keeps two people's interleaved renders apart", async () => {
    for (let round = 0; round < 5; round++) {
      app.asks.length = 0
      const gates: Record<string, { all: PromiseWithResolvers<void>; count: number }> = {}
      before = ({ table }) => {
        const gate = gates[table] ??= { all: Promise.withResolvers<void>(), count: 0 }
        if (++gate.count === 2) gate.all.resolve()
        return gate.all.promise
      }
      const pages = await Promise.all(["ana", "bea"].map(async (who) => (await app.open(who)).text()))
      for (const [i, who, other] of [[0, "ana", "bea"], [1, "bea", "ana"]] as const) {
        const { document } = parseHTML(pages[i])
        expect(document.querySelector(".member")?.textContent).toBe(`member of ${who}`)
        expect(document.querySelector(".duty")?.textContent).toBe(`duty of ${who}`)
        expect(JSON.stringify(carried(pages[i]))).toContain(`duty of ${who}`)
        expect(pages[i]).not.toContain(`of ${other}`)
      }
      expect(app.asks.map(({ who, table }) => `${table} ${who}`).sort()).toEqual(["duty ana", "duty bea", "member ana", "member bea"])
    }
  })

  it("joins no render to another and keeps none", async () => {
    before = async () => {}
    app.asks.length = 0
    await Promise.all([1, 2].map(async () => (await app.open("ana")).text()))
    await (await app.open("ana")).text()
    expect(app.asks.filter(({ table }) => table === "member").length).toBe(3)
  })

  it("passes the session to the exchange and the token to the reads, never the cookie", async () => {
    app.asks.length = 0
    let exchanged: string | null = ""
    before = async ({ table, cookie }) => { if (table === "session") exchanged = cookie }
    const res = await fetch(`${app.renderer}/`, { headers: { cookie: "other=1; __Host-mecha_session=ana; mecha_session_hint=1", authorization: "Bearer nobody" } })
    expect(await res.text()).toContain("member of ana")
    expect(exchanged).toBe("__Host-mecha_session=ana")
    expect(app.asks.map(({ cookie }) => cookie)).toEqual([null, null])
  })

  it("answers a request without a session with the release's own document", async () => {
    const res = await app.open()
    expect(await res.text()).toBe(app.frame)
    expect(res.headers.get("cache-control")).toBe("private, no-store")
  })

  it("answers only the declared address", async () => {
    for (const path of ["/other", "/nowhere"]) {
      const res = await fetch(`${app.renderer}${path}`, { headers: { cookie: "__Host-mecha_session=ana" } })
      await res.body?.cancel()
      expect(res.status).toBe(404)
    }
  })

  const failures: [string, string, (ask: Ask) => Promise<Response | void>, string][] = [
    ["an expired session", "expired", async () => {}, "the session exchange answered 401"],
    ["a failed first read", "ana", async ({ table }) => table === "member" ? new Response("member of ana", { status: 500 }) : undefined, "reading member answered 500"],
    ["a session slower than the limit", "ana", ({ table }) => new Promise<void>((r) => setTimeout(r, table === "session" ? 900 : 0)), "the time limit passed"],
  ]
  for (const [name, who, refuse, reason] of failures) {
    it(`sends the frame alone after ${name}, and says so without naming anyone`, async () => {
      before = refuse
      const from = app.log().split("firstRows").length
      const html = await (await app.open(who)).text()
      expect(GATE.test(html)).toBe(false)
      expect(settled(html)).toBe(settled(app.frame))
      const line = (await logged(from)).split("\n").filter((l) => l.includes("firstRows")).at(-1)!
      expect(JSON.parse(line).firstRows).toMatchObject({ screen: "home", reason, sent: 0 })
      expect(line).not.toMatch(/ana|expired|eyJ|crud|Bearer|__Host/)
    })
  }

  it("keeps the regions already sent when a later read fails, and carries no answer", async () => {
    const sent = Promise.withResolvers<void>()
    before = async ({ table }) => {
      if (table !== "duty") return
      await sent.promise
      return new Response(null, { status: 503 })
    }
    const through = reading(await app.open("ana"))
    // Named by then, whatever becomes of the rest.
    expect(await through("member of ana")).toContain('data-drawn-for="ana"')
    sent.resolve()
    const html = await through("</html>")
    const { document } = parseHTML(html)
    expect(document.querySelector(".member")?.textContent).toBe("member of ana")
    expect(document.querySelector(".duty")).toBe(null)
    expect(document.querySelectorAll("[data-live='duty']").length).toBe(1)
    expect(document.getElementById("pronto-reads")).toBe(null)
    expect(html.trimEnd().endsWith("</html>")).toBe(true)
  })

  // A deploy moves the screen's template under a running renderer. The stream
  // refuses it at the first region, while that region's read is still out;
  // heard only once the read came back, the refusal kept the page waiting for
  // it, or for the time limit.
  it("ends with the frame, and goes on serving, when the template moved and a read is out", async () => {
    const read = Promise.withResolvers<void>()
    before = ({ table }) => table === "member" ? read.promise : Promise.resolve()
    door = async (req) => {
      if (!new URL(req.url).pathname.endsWith("/screens/home.html")) return
      return new Response(SCREEN.replace("Household", "Homestead"), { headers: { "content-type": "text/html" } })
    }
    const from = app.log().split("firstRows").length
    const started = performance.now()
    const html = await (await app.open("ana")).text()
    expect(performance.now() - started).toBeLessThan(500)
    expect(settled(html)).toBe(settled(app.frame))
    expect(await logged(from)).toContain("the frame was made from another template")
    read.resolve()
    door = before = async () => {}
    expect(await (await app.open("bea")).text()).toContain("duty of bea")
  })

  // A parser quotes what it could not read, the screen logs its own errors, and
  // a list left without its rows says there are none.
  it("sends the frame alone after an answer it cannot read, and logs no part of it", async () => {
    before = async ({ table }) => table === "member" ? new Response("[secret-of-ana", { headers: { "content-type": "application/json" } }) : undefined
    const from = app.log().split("firstRows").length
    const html = await (await app.open("ana")).text()
    const log = await logged(from)
    expect(log).not.toMatch(/secret/)
    expect(log).toContain("reading member answered no JSON")
    expect(settled(html)).toBe(settled(app.frame))
    before = async () => {}
  })

  it("goes on serving after a reader leaves midway", async () => {
    before = ({ table }) => new Promise((r) => setTimeout(r, table === "member" ? 200 : 0))
    const leave = new AbortController()
    const reader = (await app.open("ana", leave.signal)).body!.getReader()
    await reader.read()
    leave.abort()
    await reader.closed.catch(() => {})
    before = async () => {}
    expect(await (await app.open("bea")).text()).toContain("duty of bea")
  })
})

// The browser sends a person the entry rpc does not admit elsewhere, so a page
// that waited for nothing would have shown and carried their rows by then.
describe("a signed-in person's first rows, where an entry role is asked", () => {
  let app: App
  let before: (ask: Ask) => Promise<Response | void> = async () => {}
  beforeAll(async () => { app = await personApp({ limitMs: 700, entry: { rpc: "entry_role", admit: "manager", redirect: "/other" }, before: (ask) => before(ask) }) })
  afterAll(() => app.close())
  const refusal = async (from: number) => {
    for (let i = 0; i < 100 && app.log().split("firstRows").length <= from; i++) await new Promise((r) => setTimeout(r, 10))
    return JSON.parse(app.log().split("\n").filter((l) => l.includes("firstRows")).at(-1)!).firstRows
  }
  /** Answers the rpc only once both regions have been read. */
  const afterReads = (answer?: Response) => {
    const read = Promise.withResolvers<void>()
    const seen = new Set<string>()
    return async ({ table }: Ask) => {
      if (table === "rpc") {
        await read.promise
        return answer
      }
      if (seen.add(table).has("member") && seen.has("duty")) read.resolve()
    }
  }

  it("draws an admitted person's rows, asking as them beside the reads", async () => {
    app.asks.length = 0
    before = afterReads()
    const html = await (await app.open("ana")).text()
    const { document } = parseHTML(html)
    expect(document.querySelector(".member")?.textContent).toBe("member of ana")
    expect(document.querySelector(".duty")?.textContent).toBe("duty of ana")
    expect(JSON.stringify(carried(html))).toContain("duty of ana")
    expect(app.asks.map(({ who, table, cookie }) => `${table} ${who} ${cookie}`).sort()).toEqual(["duty ana null", "member ana null", "rpc ana null"])
  })

  for (const [name, who, answer, reason] of [
    ["another role", "cleo", undefined, "the entry check does not admit this session"],
    ["an entry check that fails", "ana", () => new Response("manager", { status: 500 }), "the entry check answered 500"],
  ] as const) {
    it(`sends the frame alone for ${name}, with every region already drawn`, async () => {
      const from = app.log().split("firstRows").length
      before = afterReads(answer?.())
      const html = await (await app.open(who)).text()
      expect(html).not.toContain(`of ${who}`)
      expect(carried(html)).toBe(null)
      expect(settled(html)).toBe(settled(app.frame))
      expect(await refusal(from)).toMatchObject({ reason, sent: 0 })
    })
  }

  it("sends the frame alone to more people than the queue holds, and goes on serving", async () => {
    const from = app.log().split("firstRows").length
    before = ({ table }) => new Promise((r) => setTimeout(r, table === "session" ? 0 : 300))
    await Promise.all(Array.from({ length: 30 }, async () => (await app.open("ana")).text()))
    await refusal(from)
    expect(app.log()).toContain("too many pages waiting to be drawn")
    before = async () => {}
    expect(await (await app.open("bea")).text()).toContain("duty of bea")
  })

  it("counts the entry check within the limit", async () => {
    const from = app.log().split("firstRows").length
    before = ({ table }) => new Promise((r) => setTimeout(r, table === "rpc" ? 1000 : 0))
    expect(settled(await (await app.open("ana")).text())).toBe(settled(app.frame))
    expect(await refusal(from)).toMatchObject({ reason: "the time limit passed", sent: 0 })
  })
})

it("gives up its place as soon as the reader leaves", async () => {
  const asked = Promise.withResolvers<void>()
  let waits = true
  const app = await personApp({ queue: 1, before: async ({ table }) => {
    if (table !== "session" || !waits) return
    asked.resolve()
    await new Promise((r) => setTimeout(r, 3000))
  } })
  try {
    const leave = new AbortController()
    const res = await app.open("ana", leave.signal)
    await asked.promise
    waits = false
    leave.abort()
    await res.text().catch(() => {})
    await new Promise((r) => setTimeout(r, 200))
    expect(await (await app.open("bea")).text()).toContain("duty of bea")
  } finally {
    await app.close()
  }
})

// An entry's `data-home` gives a screen `/` beside its own address.
it("draws a home screen at the root and at its own address, each over its own frame", async () => {
  const app = await personApp({ home: "home", path: "/house" })
  try {
    for (const at of ["/", "/house"]) {
      expect(await (await app.open("ana", undefined, at)).text()).toContain("duty of ana")
      const frame = await (await fetch(`${app.origin}${at}`)).text()
      expect(await (await app.open(undefined, undefined, at)).text()).toBe(frame)
    }
  } finally {
    await app.close()
  }
})

it("starts where another home displaces its screen", async () => {
  const app = await personApp({ home: "other" })
  try {
    const res = await app.open("ana")
    await res.body?.cancel()
    expect(res.status).toBe(404)
  } finally {
    await app.close()
  }
})

// Drawing holds the thread, so the limit's timer cannot fire until it is done.
it("sends no row drawn past the limit, however busy the renderer was", async () => {
  const door = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, () => Response.json({ token: "t", user: { id: "ana" } }))
  const head = `<head><meta name="pronto-cas" content="c"></head>`
  const limitMs = 300
  const reported: { reason: string }[] = []
  try {
    const render = await createPersonRenderer({
      door: `http://127.0.0.1:${door.addr.port}`, limitMs, queue: 1, concurrency: 1,
      route: () => ({ route: { screen: "home", path: "/" }, params: {} }),
      frames: new Map([["/ undefined", `${head}<style id="pronto-gate"></style>`]]),
      pieces: () => Promise.resolve([{ at: "", text: head }, { at: "rows", text: "waiting" }, { at: "end", text: "." }]),
      admits: () => true,
      name: (region) => region,
      report: (event) => reported.push(event),
      draw: ({ onChunk, onMark }) => {
        onChunk(head)
        onMark("rows")
        const until = performance.now() + limitMs + 50
        while (performance.now() < until);
        onChunk("late")
        onMark("end")
        return Promise.resolve("")
      },
    })
    const html = await (await render(new Request("http://app.test/", { headers: { cookie: "__Host-mecha_session=ana" } }))).text()
    expect(html).toBe(`${head}waiting.`)
    expect(reported.map((event) => event.reason)).toEqual(["the time limit passed"])
  } finally {
    await door.shutdown()
  }
})

// A sidecar gives the renderer its door under a path the browser never sees.
it("carries answers under the address the browser asks, where the door has a path", async () => {
  const app = await personApp({ doorPath: "/v1.0/invoke/caddy/method" })
  try {
    const html = await (await app.open("ana")).text()
    expect(parseHTML(html).document.querySelector(".duty")?.textContent).toBe("duty of ana")
    const keys = Object.keys(carried(html))
    expect(keys.length).toBe(2)
    for (const key of keys) expect(key).toMatch(/^\/crud\/(member|duty)\?/)
  } finally {
    await app.close()
  }
})

// Exchanges and entry checks are the auth service's and the database's work, so
// a burst of openings must not reach them past what the renderer will draw.
it("asks nothing for a person past a full queue, whose page is the frame", async () => {
  const exchange = Promise.withResolvers<void>()
  const reached = Promise.withResolvers<void>()
  const asked: string[] = []
  const app = await personApp({
    queue: 1, entry: { rpc: "entry_role", admit: "manager", redirect: "/other" },
    before: async ({ table, cookie, who }) => {
      asked.push(`${table} ${cookie ?? who}`)
      if (table !== "session") return
      reached.resolve()
      await exchange.promise
    },
  })
  try {
    const first = app.open("ana")
    await reached.promise
    const html = await (await app.open("bea")).text()
    expect(settled(html)).toBe(settled(app.frame))
    expect(asked).toEqual(["session __Host-mecha_session=ana"])
    exchange.resolve()
    expect(await (await first).text()).toContain("duty of ana")
    expect(asked.some((ask) => ask.includes("bea"))).toBe(false)
  } finally {
    exchange.resolve()
    await app.close()
  }
})
