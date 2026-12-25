// Scroll observations: scroll and scrollend deliver integer per-mille offsets
// (scrollY/scrollX) and block-axis proximity booleans (atEnd/atStart) against
// the stylesheet's --scroll-reach (+ 1px for fractional scrollTop), with rAF
// coalescing for scroll, native scrollend (no fallback timer), and capture-phase
// delivery inside machine regions.
import { describe, expect, it } from "@test/harness"
import { scrollLint } from "../interpreter/lint.ts"
import { walkMachine, type WalkHarness } from "./walker.ts"
import { mountScreen, scrollOf } from "./screen-harness.ts"
import type { Machine } from "./canonical.ts"

const ROUTE = {
  screen: "feed",
  files: {
    html: "feed.html",
    css: "feed.css",
    handlers: ["record.js"],
  },
}

const RECORD_HANDLER = `({ context, event }) => ({
  updates: [{
    op: "patch",
    entity: "obs",
    id: "the",
    row: {
      type: event.type,
      from: event.from ?? "",
      scrollY: event.scrollY,
      scrollX: event.scrollX,
      atEnd: event.atEnd ? "true" : "false",
      atStart: event.atStart ? "true" : "false",
      calls: ((context.rows?.obs?.[0]?.calls) ?? 0) + 1,
    },
  }],
})`

const baseTables = () => ({
  obs: [{ id: "the", type: "", from: "", scrollY: 0, scrollX: 0, atEnd: "false", atStart: "false", calls: 0 }],
})

describe("data-on-scrollend observations", () => {
  const files = {
    "feed.html": `<section class="screen" data-screen="feed">
      <ul id="list" data-live="obs" data-filter="id=eq.the" data-reads="obs" data-on-scrollend="record">
        <template data-item><li data-text="{id}"></li></template>
      </ul>
    </section>`,
    "feed.css": "",
    "record.js": RECORD_HANDLER,
  }

  it("reports per-mille offsets and atEnd/atStart against --scroll-reach", async () => {
    const m = await mountScreen({ route: ROUTE, files, tables: baseTables(), seed: 1 })
    await m.settle()
    const list = m.one("#list")

    // maxY = 500 - 200 = 300, reach = 24px (threshold remaining <= 25)
    scrollOf(list, { scrollHeight: 500, clientHeight: 200, scrollWidth: 400, clientWidth: 200, scrollTop: 274, scrollLeft: 50, reach: "24px" })
    m.fire(list, "scrollend")
    await m.settle()
    expect(m.store.rows("obs")[0]).toMatchObject({
      type: "scrollend",
      from: "list",
      scrollY: 913,
      scrollX: 250,
      atEnd: "false",
      atStart: "false",
    })

    // remaining = 300 - 275 = 25 <= 24 + 1 -> atEnd: true
    scrollOf(list, { scrollTop: 275 })
    m.fire(list, "scrollend")
    await m.settle()
    expect(m.store.rows("obs")[0]).toMatchObject({
      scrollY: 917,
      atEnd: "true",
      atStart: "false",
    })

    // start within reach
    scrollOf(list, { scrollTop: 25 })
    m.fire(list, "scrollend")
    await m.settle()
    expect(m.store.rows("obs")[0]).toMatchObject({
      atEnd: "false",
      atStart: "true",
    })
    await m.stop()
  })

  it("absorbs fractional bottom offset when --scroll-reach is zero", async () => {
    const m = await mountScreen({ route: ROUTE, files, tables: baseTables(), seed: 1 })
    await m.settle()
    const list = m.one("#list")
    scrollOf(list, { scrollHeight: 500, clientHeight: 200, scrollTop: 299.4, reach: 0 })
    m.fire(list, "scrollend")
    await m.settle()
    expect(m.store.rows("obs")[0]).toMatchObject({ scrollY: 998, atEnd: "true", atStart: "false" })
    await m.stop()
  })

  it("returns 0 offsets and both booleans true when content does not overflow", async () => {
    const m = await mountScreen({ route: ROUTE, files, tables: baseTables(), seed: 1 })
    await m.settle()
    const list = m.one("#list")
    scrollOf(list, { scrollHeight: 200, clientHeight: 200, scrollWidth: 200, clientWidth: 200, scrollTop: 0, scrollLeft: 0, reach: 0 })
    m.fire(list, "scrollend")
    await m.settle()
    expect(m.store.rows("obs")[0]).toMatchObject({ scrollY: 0, scrollX: 0, atEnd: "true", atStart: "true" })
    await m.stop()
  })

  it("clamps negative and past-end overscroll offsets instead of taking abs", async () => {
    const m = await mountScreen({ route: ROUTE, files, tables: baseTables(), seed: 1 })
    await m.settle()
    const list = m.one("#list")
    scrollOf(list, { scrollHeight: 500, clientHeight: 200, scrollWidth: 400, clientWidth: 200, scrollTop: -20, scrollLeft: -15, reach: 0 })
    m.fire(list, "scrollend")
    await m.settle()
    expect(m.store.rows("obs")[0]).toMatchObject({ scrollY: 0, scrollX: 0, atStart: "true", atEnd: "false" })

    scrollOf(list, { scrollTop: 320, scrollLeft: 240 })
    m.fire(list, "scrollend")
    await m.settle()
    expect(m.store.rows("obs")[0]).toMatchObject({ scrollY: 1000, scrollX: 1000, atStart: "false", atEnd: "true" })
    await m.stop()
  })
})

describe("data-on-scroll coalescing and declaration gating", () => {
  it("coalesces multiple scroll events in one frame to one reduce with the latest offset", async () => {
    const files = {
      "feed.html": `<section class="screen" data-screen="feed">
        <ul id="list" data-live="obs" data-filter="id=eq.the" data-reads="obs" data-on-scroll="record">
          <template data-item><li data-text="{id}"></li></template>
        </ul>
      </section>`,
      "feed.css": "",
      "record.js": RECORD_HANDLER,
    }
    const m = await mountScreen({ route: ROUTE, files, tables: baseTables(), seed: 1 })
    await m.settle()
    const list = m.one("#list")
    scrollOf(list, { scrollHeight: 1100, clientHeight: 100, scrollTop: 100, reach: 0 })
    m.fire(list, "scroll")
    scrollOf(list, { scrollTop: 400 })
    m.fire(list, "scroll")
    scrollOf(list, { scrollTop: 900 })
    m.fire(list, "scroll")
    await m.settle()
    expect(m.store.rows("obs")[0]).toMatchObject({ type: "scroll", from: "list", scrollY: 900, calls: 1 })
    await m.stop()
  })

  it("delivers nothing when no scroll handler is declared", async () => {
    const files = {
      "feed.html": `<section class="screen" data-screen="feed">
        <ul id="list" data-live="obs" data-filter="id=eq.the" data-reads="obs">
          <template data-item><li data-text="{id}"></li></template>
        </ul>
      </section>`,
      "feed.css": "",
      "record.js": RECORD_HANDLER,
    }
    const m = await mountScreen({ route: ROUTE, files, tables: baseTables(), seed: 1 })
    await m.settle()
    const list = m.one("#list")
    scrollOf(list, { scrollHeight: 500, clientHeight: 200, scrollTop: 300, reach: 0 })
    m.fire(list, "scroll")
    m.fire(list, "scrollend")
    await m.settle()
    expect(m.store.rows("obs")[0].calls).toBe(0)
    await m.stop()
  })
})

describe("machine region scroll observations", () => {
  const ROUTE_M = { screen: "picker", files: { html: "picker.html", css: "picker.css", handlers: [] } }

  it("hears non-bubbling scrollend on a nested scroller via capture phase and ignores unrelated unnamed scrollers", async () => {
    const chart = JSON.stringify({
      field: "phase",
      initial: "idle",
      states: {
        idle: {
          on: {
            "scrollend@listbox": [{
              target: "moved",
              assign: {
                y: { type: "event", params: { field: "scrollY" } },
                x: { type: "event", params: { field: "scrollX" } },
                end: { type: "event", params: { field: "atEnd" } },
                start: { type: "event", params: { field: "atStart" } },
              },
            }],
          },
        },
        moved: {},
      },
    })
    const files = {
      "picker.html": `<section class="screen" data-screen="picker">
        <div id="region" data-live="picker" data-filter="id=eq.the" data-machine='${chart}'
             data-empty-row='{"id":"the","phase":"idle","y":0,"x":0,"end":false,"start":false}'>
          <div class="unnamed-scroller"></div>
          <ul id="listbox"><li>one</li></ul>
        </div>
      </section>`,
      "picker.css": "",
    }
    const m = await mountScreen({ route: ROUTE_M, files, tables: { picker: [] }, seed: 1 })
    await m.settle()

    // Unnamed scroller is ignored when only narrowed scrollend@listbox is declared
    const unnamed = m.one(".unnamed-scroller")
    scrollOf(unnamed, { scrollHeight: 500, clientHeight: 200, scrollTop: 300, reach: 0 })
    m.fire(unnamed, "scrollend", { bubbles: false })
    await m.settle()
    expect(m.store.rows("picker").length).toBe(0)
    expect(m.screen.getAttribute("data-state")).not.toBe("network-error")

    // Nested named scroller fires non-bubbling scrollend caught in capture phase
    const listbox = m.one("#listbox")
    scrollOf(listbox, { scrollHeight: 600, clientHeight: 200, scrollWidth: 300, clientWidth: 100, scrollTop: 400, scrollLeft: 100, reach: "20px" })
    m.fire(listbox, "scrollend", { bubbles: false })
    await m.settle()
    expect(m.store.rows("picker")[0]).toMatchObject({
      phase: "moved",
      y: 1000,
      x: 500,
      end: true,
      start: false,
    })
    await m.stop()
  })

  it("keeps two scrollers in one machine region distinct by target.id and coalesces independently", async () => {
    const chart = JSON.stringify({
      field: "phase",
      initial: "idle",
      states: {
        idle: {
          on: {
            "scroll@list-a": [{ assign: { a: { type: "event", params: { field: "scrollY" } } } }],
            "scroll@list-b": [{ assign: { b: { type: "event", params: { field: "scrollY" } } } }],
          },
        },
      },
    })
    const files = {
      "picker.html": `<section class="screen" data-screen="picker">
        <div id="region" data-live="picker" data-filter="id=eq.the" data-machine='${chart}'
             data-empty-row='{"id":"the","phase":"idle","a":0,"b":0}'>
          <ul id="list-a"></ul>
          <ul id="list-b"></ul>
        </div>
      </section>`,
      "picker.css": "",
    }
    const m = await mountScreen({ route: ROUTE_M, files, tables: { picker: [] }, seed: 1 })
    await m.settle()
    const a = m.one("#list-a")
    const b = m.one("#list-b")
    scrollOf(a, { scrollHeight: 1100, clientHeight: 100, scrollTop: 250, reach: 0 })
    scrollOf(b, { scrollHeight: 1100, clientHeight: 100, scrollTop: 750, reach: 0 })
    m.fire(a, "scroll", { bubbles: false })
    m.fire(b, "scroll", { bubbles: false })
    await m.settle()
    expect(m.store.rows("picker")[0]).toMatchObject({ a: 250, b: 750 })
    await m.stop()
  })

  it("fails loudly when an un-narrowed machine scrollend fires from an unnamed scroller", async () => {
    const chart = JSON.stringify({
      field: "phase",
      initial: "idle",
      states: { idle: { on: { scrollend: "moved" } }, moved: {} },
    })
    const files = {
      "picker.html": `<section class="screen" data-screen="picker">
        <div id="region" data-live="picker" data-filter="id=eq.the" data-machine='${chart}'
             data-empty-row='{"id":"the","phase":"idle"}'>
          <div class="unnamed-scroller"></div>
        </div>
      </section>`,
      "picker.css": "",
    }
    const m = await mountScreen({ route: ROUTE_M, files, tables: { picker: [] }, seed: 1, expectRefusal: true })
    await m.settle()
    const unnamed = m.one(".unnamed-scroller")
    scrollOf(unnamed, { scrollHeight: 500, clientHeight: 200, scrollTop: 300, reach: 0 })
    m.fire(unnamed, "scrollend", { bubbles: false })
    await m.settle()
    expect(m.screen.getAttribute("data-state")).toBe("network-error")
    expect(m.store.rows("picker").length).toBe(0)
    await m.stop()
  })
})

describe("scroller id requirements", () => {
  it("fails loudly when data-on-scrollend fires on an element without an id", async () => {
    const files = {
      "feed.html": `<section class="screen" data-screen="feed">
        <ul data-live="obs" data-filter="id=eq.the" data-reads="obs" data-on-scrollend="record">
          <template data-item><li data-text="{id}"></li></template>
        </ul>
      </section>`,
      "feed.css": "",
      "record.js": RECORD_HANDLER,
    }
    const m = await mountScreen({ route: ROUTE, files, tables: baseTables(), seed: 1, expectRefusal: true })
    await m.settle()
    const list = m.one("ul")
    scrollOf(list, { scrollHeight: 500, clientHeight: 200, scrollTop: 300, reach: 0 })
    m.fire(list, "scrollend")
    await m.settle()
    expect(m.screen.getAttribute("data-state")).toBe("network-error")
    expect(m.store.rows("obs")[0].calls).toBe(0)
    await m.stop()
  })

  it("scrollLint refuses data-on-scroll and data-on-scrollend without an id and accepts them with one", () => {
    expect(scrollLint(`<ul data-on-scrollend="more"></ul>`)).toHaveLength(1)
    expect(scrollLint(`<ul data-on-scroll="track"></ul>`)).toHaveLength(1)
    expect(scrollLint(`<ul id="" data-on-scrollend="more"></ul>`)).toHaveLength(1)
    expect(scrollLint(`<ul id="feed-list" data-on-scrollend="more" data-on-scroll="track"></ul>`)).toEqual([])
  })
})

describe("walker covers scrollend atEnd branches", () => {
  it("walks both atEnd true and false for a scrollend arrow", async () => {
    const machine: Machine = {
      field: "phase",
      initial: "idle",
      states: {
        idle: {
          on: {
            "scrollend@listbox": [
              { guard: { type: "isAtEnd", params: { atEnd: true } }, target: "loading" },
              { guard: { type: "isNotAtEnd", params: { atEnd: false } }, target: "browsing" },
            ],
          },
        },
        loading: { on: { done: "idle" } },
        browsing: { on: { reset: "idle" } },
      },
    }
    const route = {
      screen: "picker",
      files: { html: "picker.html", css: "picker.css", handlers: ["isAtEnd.js", "isNotAtEnd.js"] },
    }
    const files = {
      "picker.html": `<section class="screen" data-screen="picker">
        <div id="region" data-live="picker" data-filter="id=eq.the" data-machine='${JSON.stringify(machine)}'
             data-empty-row='{"id":"the","phase":"idle"}'>
          <ul id="listbox"><li>one</li></ul>
        </div>
      </section>`,
      "picker.css": "",
      "isAtEnd.js": `({ event }) => event.atEnd === true`,
      "isNotAtEnd.js": `({ event }) => event.atEnd === false`,
    }
    const m = await mountScreen({ route, files, tables: { picker: [] }, seed: 1 })
    await m.settle()
    const region = m.one("#region")
    const seen: boolean[] = []
    const harness: WalkHarness = {
      field: () => m.store.rows("picker")[0]?.phase ?? "idle",
      fire: async (type, from, init) => {
        const el = from === undefined ? region : m.one(`[id="${from}"]`)
        if (type === "scrollend") {
          seen.push(Boolean(init?.atEnd))
          scrollOf(el, {
            clientHeight: 100,
            scrollHeight: 1100,
            scrollTop: init?.atEnd === true ? 1000 : 500,
            reach: 0,
          })
          m.fire(el, "scrollend", { bubbles: false })
        } else {
          m.fire(el, type, init)
        }
        await m.settle()
      },
      wait: async () => {
        await m.settle()
      },
    }
    const result = await walkMachine(machine, harness, { owner: region })
    expect(result.shadowed).toEqual([])
    expect(result.unchecked).toEqual([])
    expect(seen).toContain(true)
    expect(seen).toContain(false)
    await m.stop()
  })
})

describe("Codex review regressions", () => {
  it("coalesces scroll independently across parallel charts and nested machine regions", async () => {
    const ROUTE_P = { screen: "dual", files: { html: "dual.html", css: "dual.css", handlers: [] } }
    const chartA = {
      field: "aState",
      initial: "idle",
      states: { idle: { on: { "scroll@list": [{ assign: { a: { type: "event", params: { field: "scrollY" } } } }] } } },
    }
    const chartB = {
      field: "bState",
      initial: "idle",
      states: { idle: { on: { "scroll@list": [{ assign: { b: { type: "event", params: { field: "scrollY" } } } }] } } },
    }
    const outerChart = {
      field: "oState",
      initial: "idle",
      states: { idle: { on: { "scroll@list": [{ assign: { o: { type: "event", params: { field: "scrollY" } } } }] } } },
    }
    const files = {
      "dual.html": `<section class="screen" data-screen="dual">
        <div id="outer" data-live="outer" data-filter="id=eq.the" data-machine='${JSON.stringify(outerChart)}'
             data-empty-row='{"id":"the","oState":"idle","o":0}'>
          <div id="inner" data-live="inner" data-filter="id=eq.the" data-machine='${JSON.stringify([chartA, chartB])}'
               data-empty-row='{"id":"the","aState":"idle","bState":"idle","a":0,"b":0}'>
            <ul id="list"></ul>
          </div>
        </div>
      </section>`,
      "dual.css": "",
    }
    const m = await mountScreen({ route: ROUTE_P, files, tables: { outer: [], inner: [] }, seed: 1 })
    await m.settle()
    const list = m.one("#list")
    scrollOf(list, { scrollHeight: 1100, clientHeight: 100, scrollTop: 600, reach: 0 })
    m.fire(list, "scroll", { bubbles: false })
    await m.settle()
    expect(m.store.rows("inner")[0]).toMatchObject({ a: 600, b: 600 })
    expect(m.store.rows("outer")[0]).toMatchObject({ o: 600 })
    await m.stop()
  })

  it("flushes pending scroll before delivering scrollend on both handler and machine paths", async () => {
    const ROUTE_O = { screen: "order", files: { html: "order.html", css: "order.css", handlers: ["log.js"] } }
    const logHandler = `({ context, event }) => {
      const prev = context.rows.obs?.[0]?.seq ?? "";
      return {
        updates: [{
          op: "patch",
          entity: "obs",
          id: "the",
          row: { seq: prev ? prev + "," + event.type : event.type },
        }],
      };
    }`
    const filesH = {
      "order.html": `<section class="screen" data-screen="order">
        <ul id="list" data-live="obs" data-filter="id=eq.the" data-reads="obs"
            data-on-scroll="log" data-on-scrollend="log">
          <template data-item><li data-text="{id}"></li></template>
        </ul>
      </section>`,
      "order.css": "",
      "log.js": logHandler,
    }
    const mH = await mountScreen({ route: ROUTE_O, files: filesH, tables: { obs: [{ id: "the", seq: "" }] }, seed: 1 })
    await mH.settle()
    const listH = mH.one("#list")
    scrollOf(listH, { scrollHeight: 500, clientHeight: 200, scrollTop: 300, reach: 0 })
    mH.fire(listH, "scroll", { bubbles: false })
    mH.fire(listH, "scrollend", { bubbles: false })
    await mH.settle()
    expect(mH.store.rows("obs")[0].seq).toBe("scroll,scrollend")
    await mH.stop()

    const ROUTE_M = { screen: "orderm", files: { html: "orderm.html", css: "orderm.css", handlers: [] } }
    const chart = {
      field: "phase",
      initial: "idle",
      states: {
        idle: { on: { "scroll@list": "scrolling" } },
        scrolling: { on: { "scrollend@list": "idle" } },
      },
    }
    const filesM = {
      "orderm.html": `<section class="screen" data-screen="orderm">
        <div id="region" data-live="m" data-filter="id=eq.the" data-machine='${JSON.stringify(chart)}'
             data-empty-row='{"id":"the","phase":"idle"}'>
          <ul id="list"></ul>
        </div>
      </section>`,
      "orderm.css": "",
    }
    const mM = await mountScreen({ route: ROUTE_M, files: filesM, tables: { m: [] }, seed: 1 })
    await mM.settle()
    const listM = mM.one("#list")
    scrollOf(listM, { scrollHeight: 500, clientHeight: 200, scrollTop: 300, reach: 0 })
    mM.fire(listM, "scroll", { bubbles: false })
    mM.fire(listM, "scrollend", { bubbles: false })
    await mM.settle()
    expect(mM.store.rows("m")[0].phase).toBe("idle")
    await mM.stop()
  })

  it("normalizes scroll offsets for RTL and vertical-rl writing modes", async () => {
    const files = {
      "feed.html": `<section class="screen" data-screen="feed">
        <ul id="list" data-live="obs" data-filter="id=eq.the" data-reads="obs" data-on-scrollend="record">
          <template data-item><li data-text="{id}"></li></template>
        </ul>
      </section>`,
      "feed.css": "",
      "record.js": RECORD_HANDLER,
    }
    const m = await mountScreen({ route: ROUTE, files, tables: baseTables(), seed: 1 })
    await m.settle()
    const list = m.one("#list")

    scrollOf(list, {
      direction: "rtl",
      writingMode: "horizontal-tb",
      scrollWidth: 400,
      clientWidth: 200,
      scrollHeight: 200,
      clientHeight: 200,
      scrollLeft: -150,
      scrollTop: 0,
      reach: 0,
    })
    m.fire(list, "scrollend")
    await m.settle()
    expect(m.store.rows("obs")[0]).toMatchObject({ scrollX: 750, scrollY: 0, atStart: "true", atEnd: "true" })

    scrollOf(list, {
      direction: "ltr",
      writingMode: "vertical-rl",
      scrollWidth: 600,
      clientWidth: 200,
      scrollHeight: 200,
      clientHeight: 200,
      scrollLeft: -100,
      scrollTop: 0,
      reach: 0,
    })
    m.fire(list, "scrollend")
    await m.settle()
    expect(m.store.rows("obs")[0]).toMatchObject({ scrollX: 250, atStart: "false", atEnd: "false" })

    scrollOf(list, { scrollLeft: -400 })
    m.fire(list, "scrollend")
    await m.settle()
    expect(m.store.rows("obs")[0]).toMatchObject({ scrollX: 1000, atStart: "false", atEnd: "true" })
    await m.stop()
  })

  it("snapshots scrollend geometry before flushing a pending scroll that grows scrollHeight", async () => {
    const ROUTE_S = { screen: "snap", files: { html: "snap.html", css: "snap.css", handlers: ["log.js"] } }
    const logHandler = `({ context, event }) => {
      const prev = context.rows.obs?.[0]?.seq ?? "";
      return {
        updates: [{
          op: "patch",
          entity: "obs",
          id: "the",
          row: {
            seq: prev ? prev + "," + event.type : event.type,
            endAtEnd: event.type === "scrollend" ? String(event.atEnd) : (context.rows.obs?.[0]?.endAtEnd ?? ""),
          },
        }],
      };
    }`
    const files = {
      "snap.html": `<section class="screen" data-screen="snap">
        <ul id="list" data-live="obs" data-filter="id=eq.the" data-reads="obs"
            data-on-scroll="log" data-on-scrollend="log">
          <template data-item><li data-text="{id}"></li></template>
        </ul>
      </section>`,
      "snap.css": "",
      "log.js": logHandler,
    }
    const m = await mountScreen({ route: ROUTE_S, files, tables: { obs: [{ id: "the", seq: "", endAtEnd: "" }] }, seed: 1 })
    await m.settle()
    const list = m.one("#list")
    scrollOf(list, { scrollHeight: 500, clientHeight: 200, scrollTop: 300, reach: 0 })
    Object.defineProperty(list, "scrollHeight", {
      configurable: true,
      get: () => String(m.store.rows("obs")[0]?.seq ?? "").includes("scroll") ? 1000 : 500,
    })
    m.fire(list, "scroll", { bubbles: false })
    m.fire(list, "scrollend", { bubbles: false })
    await m.settle()
    expect(m.store.rows("obs")[0]).toMatchObject({ seq: "scroll,scrollend", endAtEnd: "true" })
    await m.stop()
  })

  it("walks a scrollend arrow guarded on event.atStart without guard params", async () => {
    const machine: Machine = {
      field: "phase",
      initial: "idle",
      states: {
        idle: {
          on: {
            "scrollend@listbox": [
              { guard: { type: "isAtStart" }, target: "top" },
              { guard: { type: "isNotAtStart" }, target: "away" },
            ],
          },
        },
        top: { on: { reset: "idle" } },
        away: { on: { reset: "idle" } },
      },
    }
    const route = {
      screen: "picker",
      files: { html: "picker.html", css: "picker.css", handlers: ["isAtStart.js", "isNotAtStart.js"] },
    }
    const files = {
      "picker.html": `<section class="screen" data-screen="picker">
        <div id="region" data-live="picker" data-filter="id=eq.the" data-machine='${JSON.stringify(machine)}'
             data-empty-row='{"id":"the","phase":"idle"}'>
          <ul id="listbox"><li>one</li></ul>
        </div>
      </section>`,
      "picker.css": "",
      "isAtStart.js": `({ event }) => event.atStart === true`,
      "isNotAtStart.js": `({ event }) => event.atStart === false`,
    }
    const m = await mountScreen({ route, files, tables: { picker: [] }, seed: 1 })
    await m.settle()
    const region = m.one("#region")
    const seenAtStart: boolean[] = []
    const harness: WalkHarness = {
      field: () => m.store.rows("picker")[0]?.phase ?? "idle",
      fire: async (type, from, init) => {
        const el = from === undefined ? region : m.one(`[id="${from}"]`)
        if (type === "scrollend") {
          seenAtStart.push(Boolean(init?.atStart))
          const scrollTop = init?.atStart === true ? 0 : init?.atEnd === true ? 1000 : 500
          scrollOf(el, { clientHeight: 100, scrollHeight: 1100, scrollTop, reach: 0 })
          m.fire(el, "scrollend", { bubbles: false })
        } else {
          m.fire(el, type, init)
        }
        await m.settle()
      },
      wait: async () => {
        await m.settle()
      },
    }
    const result = await walkMachine(machine, harness, { owner: region })
    expect(result.shadowed).toEqual([])
    expect(result.unchecked).toEqual([])
    expect(seenAtStart).toContain(true)
    expect(seenAtStart).toContain(false)
    await m.stop()
  })
})

describe("scrollLint inside a repeated control", () => {
  const field = (marker: string) =>
    `<div data-live="expense"><template data-item><form><ui-combobox${marker}><ui-combobox-content data-on-scrollend="more"></ui-combobox-content></ui-combobox><ul data-on-scrollend="more"></ul></form></template></div>`

  // The generator refuses ids there and the component assigns its content one;
  // the terminal refuses the scroll of anything else without its own.
  it("asks no id of a repeated combobox's content, and still asks what is in and beside it", () => {
    const marked = field(' data-sdk-repeated="category"')
    expect(scrollLint(marked).length).toBe(1)
    expect(scrollLint(field("")).length).toBe(2)
    expect(scrollLint(marked.replace("</ui-combobox-content>", '<div data-on-scroll="more"></div></ui-combobox-content>')).length).toBe(2)
  })
})
