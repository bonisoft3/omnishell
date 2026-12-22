// Real-browser scroll observations: CSS --scroll-reach (rem/calc()) resolves
// to layout pixels via CSS.registerProperty + getComputedStyle, native
// scrollend drives a pure-reduce load-more list, scroll coalesces per frame,
// and a machine region hears a nested listbox's non-bubbling scrollend via
// capture phase.
import { readFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it, type Page, withPage } from "./harness.ts"

const interpreter = path.join(path.dirname(fileURLToPath(import.meta.url)), "../interpreter")
const ORIGIN = "http://scroll.test"

const MORE_HANDLER = `({ context, event }) => {
  if (!event.atEnd) return { updates: [] };
  const hidden = (context.rows.entry ?? []).filter((r) => r.shown === "no").slice(0, 10);
  return {
    updates: hidden.map((r) => ({ op: "patch", entity: "entry", id: r.id, row: { shown: "yes" } })),
  };
}`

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
      calls: (context.rows.obs?.[0]?.calls ?? 0) + 1,
    },
  }],
})`

const FEED_HTML = `<section class="screen" data-screen="feed">
  <ul id="feed-list" class="feed-list" data-live="entry" data-filter="shown=eq.yes" data-order="id.asc" data-reads="entry" data-on-scrollend="more">
    <template data-item><li class="feed-item" data-text="{title}"></li></template>
  </ul>
</section>`

const FEED_CSS = `
.feed-list { height: 200px; overflow-y: auto; margin: 0; padding: 0; list-style: none; --scroll-reach: 24px; }
.feed-item { height: 40px; }
`

const REACH_HTML = `<section class="screen" data-screen="reach">
  <div id="scroller-rem" class="scroller-rem" data-live="obs" data-filter="id=eq.the" data-reads="obs" data-on-scrollend="record">
    <div class="spacer"></div>
  </div>
  <div id="scroller-calc" class="scroller-calc" data-live="obs" data-filter="id=eq.the" data-reads="obs" data-on-scrollend="record">
    <div class="spacer"></div>
  </div>
  <div id="scroller-raf" class="scroller-raf" data-live="obs" data-filter="id=eq.the" data-reads="obs" data-on-scroll="record">
    <div class="spacer"></div>
  </div>
</section>`

const REACH_CSS = `
html { font-size: 16px; }
.scroller-rem { height: 100px; overflow-y: auto; --scroll-reach: 1.5rem; }
.scroller-calc { height: 100px; overflow-y: auto; --scroll-reach: calc(1rem + 8px); }
.scroller-raf { height: 100px; overflow-y: auto; --scroll-reach: 0px; }
.spacer { height: 500px; }
`

const MACHINE_CHART = JSON.stringify({
  field: "phase",
  initial: "idle",
  states: {
    idle: {
      on: {
        "scrollend@listbox": [{
          target: "reached",
          assign: {
            y: { type: "event", params: { field: "scrollY" } },
            atEnd: { type: "event", params: { field: "atEnd" } },
          },
        }],
      },
    },
    reached: {},
  },
})

const MACHINE_HTML = `<section class="screen" data-screen="picker">
  <div id="region" data-live="picker" data-filter="id=eq.the" data-machine='${MACHINE_CHART}'
       data-empty-row='{"id":"the","phase":"idle","y":0,"atEnd":false}'>
    <ul id="listbox" class="listbox">
      <li>1</li><li>2</li><li>3</li><li>4</li><li>5</li>
      <li>6</li><li>7</li><li>8</li><li>9</li><li>10</li>
    </ul>
    <output id="phase" data-text="{phase}"></output>
  </div>
</section>`

const MACHINE_CSS = `
.listbox { height: 100px; overflow-y: auto; margin: 0; padding: 0; list-style: none; --scroll-reach: 0px; }
.listbox li { height: 40px; }
`

function pageHtml(routeJson: string, tablesJson: string) {
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>scroll observations</title></head>
<body><div id="shell"></div>
<script type="module">
  import "./vendor/ses.umd.min.js"
  import { ensureSes } from "./jessie.js"
  import { interpretScreen } from "./screen.js"
  await ensureSes()
  const tables = ${tablesJson}
  const subs = new Map()
  const emit = async (table) => {
    for (const fn of [...(subs.get(table) ?? [])]) await fn()
  }
  const match = (row, filter) => {
    if (!filter) return true
    return filter.split("&").every((part) => {
      const m = /^([^=]+)=eq\\.(.+)$/.exec(part)
      if (!m) return true
      return String(row[m[1]]) === decodeURIComponent(m[2])
    })
  }
  const select = (table, opts = {}) => {
    let rows = (tables[table] ?? []).filter((r) => match(r, opts.filter))
    if (opts.order === "id.asc") rows = [...rows].sort((a, b) => String(a.id).localeCompare(String(b.id)))
    return rows
  }
  const store = {
    answer: (table, opts) => select(table, opts),
    query: async (table, _order, opts) => select(table, { ...opts, order: _order }),
    write: async (table, edits, _refused, applied) => {
      const list = tables[table] ?? (tables[table] = [])
      for (const e of edits) {
        const idx = list.findIndex((r) => r.id === e.key)
        if (idx >= 0) list[idx] = { ...list[idx], ...e.row, id: e.key }
        else list.push({ ...e.row, id: e.key })
      }
      applied?.()
      await emit(table)
    },
    subscribe: (table, fn) => {
      let set = subs.get(table)
      if (!set) subs.set(table, (set = new Set()))
      set.add(fn)
      return () => set.delete(fn)
    },
    create: async () => {},
    update: async (table, key, patch) => {
      const list = tables[table] ?? []
      const idx = list.findIndex((r) => r.id === key)
      if (idx >= 0) list[idx] = { ...list[idx], ...patch }
      await emit(table)
    },
    patch: async (table, edits, _refused, applied) => {
      const list = tables[table] ?? []
      for (const e of edits) {
        const idx = list.findIndex((r) => r.id === e.key)
        if (idx >= 0) list[idx] = { ...list[idx], ...(e.changes ?? e.row), id: e.key }
      }
      applied?.()
      await emit(table)
    },
    remove: async () => {},
    put: async (table, row) => {
      const list = tables[table] ?? (tables[table] = [])
      const idx = list.findIndex((r) => r.id === row.id)
      if (idx >= 0) list[idx] = row
      else list.push(row)
      await emit(table)
    },
    upsert: async (table, row) => {
      const list = tables[table] ?? (tables[table] = [])
      const idx = list.findIndex((r) => r.id === row.id)
      if (idx >= 0) list[idx] = row
      else list.push(row)
      await emit(table)
    },
  }
  window.__tables = tables
  await interpretScreen(document.getElementById("shell"), location.origin + "/", ${routeJson}, store, {}, {})
  window.__ready = true
</script>
</body></html>`
}

async function open(
  page: Page,
  route: { screen: string; files: { html: string; css: string; handlers: string[] }; states: string[] },
  files: Record<string, string>,
  tables: Record<string, unknown[]>,
): Promise<void> {
  await page.route("**/*", async (r) => {
    const url = new URL(r.request().url())
    if (url.origin !== ORIGIN) return r.abort()
    if (url.pathname === "/") {
      return r.fulfill({ contentType: "text/html; charset=utf-8", body: pageHtml(JSON.stringify(route), JSON.stringify(tables)) })
    }
    const key = url.pathname.slice(1)
    if (key in files) {
      const contentType = key.endsWith(".html")
        ? "text/html; charset=utf-8"
        : key.endsWith(".css")
        ? "text/css"
        : "text/javascript; charset=utf-8"
      return r.fulfill({ contentType, body: files[key] })
    }
    if (/\.js$/.test(url.pathname)) {
      return r.fulfill({
        contentType: "text/javascript; charset=utf-8",
        body: await readFile(path.join(interpreter, url.pathname.slice(1)), "utf8"),
      })
    }
    return r.abort()
  })
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error("[browser console]", msg.text())
  })
  page.on("pageerror", (err) => console.error("[browser pageerror]", err.message))
  await page.goto(`${ORIGIN}/?clock=manual&seed=1`)
  await page.waitForFunction(() => (globalThis as { __ready?: boolean }).__ready === true)
  await page.waitForFunction(() => (globalThis as { __prontoBusy: () => { regions: number } }).__prontoBusy().regions === 0)
}

const idle = (page: Page) =>
  page.waitForFunction(() => (globalThis as { __prontoBusy: () => { regions: number } }).__prontoBusy().regions === 0)

const scrollToAndWaitEnd = async (page: Page, selector: string, top: number) => {
  await page.evaluate(async ({ sel, top }) => {
    const el = document.querySelector(sel) as HTMLElement
    await new Promise<void>((resolve) => {
      el.addEventListener("scrollend", () => resolve(), { once: true })
      el.scrollTop = top
    })
  }, { sel: selector, top })
  await idle(page)
}

describe("scroll observations in Chromium", () => {
  it("loads the next 10 items on native scrollend and writes nothing once all are shown", async () => {
    await withPage(async (page) => {
      const entries = Array.from({ length: 30 }, (_, i) => ({
        id: `e${String(i + 1).padStart(2, "0")}`,
        title: `Entry ${i + 1}`,
        shown: i < 10 ? "yes" : "no",
      }))
      await open(
        page,
        { screen: "feed", files: { html: "feed.html", css: "feed.css", handlers: ["more.js"] }, states: ["loading", "empty", "populated"] },
        { "feed.html": FEED_HTML, "feed.css": FEED_CSS, "more.js": MORE_HANDLER },
        { entry: entries },
      )
      expect(await page.locator(".feed-item").count()).toBe(10)

      await scrollToAndWaitEnd(page, "#feed-list", 400)
      expect(await page.locator(".feed-item").count()).toBe(20)

      await scrollToAndWaitEnd(page, "#feed-list", 800)
      expect(await page.locator(".feed-item").count()).toBe(30)

      await scrollToAndWaitEnd(page, "#feed-list", 1200)
      expect(await page.locator(".feed-item").count()).toBe(30)
    })
  })

  it("resolves rem and calc() --scroll-reach values to layout pixels and coalesces scroll per frame", async () => {
    await withPage(async (page) => {
      await open(
        page,
        { screen: "reach", files: { html: "reach.html", css: "reach.css", handlers: ["record.js"] }, states: ["loading", "empty", "populated"] },
        { "reach.html": REACH_HTML, "reach.css": REACH_CSS, "record.js": RECORD_HANDLER },
        { obs: [{ id: "the", type: "", from: "", scrollY: 0, scrollX: 0, atEnd: "false", atStart: "false", calls: 0 }] },
      )

      // maxY = 500 - 100 = 400; 1.5rem = 24px -> threshold remaining <= 25 (scrollTop >= 375)
      await scrollToAndWaitEnd(page, "#scroller-rem", 370)
      expect(await page.evaluate(() => (window as unknown as { __tables: { obs: Record<string, unknown>[] } }).__tables.obs[0].atEnd)).toBe("false")
      await scrollToAndWaitEnd(page, "#scroller-rem", 376)
      expect(await page.evaluate(() => (window as unknown as { __tables: { obs: Record<string, unknown>[] } }).__tables.obs[0].atEnd)).toBe("true")

      // calc(1rem + 8px) = 24px -> same threshold
      await scrollToAndWaitEnd(page, "#scroller-calc", 370)
      expect(await page.evaluate(() => (window as unknown as { __tables: { obs: Record<string, unknown>[] } }).__tables.obs[0].atEnd)).toBe("false")
      await scrollToAndWaitEnd(page, "#scroller-calc", 376)
      expect(await page.evaluate(() => (window as unknown as { __tables: { obs: Record<string, unknown>[] } }).__tables.obs[0].atEnd)).toBe("true")

      // Rapid scroll events coalesce into one delivery per animation frame
      const callsBefore = await page.evaluate(() => (window as unknown as { __tables: { obs: { calls: number }[] } }).__tables.obs[0].calls)
      await page.evaluate(() => {
        const el = document.querySelector("#scroller-raf") as HTMLElement
        el.scrollTop = 100
        el.dispatchEvent(new Event("scroll"))
        el.scrollTop = 200
        el.dispatchEvent(new Event("scroll"))
        el.scrollTop = 300
        el.dispatchEvent(new Event("scroll"))
      })
      await idle(page)
      const after = await page.evaluate(() => (window as unknown as { __tables: { obs: { calls: number; scrollY: number; from: string }[] } }).__tables.obs[0])
      expect(after.calls).toBe(callsBefore + 1)
      expect(after.from).toBe("scroller-raf")
      expect(after.scrollY).toBe(750)
    })
  })

  it("hears nested listbox scrollend in a machine region via capture phase", async () => {
    await withPage(async (page) => {
      await open(
        page,
        { screen: "picker", files: { html: "machine.html", css: "machine.css", handlers: [] }, states: ["loading", "empty", "populated"] },
        { "machine.html": MACHINE_HTML, "machine.css": MACHINE_CSS },
        { picker: [] },
      )
      expect(await page.textContent("#phase")).toBe("idle")
      await scrollToAndWaitEnd(page, "#listbox", 400)
      expect(await page.textContent("#phase")).toBe("reached")
      const row = await page.evaluate(() => (window as unknown as { __tables: { picker: Record<string, unknown>[] } }).__tables.picker[0])
      expect(row.y).toBe(1000)
      expect(row.atEnd).toBe(true)
    })
  })

  it("normalizes scrollX for RTL and block-axis proximity for vertical-rl", async () => {
    await withPage(async (page) => {
      const html = `<section class="screen" data-screen="modes">
        <div id="rtl" class="rtl" data-live="obs" data-filter="id=eq.the" data-reads="obs" data-on-scrollend="record">
          <div class="wide"></div>
        </div>
        <div id="vrl" class="vrl" data-live="obs" data-filter="id=eq.the" data-reads="obs" data-on-scrollend="record">
          <div class="wide"></div>
        </div>
      </section>`
      const css = `
        .rtl { width: 200px; height: 80px; overflow-x: auto; direction: rtl; --scroll-reach: 0px; }
        .vrl { width: 200px; height: 80px; overflow-x: auto; writing-mode: vertical-rl; --scroll-reach: 0px; }
        .wide { width: 600px; height: 60px; }
      `
      await open(
        page,
        { screen: "modes", files: { html: "modes.html", css: "modes.css", handlers: ["record.js"] }, states: ["loading", "empty", "populated"] },
        { "modes.html": html, "modes.css": css, "record.js": RECORD_HANDLER },
        { obs: [{ id: "the", type: "", from: "", scrollY: 0, scrollX: 0, atEnd: "false", atStart: "false", calls: 0 }] },
      )

      await page.evaluate(async () => {
        const el = document.querySelector("#rtl") as HTMLElement
        await new Promise<void>((resolve) => {
          el.addEventListener("scrollend", () => resolve(), { once: true })
          el.scrollLeft = -300
        })
      })
      await idle(page)
      expect(await page.evaluate(() => (window as unknown as { __tables: { obs: Record<string, unknown>[] } }).__tables.obs[0].scrollX)).toBe(750)

      await page.evaluate(async () => {
        const el = document.querySelector("#vrl") as HTMLElement
        await new Promise<void>((resolve) => {
          el.addEventListener("scrollend", () => resolve(), { once: true })
          el.scrollLeft = -200
        })
      })
      await idle(page)
      const mid = await page.evaluate(() => (window as unknown as { __tables: { obs: Record<string, unknown>[] } }).__tables.obs[0])
      expect(mid.scrollX).toBe(500)
      expect(mid.atStart).toBe("false")
      expect(mid.atEnd).toBe("false")

      await page.evaluate(async () => {
        const el = document.querySelector("#vrl") as HTMLElement
        await new Promise<void>((resolve) => {
          el.addEventListener("scrollend", () => resolve(), { once: true })
          el.scrollLeft = -400
        })
      })
      await idle(page)
      const end = await page.evaluate(() => (window as unknown as { __tables: { obs: Record<string, unknown>[] } }).__tables.obs[0])
      expect(end.scrollX).toBe(1000)
      expect(end.atEnd).toBe("true")
      expect(end.atStart).toBe("false")
    })
  })
})
