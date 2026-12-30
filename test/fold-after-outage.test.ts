import { describe, expect, it } from "@test/harness"
import { parseHTML } from "linkedom"
import "../interpreter/vendor/ses.umd.min.js"
import { ensureSes } from "../interpreter/jessie.js"
import { createStore } from "../interpreter/data-sync.js"
import { FIXTURE_CARRIERS } from "../interpreter/fixture-types.js"
import { Unanswered } from "../interpreter/fragment.js"
import { interpretScreen } from "../interpreter/screen.js"

await ensureSes()

// A list drawn from what a fold writes, the fold reading a table beside its
// own: `reads` is how the region declares it.
const sourceOf = (reads: string, filter = "") =>
  `<div data-live="source" ${filter} data-on-mutation="page" ${reads}><template data-item><span hidden></span></template></div>`
const screenOf = (source: string) => `<section class="screen" data-screen="list">
  ${source}
  <ul data-live="row"><template data-item><li data-text="{label}"></li></template></ul>
</section>`
const PAGE = `({ context }) => ({ updates: context.items.map((item) =>
  ({ op: "put", entity: "row", id: item.id, row: { label: item.value + context.rows.option[0].suffix } })) })`

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** The screen over a store whose option table is a seed file. `line` is up or
 * down, and `seeds` and `folds` what each attempt at the file, and each read
 * of the fold's world, met. */
async function withScreen(
  { source = sourceOf('data-reads="option"'), page = PAGE, up, refused = false, rows = {}, opts = {} }:
    { source?: string; page?: string; up: boolean; refused?: boolean; opts?: object; rows?: Record<string, Record<string, unknown>> },
  run: (at: { line: { up: boolean }; seeds: string[]; folds: () => number; shown: () => string[]; state: () => string | null; handle: any; store: any }) => Promise<void>,
) {
  const ambient = { document: globalThis.document, fetch: globalThis.fetch, localStorage: globalThis.localStorage }
  const { document } = parseHTML("<html><head></head><body><div id='app'></div></body></html>")
  const line = { up }
  const seeds: string[] = []
  let folds = 0
  const files: Record<string, string> = { "list.html": screenOf(source), "list.css": "", "page.js": page }
  Object.assign(globalThis, {
    document,
    localStorage: { getItem: () => null },
    fetch: (url: URL | string) => {
      const path = new URL(String(url), "http://localhost/").pathname
      if (!path.endsWith("option.jsonl")) return Promise.resolve(new Response(files[path.slice(1)]))
      if (refused) return Promise.resolve(new Response("no", { status: 403 }))
      seeds.push(line.up ? "answered" : "lost")
      return line.up ? Promise.resolve(new Response('{"id":"o","suffix":"!"}\n')) : Promise.reject(new TypeError("Failed to fetch"))
    },
  })
  const store = createStore("http://localhost", {
    carriers: FIXTURE_CARRIERS,
    local: { source: "tab", option: "tab", row: "tab", parent: "tab" },
    seedFiles: { option: "seed/option.jsonl" },
  })
  const query = store.query.bind(store)
  store.query = ((table: string, ...rest: unknown[]) => {
    if (table === "option") folds += 1
    return (query as any)(table, ...rest)
  }) as typeof store.query
  await store.write("source", [{ key: "s1", row: { value: "one", parent: "p1" } }, ...Object.entries(rows).map(([key, row]) => ({ key, row }))])
  await store.write("parent", [{ key: "p1", row: {} }])
  const handle = await interpretScreen(document.getElementById("app"), "http://localhost/",
    { screen: "list", files: { html: "list.html", css: "list.css", handlers: ["page.js"] } }, store, {}, opts)
  try {
    await run({
      line, seeds, handle, store,
      folds: () => folds,
      shown: () => [...document.querySelectorAll("li")].map((li) => li.textContent),
      state: () => document.querySelector(".screen")!.getAttribute("data-state"),
    })
  } finally {
    handle.stop()
    await store.close()
    Object.assign(globalThis, ambient)
  }
}

// Regression: a fold runs when its own rows change, and a read it lost to a
// dropped connection changes none of them. The file it wanted was fetched
// again and nothing folded over it, so the list stayed empty, under the
// shell's error, until a reload. What a fold reads is its region's to ask
// again, so it ends with the region, and pauses with the screen.
describe("a fold that lost a read", () => {
  it("folds again when the line is back, and says the outage until then", () =>
    withScreen({ up: false }, async ({ line, seeds, shown, state, handle }) => {
      await pause(2300)
      expect(seeds).toEqual(["lost", "lost"])
      expect(shown()).toEqual([])
      expect(state()).toBe("network-error")
      line.up = true
      for (let i = 0; i < 300 && shown().length === 0; i++) await pause(20)
      expect(shown()).toEqual(["one!"])
      expect(seeds).toEqual(["lost", "lost", "answered"])
      expect(state()).toBe("populated")
      // The outage is over, so nothing is left for the shell to report.
      await handle.settle()
    }))

  it("does not hold the screen's settling, or its rows, for the outage", () =>
    withScreen({ up: false }, async ({ handle, state, store }) => {
      await handle.settle()
      expect(state()).toBe("network-error")
      await store.write("row", [{ key: "r0", row: { label: "own" } }])
      await pause(50)
      expect(state()).toBe("network-error")
    }))

  it("folds for the row on show, not for one removed meanwhile", () => {
    const nested = `<ul data-live="parent"><template data-item><li class="parent">${
      sourceOf('data-reads="option"', 'data-filter="parent=eq.{id}"')}</li></template></ul>`
    return withScreen({ source: nested, up: false, rows: { s2: { value: "two", parent: "p2" } } }, async ({ line, store }) => {
      await pause(100)
      await store.drop("parent", ["p1"])
      await store.write("parent", [{ key: "p2", row: {} }])
      await pause(100)
      line.up = true
      const labels = async () => (await store.query("row", null, {})).map((r: any) => r.label)
      for (let i = 0; i < 300 && (await labels()).length === 0; i++) await pause(20)
      expect(await labels()).toEqual(["two!"])
    })
  })

  it("folds for every region that shares its handler and reads", () => {
    const nested = `<ul data-live="parent"><template data-item><li class="parent">${
      sourceOf('data-reads="option"', 'data-filter="parent=eq.{id}"')}</li></template></ul>`
    const rows = { s2: { value: "two", parent: "p2" }, s3: { value: "three", parent: "p3" } }
    return withScreen({ source: nested, up: false, rows }, async ({ line, store, state }) => {
      await store.write("parent", ["p2", "p3"].map((key) => ({ key, row: {} })))
      await pause(200)
      line.up = true
      await pause(4500)
      const labels = (await store.query("row", null, {})).map((r: any) => r.label).sort()
      expect(labels).toEqual(["one!", "three!", "two!"])
      expect(state()).toBe("populated")
    })
  })

  // The browser drops a page's reads as it puts the page away for a back press.
  it("folds at once on a return to a page whose read was dropped", () =>
    withScreen({ up: true }, async ({ store, shown, state, handle }) => {
      await handle.settle()
      await store.drop("option", ["o"])
      let drop!: (err: Error) => void
      const query = store.query
      let held = true
      store.query = (table: string, ...rest: unknown[]) => {
        if (table !== "option" || !held) return query(table, ...rest)
        held = false
        return new Promise((_, reject) => (drop = reject))
      }
      await store.write("option", [{ key: "o", row: { suffix: "?" } }])
      await store.write("source", [{ key: "s2", row: { value: "two" } }])
      await pause(50)
      const leaves = Object.assign(new Event("pagehide"), { persisted: true })
      globalThis.dispatchEvent(leaves)
      globalThis.dispatchEvent(new Event("pageshow"))
      await pause(50)
      drop(new Unanswered("dropped"))
      await pause(300)
      expect(shown()).toEqual(["one?", "two?"])
      expect(state()).toBe("populated")
    }))

  it("folds a change that waited behind another region, after two failures of its own", () => {
    const source = ["a", "b"].map((id) => sourceOf('data-reads="option"', `id="${id}" data-filter="parent=eq.${id}"`)).join("")
    // Region a writes its own row and then fails, for as long as the row is bad.
    const page = `({ context, event }) => {
      if (event.type === "fail") throw new Error("bad row");
      const [item] = context.items;
      if (!item) return {};
      if (item.bad) return { updates: [{ op: "put", id: item.id, row: { parent: "a", bad: true, n: item.n + 1 } }], then: { type: "fail" } };
      return { updates: [{ op: "put", entity: "row", id: item.id, row: { label: item.id } }] };
    }`
    return withScreen({ source, page, up: true }, async ({ store }) => {
      await pause(50)
      const query = store.query
      let release: (() => void) | undefined
      let reads = 0
      // Two runs of a, each reading again to fail. b is woken in the second,
      // so the seat is never idle, and its read is the fifth.
      store.query = async (table: string, ...rest: unknown[]) => {
        if (table === "option") {
          reads += 1
          if (reads === 4) {
            await store.write("source", [{ key: "sb", row: { parent: "b" } }])
            await pause(30)
          }
          if (reads === 5) await new Promise<void>((resolve) => (release = resolve))
        }
        return query(table, ...rest)
      }
      await store.write("source", [{ key: "sa", row: { parent: "a", bad: true, n: 0 } }])
      for (let i = 0; i < 100 && !release; i++) await pause(10)
      await store.write("source", [{ key: "sa", row: { parent: "a", bad: false } }])
      await pause(30)
      release!()
      await pause(100)
      expect((await query("row", null, {})).map((r: any) => r.id).sort()).toEqual(["sa", "sb"])
    })
  })

  it("keeps its outage while the screen may not fold", () => {
    let active = true
    return withScreen({ up: false, opts: { mutationActive: () => active } }, async ({ line, shown, state }) => {
      await pause(100)
      active = false
      line.up = true
      await pause(2300)
      expect(state()).toBe("network-error")
      active = true
      for (let i = 0; i < 300 && shown().length === 0; i++) await pause(20)
      expect(shown()).toEqual(["one!"])
      expect(state()).toBe("populated")
    })
  })

  it("is not answered for by an older read, of the row it had before", () => {
    const source = `<div data-live="source" data-on-mutation="page" data-read-option="option?grp=eq.{grp}"><span data-text="{grp}"></span></div>`
    return withScreen({ source, up: true }, async ({ store, shown, state }) => {
      await store.write("option", [{ key: "o1", row: { grp: "g1", suffix: "1" } }, { key: "o2", row: { grp: "g2", suffix: "2" } }])
      const query = store.query
      let release!: () => void
      let lose = true
      store.query = (table: string, order: unknown, opts: any) => {
        if (table === "option" && opts.filter === "grp=eq.g1") return new Promise((resolve) => (release = () => resolve(query(table, order, opts))))
        if (table === "option" && opts.filter === "grp=eq.g2" && lose) {
          lose = false
          return Promise.reject(new Unanswered("dropped"))
        }
        return query(table, order, opts)
      }
      await store.write("source", [{ key: "s1", row: { value: "one", grp: "g1" } }])
      await pause(50)
      await store.write("source", [{ key: "s1", row: { value: "one", grp: "g2" } }])
      await pause(50)
      release()
      await pause(50)
      expect(state()).toBe("network-error")
      await pause(2300)
      expect(shown()).toEqual(["one2"])
      expect(state()).toBe("populated")
    })
  })

  it("fails a document, which is drawn once", async () => {
    const ran = withScreen({ up: false, opts: { settleInitial: true } }, ({ handle }) => handle.settle())
    await expect(ran).rejects.toThrow(/Failed to fetch/)
  })

  it("lets the outage of its rows end while a long run goes on", () =>
    withScreen({
      up: true,
      page: `({ event }) => event.type === "mutation" ? { then: { type: "later", delay: 6000 } } : {}`,
    }, async ({ state, store }) => {
      await pause(100)
      const query = store.query
      let lose = true
      store.query = (table: string, ...rest: unknown[]) => {
        if (table !== "source" || !lose) return query(table, ...rest)
        lose = false
        return Promise.reject(new TypeError("Failed to fetch"))
      }
      await store.write("source", [{ key: "s2", row: { value: "two" } }])
      await pause(100)
      expect(state()).toBe("network-error")
      await pause(2300)
      expect(state()).not.toBe("network-error")
    }))

  it("asks nothing while the screen is paused, and folds on return", () =>
    withScreen({ up: false }, async ({ line, seeds, shown, state, handle }) => {
      await pause(100)
      handle.pause()
      const asked = seeds.length
      await pause(2500)
      expect(seeds.length).toBe(asked)
      line.up = true
      await handle.resume()
      await pause(100)
      expect(shown()).toEqual(["one!"])
      expect(state()).toBe("populated")
    }))

  for (const [name, broken] of Object.entries({
    "its own code fails": { page: `() => { throw new Error("the fold's own mistake") }` },
    "its read is refused": { refused: true },
  })) {
    it(`is not run again where ${name}`, () =>
      withScreen({ ...broken, up: true }, async ({ folds, handle }) => {
        await pause(100)
        const ran = folds()
        await pause(2300)
        expect(folds()).toBe(ran)
        await expect(handle.settle()).rejects.toThrow(/mistake|403/)
      }))
  }
})

describe("a server read's failure", () => {
  const base = { carriers: FIXTURE_CARRIERS, tables: ["item"] }
  async function failure(cfg: object, answer: (url: URL, init?: RequestInit) => Response | Promise<Response>) {
    const ambient = { fetch: globalThis.fetch, localStorage: globalThis.localStorage }
    Object.assign(globalThis, {
      localStorage: { getItem: () => JSON.stringify({ token: "t", user: { id: "u1" } }) },
      fetch: async (input: RequestInfo | URL, init?: RequestInit) => await answer(new URL(String(input), "http://localhost/"), init),
    })
    const store = createStore("http://localhost", { ...base, ...cfg } as never)
    try {
      return await store.query("item", null, { filter: "owner=eq.u1", current: true }).then(() => undefined, (err: unknown) => err)
    } finally {
      await store.close()
      Object.assign(globalThis, ambient)
    }
  }
  const cut = (status: number) => new Response(new ReadableStream({ start: (c) => c.error(new TypeError("cut off")) }), { status })
  const fields = [{ name: "id", type: "string", pk: true }, { name: "owner", type: "string" }]
  const server = { schema: { item: { durability: "server", fields } } }

  for (const [name, answer, lost] of [
    ["a dropped line", () => { throw new TypeError("Failed to fetch") }, true],
    ["a failing server", () => new Response("", { status: 503 }), true],
    ["a failing server cut off", () => cut(502), true],
    ["an answer cut off", () => cut(200), true],
    ["a refusal", () => new Response("no", { status: 403 }), false],
  ] as [string, () => Response, boolean][]) {
    it(`${lost ? "is" : "is not"} an outage for ${name}`, async () => {
      const err = await failure(server, answer)
      expect(err).toBeInstanceOf(Error)
      expect(err instanceof Unanswered).toBe(lost)
    })
  }

  it("is not one while the database asks for the read to be sent again", async () => {
    let sent = 0
    const err = await failure(server, () => ++sent === 1 ? Response.json({ code: "40001" }, { status: 500 }) : Response.json([]))
    expect(err).toBe(undefined)
    expect(sent).toBe(2)
  })

  // The client's own error for a refused token carries no status.
  it("is not an outage for a lazy table whose token is refused", async () => {
    let mints = 0
    const headers = {
      "electric-offset": "0_0", "electric-handle": "h", "electric-cursor": "1",
      "electric-schema": JSON.stringify({ id: { type: "text" }, owner: { type: "text" } }),
    }
    const err = await failure({
      read: { item: "lazy" }, access: { item: { scope: "private", owner: "owner" } }, schema: { item: { durability: "live", fields } },
    }, (url, init) => {
      if (url.pathname === "/auth/shape") {
        return ++mints === 1 ? Response.json({ token: "s", where: "true", expires_in: 900 }) : new Response("no", { status: 403 })
      }
      if (url.searchParams.has("subset__where")) return new Response("expired", { status: 401 })
      if (url.searchParams.get("live") === "true") {
        return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true }))
      }
      return Response.json([{ headers: { control: "up-to-date", global_last_seen_lsn: "0" } }], { headers })
    })
    expect(String(err)).toMatch(/a subset of item failed/)
    expect(err).not.toBeInstanceOf(Unanswered)
  })
})
