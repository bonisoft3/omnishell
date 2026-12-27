import { describe, expect, it } from "@test/harness"
import { parseHTML } from "linkedom"
import "../interpreter/vendor/ses.umd.min.js"
import { ensureSes } from "../interpreter/jessie.js"
import { createStore } from "../interpreter/data-sync.js"
import { FIXTURE_CARRIERS } from "../interpreter/fixture-types.js"
import { activateScreenStyle, interpretScreen, prefetchScreen } from "../interpreter/screen.js"

await ensureSes()

const chart = `<section class="screen" data-screen="chart">
  <div data-live="chart" data-filter="id=eq.c" data-empty-row='{"id":"c","series":"empty"}'
       data-on-mutation="seed" data-read-stored="chart?id=eq.c">
    <p class="series" data-text="{series}"></p>
    <div data-live="point" data-on-mutation="fold" data-read-chart="chart?id=eq.c">
      <template data-item><span hidden></span></template>
    </div>
  </div>
</section>`
const seed = `({ context }) => ({ updates: context.rows.stored.length ? [] :
  [{ op: "put", id: "c", row: { series: "empty" } }] })`
const fold = `({ context }) => {
  const view = context.rows.chart[0];
  const series = context.items.map(p => p.value).join(",");
  return { updates: !view || view.series === series ? [] :
    [{ op: "patch", entity: "chart", id: view.id, row: { series } }] };
}`

async function boot(html = chart, handlers: Record<string, string> = { seed, fold }, prepare?: (store: any) => void, storeOpts?: Record<string, unknown>) {
  const ambient = { document: globalThis.document, fetch: globalThis.fetch, localStorage: globalThis.localStorage }
  const { document } = parseHTML("<html><head></head><body><div id='app'></div></body></html>")
  globalThis.document = document as any
  globalThis.localStorage = { getItem: () => null } as any
  const files: Record<string, string> = { "chart.html": html, "chart.css": "" }
  for (const [name, body] of Object.entries(handlers)) files[`${name}.js`] = body
  globalThis.fetch = ((url: URL | string) => {
    const file = files[new URL(String(url), "http://localhost/").pathname.slice(1)]
    if (file === undefined) throw new Error(`unexpected fetch ${url}`)
    return Promise.resolve(new Response(file))
  }) as typeof fetch
  const store = createStore("", { carriers: FIXTURE_CARRIERS, local: { chart: "tab", point: "tab" } }, storeOpts)
  await store.write("point", [{ key: "p1", row: { value: "12" } }, { key: "p2", row: { value: "24" } }])
  prepare?.(store)
  const route = { screen: "chart", files: { html: "chart.html", css: "chart.css", handlers: Object.keys(handlers).map(name => `${name}.js`) } }
  const handle = await interpretScreen(document.getElementById("app"), "http://localhost/", route, store)
  return { document, store, handle, stop() { handle.stop(); Object.assign(globalThis, ambient) } }
}

describe("a screen's present work", () => {
  it("settles a fallback seed, nested source fold and its tab row before answering", async () => {
    // A first region paint is not the chart's answer: the seed must become a
    // stored row, the source must fold it, and the parent's binding must read
    // that fold. Posted subscription wakes are part of those dependencies.
    const app = await boot()
    try {
      await app.handle.settle()
      expect(app.document.querySelector(".series")?.textContent).toBe("12,24")
      expect((await app.store.query("chart"))[0].series).toBe("12,24")
      expect(app.store.flushNotifications()).toBe(0)
    } finally { app.stop() }
  })

  it("reconciles concurrent reducers that retract the same rows", async () => {
    const pending: (() => void)[] = []
    const calls: string[][] = []
    const app = await boot(`<section class="screen" data-screen="chart">
      <div data-live="point" data-empty data-reads="point" data-on-mutation="left"><template data-item><span></span></template></div>
      <div data-live="point" data-empty data-reads="point" data-on-mutation="right"><template data-item><span></span></template></div>
    </section>`, Object.fromEntries(["left", "right"].map(name => [name,
      `({ context }) => ({ updates: context.rows.point.map(row =>
        ({ op: "delete", entity: "point", id: row.id })) })`,
    ])), store => {
      const drop = store.drop.bind(store)
      store.drop = async (...args: unknown[]) => {
        calls.push(args[1] as string[])
        // Both reducers concluded before either delete was applied.
        await new Promise<void>(resolve => {
          pending.push(resolve)
          if (pending.length === 2) for (const ready of pending) ready()
        })
        return drop(...args)
      }
    })
    try {
      await app.handle.settle()
      expect(calls).toEqual([["p1", "p2"], ["p1", "p2"]])
      expect(await app.store.query("point")).toEqual([])
      expect(app.document.querySelector('[data-state="network-error"]')).toBe(null)
    } finally { app.stop(); await app.store.close() }
  })

  it("wakes a single fold from declared reads without source watcher regions", async () => {
    const app = await boot(`<section class="screen" data-screen="chart">
      <div data-live="chart" data-on-mutation="fold" data-reads="chart,point">
        <template data-item><span class="series" data-text="{series}"></span></template>
      </div></section>`, { fold: `({ context }) => {
        const series = context.rows.point.map(p => p.value).join(",");
        return { updates: context.rows.chart[0]?.series === series ? [] :
          [{ op: "put", entity: "chart", id: "c", row: { series } }] };
      }` })
    try {
      await app.handle.settle()
      expect(app.document.querySelector(".series")?.textContent).toBe("12,24")
      await app.store.write("point", [{ key: "p2", row: { value: "36" } }])
      await app.handle.settle()
      expect(app.document.querySelector(".series")?.textContent).toBe("12,36")
      expect(app.store.flushNotifications()).toBe(0)
    } finally { app.stop() }
  })

  // Once the screen has settled, `fails` decides each of the fold's chart writes.
  const failing = async (fails: (store: any, attempt: number) => Promise<boolean>) => {
    let armed = false
    let attempts = 0
    const app = await boot(undefined, undefined, store => {
      const write = store.write.bind(store)
      store.write = async (table: string, ...rest: unknown[]) => {
        if (armed && table === "chart" && await fails(store, ++attempts)) throw new Error("the store failed")
        return write(table, ...rest)
      }
      const patch = store.patch.bind(store)
      store.patch = async (table: string, ...rest: unknown[]) => {
        if (armed && table === "chart" && await fails(store, ++attempts)) throw new Error("the store failed")
        return patch(table, ...rest)
      }
    })
    await app.handle.settle()
    armed = true
    await app.store.write("point", [{ key: "p2", row: { value: "36" } }])
    await new Promise(resolve => setTimeout(resolve, 400))
    return { app, attempts: () => attempts }
  }

  it("folds a change that arrives during a run that fails", async () => {
    // Regression: the failed run dropped the wake it had remembered, and the
    // row that left meanwhile stayed on screen until some later change.
    const { app, attempts } = await failing(async (store, attempt) => {
      if (attempt > 1) return false
      await store.drop("point", ["p1"])
      await new Promise(resolve => setTimeout(resolve, 50))
      return true
    })
    try {
      expect(attempts()).toBe(2)
      expect((await app.store.query("chart"))[0].series).toBe("36")
      expect(app.document.querySelector(".series")?.textContent).toBe("36")
    } finally { app.stop(); await app.store.close() }
  })

  it("stops after one more run when every run fails", async () => {
    // Each failed write moves the fold's own source, as a write rolled back does.
    let value = 100
    const { app, attempts } = await failing(async store => {
      await store.write("point", [{ key: "p1", row: { value: String(value++) } }])
      await new Promise(resolve => setTimeout(resolve, 5))
      return true
    })
    try {
      expect(attempts()).toBe(2)
      // The next change is folded, with its own allowance.
      await app.store.write("point", [{ key: "p2", row: { value: "48" } }])
      await new Promise(resolve => setTimeout(resolve, 400))
      expect(attempts()).toBe(4)
    } finally { app.stop(); await app.store.close() }
  })

  it("settles separate chart worlds whose named reads share one parameter template", async () => {
    // The same authored read can name different chart rows. Sharing its seat
    // before binding the ID reruns only the first seed and leaves the other empty.
    const slot = (id: string, point: string) => `<div data-live="chart" data-filter="id=eq.${id}"
      data-empty-row='{"id":"${id}","series":"empty"}'
      data-on-mutation="seed" data-read-stored="chart?id=eq.{id}">
      <p class="series" data-text="{series}"></p>
      <div data-live="point" data-filter="id=eq.${point}" data-on-mutation="fold"
           data-read-chart="chart?id=eq.{id}"><template data-item><span hidden></span></template></div>
    </div>`
    const app = await boot(`<section class="screen" data-screen="chart">${slot("c1", "p1")}${slot("c2", "p2")}</section>`, {
      seed: `({ context }) => {
        if (context.rows.stored.length || !context.items[0]) return { updates: [] };
        const { id, ...row } = context.items[0];
        return { updates: [{ op: "put", id, row }] };
      }`,
      fold,
    })
    try {
      await app.handle.settle()
      expect([...app.document.querySelectorAll(".series")].map(node => node.textContent)).toEqual(["12", "24"])
      expect((await app.store.query("chart", "id.asc")).map((row: any) => [row.id, row.series])).toEqual([
        ["c1", "12"], ["c2", "24"],
      ])
      expect(app.store.flushNotifications()).toBe(0)
    } finally { app.stop() }
  })

  it("serializes equivalent bound reads written as literals and parameter templates", async () => {
    const slot = (id: string) => `<div data-live="chart" data-filter="id=eq.c"
      data-empty-row='{"id":"c","series":"empty"}' data-on-mutation="seed"
      data-read-stored="chart?id=eq.${id}"><p data-text="{series}"></p></div>`
    let active = 0
    let peak = 0
    const app = await boot(`<section class="screen" data-screen="chart">${slot("c")}${slot("{id}")}</section>`, { seed, fold }, store => {
      const query = store.query
      store.query = async (table: string, order: string | null, options: any) => {
        if (table !== "chart" || order !== null || options.filter !== "id=eq.c") return query(table, order, options)
        active++
        peak = Math.max(peak, active)
        try {
          await new Promise(resolve => setTimeout(resolve, 1))
          return await query(table, order, options)
        } finally { active-- }
      }
    })
    try {
      await app.handle.settle()
      expect(peak).toBe(1)
      expect((await app.store.query("chart")).map((row: any) => row.id)).toEqual(["c"])
    } finally { app.stop() }
  })

  it("rejects a failed detached derived read", async () => {
    const app = await boot(chart.replace("chart?id=eq.c\">\n      <template", "missing?id=eq.c\">\n      <template"))
    try {
      await expect(app.handle.settle()).rejects.toThrow(/missing/)
    } finally { app.stop() }
  })

  it("keeps the browser's first paint incremental while settlement waits for its derived reads", async () => {
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    const app = await boot(chart, { seed, fold }, store => {
      const query = store.query
      store.query = async (table: string, order: string | null, options: object) => {
        if (table === "chart" && order === null) await held
        return query(table, order, options)
      }
    })
    try {
      expect(app.document.querySelector(".series")?.textContent).toBe("empty")
      let complete = false
      const settled = app.handle.settle().then(() => { complete = true })
      await Promise.resolve()
      expect(complete).toBe(false)
      release()
      await settled
      expect(app.document.querySelector(".series")?.textContent).toBe("12,24")
    } finally { release(); app.stop() }
  })

  it("drains immediate handler continuations before the seat hands off its next run", async () => {
    const app = await boot(chart, { seed, fold: fold.replace("({ context }) =>", "({ context, event }) =>")
      .replace("  const view", '  if (event.type === "mutation") return { updates: [], then: { type: "compute" } };\n  const view') })
    try {
      await app.handle.settle()
      expect(app.document.querySelector(".series")?.textContent).toBe("12,24")
    } finally { app.stop() }
  })

  it("flushes a batch once and keeps stopped subscriptions detached", async () => {
    const app = await boot()
    try {
      await app.handle.settle()
      let wakes = 0
      const stop = app.store.subscribe("point", () => { wakes++ })
      await app.store.query("point")
      app.store.flushNotifications()
      wakes = 0
      await app.store.patch("point", [
        { key: "p1", changes: { value: "13" } },
        { key: "p2", changes: { value: "25" } },
      ])
      app.store.flushNotifications()
      expect(wakes).toBe(1)
      await app.handle.settle()
      app.store.flushNotifications()
      expect(wakes).toBe(1)
      stop()
      await app.store.patch("point", [{ key: "p1", changes: { value: "14" } }])
      await app.handle.settle()
      expect(wakes).toBe(1)
      expect(app.document.querySelector(".series")?.textContent).toBe("14,25")
    } finally { app.stop() }
  })

  const withForm = (action = "create") => chart.replace("</section>", `<form data-entity="point" data-action="${action}">
      <input name="value" value="36"><button type="submit">Add</button></form></section>`)
  const submit = (document: any) => {
    const form = document.querySelector("form")
    form.checkValidity = () => true
    form.reset = () => {}
    form.dispatchEvent(new document.defaultView.Event("submit", { cancelable: true }))
  }
  const busy = () => (globalThis as any).__prontoBusy()

  it("reports a form's write as busy until the fold it starts has landed, its wake held or not", async () => {
    // A driver outside the page has only __prontoBusy. Counting refreshes
    // alone left it idle from the submit until the write landed, and a write
    // can land before the wake that tells its folds is delivered: the report
    // must not read idle across either, or the driver reads a screen that has
    // not moved yet. Wakes are held here to make that second window as wide
    // as it can be.
    let hold = false
    const held: (() => void)[] = []
    const schedule = (fn: () => void) => {
      if (hold) {
        held.push(fn)
        return () => {}
      }
      const t = setTimeout(fn, 0)
      return () => clearTimeout(t)
    }
    const app = await boot(withForm(), undefined, undefined, { schedule })
    const had = (globalThis as any).__prontoStore
    ;(globalThis as any).__prontoStore = app.store
    try {
      await app.handle.settle()
      expect(busy().regions).toBe(0)
      hold = true
      submit(app.document)
      expect(busy().regions).toBeGreaterThan(0)
      let released = 0
      // A driver acts on the first idle it sees, so the screen is read there.
      for (let turns = 0; busy().regions !== 0; turns++) {
        if (turns > 400) throw new Error("the report never went idle")
        if (turns === 20) {
          hold = false
          released = held.length
          for (const wake of held.splice(0)) wake()
        }
        await new Promise((r) => setTimeout(r, 0))
      }
      expect(released).toBeGreaterThan(0)
      // The form mints the row's key, so where it sorts among p1 and p2 is the key's.
      expect(app.document.querySelector(".series")?.textContent?.split(",").sort()).toEqual(["12", "24", "36"])
    } finally {
      ;(globalThis as any).__prontoStore = had
      app.stop()
    }
  })

  it("counts a stopped screen's unfinished write and refresh for no one", async () => {
    // The report is page-wide; a screen stopped mid-write or mid-refresh must
    // not leave the next screen's driver waiting on work nothing waits for.
    for (const stall of ["write", "refresh"] as const) {
      const app = await boot(withForm())
      let stopped = false
      try {
        await app.handle.settle()
        if (stall === "write") {
          app.store.add = () => new Promise(() => {})
          submit(app.document)
        } else {
          app.store.query = () => new Promise(() => {})
          await app.store.write("point", [{ key: "p3", row: { value: "36" } }])
          await new Promise((r) => setTimeout(r, 0))
        }
        expect(busy().regions).toBeGreaterThan(0)
        app.stop()
        stopped = true
        expect(busy().regions).toBe(0)
      } finally { if (!stopped) app.stop() }
    }
  })

  it("counts a screen removed from the document for no one, stopped or not", async () => {
    // The shell discards a screen still loading by removing its element, with
    // no handle yet to stop: its stalled read must not hold the next screen.
    const app = await boot(withForm())
    try {
      await app.handle.settle()
      app.store.query = () => new Promise(() => {})
      await app.store.write("point", [{ key: "p3", row: { value: "36" } }])
      await new Promise((r) => setTimeout(r, 0))
      expect(busy().regions).toBeGreaterThan(0)
      app.document.getElementById("app")!.remove()
      expect(busy().regions).toBe(0)
    } finally { app.stop() }
  })

  it("reports a held screen's unfinished write only while it is shown", async () => {
    const app = await boot(withForm())
    const scope = globalThis as typeof globalThis & { __prontoProgress?: EventTarget }
    const saved = scope.__prontoProgress
    const progress = scope.__prontoProgress = new EventTarget()
    try {
      await app.handle.settle()
      app.store.add = () => new Promise(() => {})
      submit(app.document)
      expect(busy().regions).toBeGreaterThan(0)
      let settled = false
      progress.addEventListener("change", () => { settled = busy().regions === 0 })
      await app.handle.pause({ preservePresentation: true })
      expect(settled).toBe(true)
      expect(busy().regions).toBe(0)
      await Promise.race([app.handle.resume(), new Promise((r) => setTimeout(r, 50))])
      expect(busy().regions).toBeGreaterThan(0)
    } finally {
      if (saved) scope.__prontoProgress = saved
      else delete scope.__prontoProgress
      app.stop()
    }
    expect(busy().regions).toBe(0)
  })

  it("rejects a fold which changes its own input forever", async () => {
    const app = await boot(`<section class="screen" data-screen="chart"><div data-live="point"
      data-on-mutation="fold"><template data-item><p data-text="{value}"></p></template></div></section>`, {
      seed,
      fold: `({ context }) => ({ updates: context.items.map(p => ({ op: "patch", id: p.id,
        row: { value: p.value === "a" ? "b" : "a" } })) })`,
    })
    try {
      await expect(app.handle.settle()).rejects.toThrow(/did not settle/)
    } finally { app.stop() }
  })

  it("answers while a handler's future continuation is held by the clock", async () => {
    const originalSetTimeout = globalThis.setTimeout
    let waits = 0
    globalThis.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
      if (ms === 60000) { waits++; return 0 }
      return originalSetTimeout(fn, ms, ...args)
    }) as typeof setTimeout
    const app = await boot(`<section class="screen" data-screen="chart"><div data-live="point"
      data-on-mutation="fold"><template data-item><p data-text="{value}"></p></template></div></section>`, {
      seed,
      fold: `() => ({ updates: [], then: { type: "later", delay: 60000 } })`,
    })
    try {
      await app.handle.settle()
      expect(app.document.querySelector("p")?.textContent).toBe("12")
      expect(waits).toBe(1)
    } finally {
      globalThis.setTimeout = originalSetTimeout
      app.stop()
    }
  })

  it("poses rows in-memory without HTTP writes, sorts snapshot data-read-* by carrier PK, and isolates screen CSS across prefetch and hidden mounts", async () => {
    const html = `<section class="screen" data-screen="chart">
      <div data-live="chart" data-filter="id=eq.c" data-empty-row='{"id":"c","series":"empty"}'
           data-on-mutation="fold" data-read-points="point?value=ilike.*v*">
        <p class="series" data-text="{series}"></p>
        <div class="nested" data-live="point">
          <template data-item><span class="pt" data-text="{value}"></span></template>
        </div>
      </div>
    </section>`
    const unorderedFold = `({ context }) => {
      const view = context.items[0];
      const series = context.rows.points.map(p => p.id + ":" + p.value).join(",");
      return { updates: !view || view.series === series ? [] :
        [{ op: "put", id: view.id, row: { series } }] };
    }`
    const ambientDoc = globalThis.document
    const { document: preDoc } = parseHTML(
      "<html><head><style id='screen-css-stale'>.x{color:red}</style></head><body><div id='app'></div><div id='bg' hidden></div></body></html>",
    )
    globalThis.document = preDoc as any
    globalThis.localStorage = { getItem: () => null } as any
    const httpMethods: string[] = []
    globalThis.fetch = ((url: URL | string, init?: RequestInit) => {
      const m = init?.method ?? "GET"
      httpMethods.push(`${m} ${new URL(String(url), "http://localhost/").pathname}`)
      const name = new URL(String(url), "http://localhost/").pathname.slice(1)
      const files: Record<string, string> = {
        "chart.html": html,
        "chart.css": ".series{color:blue}",
        "other.html": `<section class="screen" data-screen="other"><p>other</p></section>`,
        "other.css": ".series{color:green}",
        "bg.html": `<section class="screen" data-screen="bg"><p>bg</p></section>`,
        "bg.css": ".series{color:yellow}",
        "fold.js": unorderedFold,
      }
      if (files[name] !== undefined) return Promise.resolve(new Response(files[name]))
      throw new Error(`unexpected fetch ${m} ${url}`)
    }) as typeof fetch
    const store = createStore("", {
      carriers: FIXTURE_CARRIERS,
      local: { chart: "tab", point: "tab" },
      schema: {
        chart: { fields: [{ name: "id", type: "string", pk: true }, { name: "series", type: "string" }] },
        point: { fields: [{ name: "id", type: "int64", pk: true }, { name: "value", type: "string" }] },
      },
    })
    // Insert int64 string PK "10" before "2": plain JS string < sorts "10" < "2",
    // whereas carrier-aware sortByPk via store.orderOf sorts "2" before "10".
    await store.write("point", [{ key: "10", row: { value: "v10" } }, { key: "2", row: { value: "v2" } }])
    const route = { screen: "chart", files: { html: "chart.html", css: "chart.css", handlers: ["fold.js"] } }
    const handle = await interpretScreen(preDoc.getElementById("app"), "http://localhost/", route, store)
    let bgHandle: any
    try {
      await handle.settle()
      expect(preDoc.querySelector(".series")?.textContent).toBe("2:v2,10:v10")
      expect(preDoc.querySelector(".nested")?.hasAttribute("data-hydrating")).toBe(false)
      expect((preDoc.getElementById("screen-css-stale") as any)?.disabled).toBe(true)
      expect((preDoc.getElementById("screen-css-chart") as any)?.disabled).toBe(false)

      // Prefetching another screen installs its stylesheet disabled.
      prefetchScreen("http://localhost/", {
        screen: "other",
        files: { html: "other.html", css: "other.css", handlers: [] },
      })
      await new Promise((resolve) => setTimeout(resolve, 10))
      expect((preDoc.getElementById("screen-css-other") as any)?.disabled).toBe(true)
      expect((preDoc.getElementById("screen-css-chart") as any)?.disabled).toBe(false)

      // Interpreting a screen into a hidden mount installs its stylesheet disabled
      // without disabling the active screen's stylesheet.
      bgHandle = await interpretScreen(
        preDoc.getElementById("bg"),
        "http://localhost/",
        { screen: "bg", files: { html: "bg.html", css: "bg.css", handlers: [] } },
        store,
      )
      expect((preDoc.getElementById("screen-css-bg") as any)?.disabled).toBe(true)
      expect((preDoc.getElementById("screen-css-chart") as any)?.disabled).toBe(false)

      // Updating a hidden cached screen's stylesheet keeps it disabled and leaves the active screen's stylesheet enabled.
      await bgHandle.updateStyle(".series{color:orange}")
      expect((preDoc.getElementById("screen-css-bg") as any)?.textContent).toBe(".series{color:orange}")
      expect((preDoc.getElementById("screen-css-bg") as any)?.disabled).toBe(true)
      expect((preDoc.getElementById("screen-css-chart") as any)?.disabled).toBe(false)

      // Interpreting a second instance of the SAME route.screen ("chart") into a hidden mount
      // must NOT disable the shared #screen-css-chart stylesheet while a visible "chart" instance is mounted.
      const hiddenSameScreen = await interpretScreen(
        preDoc.getElementById("bg"),
        "http://localhost/",
        route,
        store,
      )
      expect((preDoc.getElementById("screen-css-chart") as any)?.disabled).toBe(false)
      hiddenSameScreen.stop()

      // Switching active screen style toggles disabled across screen-css-* sheets.
      activateScreenStyle("screen-css-other")
      expect((preDoc.getElementById("screen-css-other") as any)?.disabled).toBe(false)
      expect((preDoc.getElementById("screen-css-chart") as any)?.disabled).toBe(true)
      activateScreenStyle("screen-css-chart")
      expect((preDoc.getElementById("screen-css-chart") as any)?.disabled).toBe(false)
      expect((preDoc.getElementById("screen-css-other") as any)?.disabled).toBe(true)

      // Posing a row updates the dependent region in-memory without HTTP writes,
      // and re-rendering the parent singleton slot does not re-stamp data-hydrating on .nested.
      await store.pose("point", { id: "2", value: "v99" })
      await handle.settle()
      expect(preDoc.querySelector(".series")?.textContent).toBe("2:v99,10:v10")
      expect(preDoc.querySelector(".nested")?.hasAttribute("data-hydrating")).toBe(false)
      expect(httpMethods.filter(m => m.startsWith("POST ") || m.startsWith("PATCH "))).toEqual([])
    } finally {
      bgHandle?.stop()
      handle.stop()
      globalThis.document = ambientDoc
    }
  })

  it("evaluates posed server-tier queries with offset before limit and throws on unsupported posed filters", async () => {
    const store = createStore("", {
      carriers: FIXTURE_CARRIERS,
      local: {},
      schema: {
        item: { fields: [{ name: "id", type: "string", pk: true }, { name: "rank", type: "int64" }] },
      },
    })
    globalThis.fetch = (() => Promise.resolve(new Response(JSON.stringify([
      { id: "a", rank: 1 },
      { id: "b", rank: 2 },
      { id: "c", rank: 3 },
    ])))) as typeof fetch
    await store.query("item", "id.asc")
    await store.pose("item", { id: "b", rank: 20 })
    const paged = await store.query("item", "id.asc", { filter: "offset=1&limit=1" })
    expect(paged).toEqual([{ id: "b", rank: 20 }])
    await expect(store.query("item", undefined, { filter: "tags=cs.{x}" })).rejects.toThrow(/unsupported filter on posed table item/)
  })

  it("restates nested list regions with data-read-* placeholders and wakes data-read-* dependents on form change", async () => {
    const originalSetTimeout = globalThis.setTimeout
    globalThis.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
      if (ms === 600) return 0
      return originalSetTimeout(fn, ms, ...args)
    }) as typeof setTimeout
    const html = `<section class="screen" data-screen="chart">
      <div data-live="chart" data-filter="id=eq.c" data-empty-row='{"id":"c","series":"12"}'>
        <form data-entity="chart" data-action="upsert">
          <input type="hidden" name="id" data-value="{id}">
          <input class="q" type="text" name="series" data-value="{series}">
        </form>
        <div id="pts-region" data-live="point" data-on-mutation="filterFold" data-read-pts="point?value=ilike.*{series}*">
          <template data-item><span class="pt" data-text="{value}"></span></template>
        </div>
      </div>
    </section>`
    const filterFold = `({ context, event }) => {
      const matched = (event.from ?? "") + ":" + context.rows.pts.map(p => p.id).join(",");
      return { updates: context.items[0]?.matched === matched ? [] :
        context.items.map(p => ({ op: "patch", id: p.id, row: { matched } })) };
    }`
    const app = await boot(html, { seed, fold: filterFold, filterFold } as any)
    try {
      await app.handle.settle()
      expect((await app.store.query("point", "id.asc"))[0].matched).toBe("pts-region:p1")
      const form = app.document.querySelector("form") as any
      form.checkValidity = () => true
      form.reset = () => {}
      form.requestSubmit = () => form.dispatchEvent(new (app.document.defaultView?.Event ?? Event)("submit", { bubbles: true, cancelable: true }))
      const input = app.document.querySelector(".q") as any
      input.value = "24"
      input.dispatchEvent(new (app.document.defaultView?.Event ?? Event)("change", { bubbles: true }))
      await new Promise(resolve => setTimeout(resolve, 10))
      await app.handle.settle()
      expect((await app.store.query("point", "id.asc"))[0].matched).toBe("pts-region:p2")
    } finally {
      globalThis.setTimeout = originalSetTimeout
      app.stop()
    }
  })

  it("ignores unrelated shared-store wakes when settling a screen", async () => {
    const app = await boot(undefined, undefined, (store) => {
      const flush = store.flushNotifications.bind(store)
      store.flushNotifications = () => flush() + 1
    })
    try {
      await app.handle.settle()
      expect(app.document.querySelector(".series")?.textContent).toBe("12,24")
    } finally { app.stop() }
  })
})
