/// <reference lib="dom" />
// The clipboard belongs to a real engine: whether a write promised its text
// during the click still lands when the text comes later is the engine's word.
import { expect as browserExpect } from "npm:@playwright/test@1.65.1"
import { browserName, describe, expect, it, type Page, withPage } from "./harness.ts"

// The clipboard exists only in a secure context, which localhost is.
const ORIGIN = "http://localhost:4179"
const INTERPRETER = new URL("../interpreter/", import.meta.url)

const SCREEN = `<section class="screen" data-screen="pay">
  <ul id="advances" data-live="advance" data-on-copied="toast" data-on-copyfailed="toast" data-on-animationend="toast"><template data-item><li>
    <button type="button" class="plain" data-copy="{pix}">Copy key</button>
    <form data-entity="ask" data-action="create">
      <input type="hidden" name="advance" data-value="{id}">
      <button class="asked" data-copy-from="answers">Copy account</button>
    </form>
    <form data-entity="ask" data-action="create">
      <input type="hidden" name="id" data-value="{id}">
      <button class="keyed" data-copy-from="answers">Copy under a key of its own</button>
    </form>
    <form data-entity="ask" data-action="create">
      <input name="advance" required>
      <button class="direct" data-copy="{pix}">Copy and submit</button>
    </form>
    <button type="button" class="handled" data-copy-from="answers" data-on-click="ask">Copy by handler</button>
  </li></template></ul>
  <div id="answers" data-live="answer" hidden><template data-item><div>
    <span id="nested" data-live="nested"><template data-item><data data-copy="{value}" data-copy-answer="{ask}"></data></template></span>
    <data data-copy="{value}" data-copy-answer="{ask}"></data>
  </div></template></div>
</section>`

// The outcome drawn as motion, which bubbles to a region like any event.
const STYLE = `[data-copy-state="copied"] { animation: said 1ms } @keyframes said { from { opacity: .5 } }`

const PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="shell"></div>
<script type="module">
  import { interpretScreen } from "./screen.js"
  const rows = { toast: [], advance: [{ id: "a1", pix: "key-1" }], ask: [], nested: [], answer: [{ id: "old", ask: "an earlier press", value: "someone else's" }] }
  const subs = []
  const wake = () => Promise.all(subs.map((fn) => fn()))
  const outcomes = []
  // Each value the state took, though several may land in one delivery.
  new MutationObserver((records) => records.forEach(({ target, attributeName }, i) => {
    const next = records.slice(i + 1).find((r) => r.target === target)
    const state = next ? next.oldValue : target.getAttribute(attributeName)
    if (state === "copied" || state === "failed") outcomes.push(state + " " + target.className)
  })).observe(document, { subtree: true, attributeFilter: ["data-copy-state"], attributeOldValue: true })
  let refuse = false
  let taken
  const leaving = new AbortController()
  const store = {
    query: async (table) => {
      const read = rows[table].map((r) => ({ ...r }))
      if (table === "answer" && taken) { const take = taken; taken = undefined; take() }
      return read
    },
    subscribe: (_t, fn) => { subs.push(fn); return () => {} },
    add: async (table, list) => {
      if (refuse) throw Object.assign(new Error("refused"), { name: "NonRetriableError" })
      rows[table].push(...list)
    },
  }
  window.lab = {
    outcomes,
    asks: () => rows.ask,
    toasts: () => rows.toast.map((row) => row.said),
    refuse: () => { refuse = true },
    leave: () => leaving.abort(),
    // Drawn by one pass and deleted by the one queued behind it.
    glimpse: (value) => {
      const row = { id: crypto.randomUUID(), ask: rows.ask.at(-1).id, value }
      rows.answer.push(row)
      taken = () => { rows.answer.splice(rows.answer.indexOf(row), 1); wake() }
      return wake()
    },
    nest: (value) => { rows.nested.push({ id: "n", ask: rows.ask.at(-1).id, value }); return wake() },
    answer: (value, ask = rows.ask.at(-1).id) => { rows.answer.push({ id: crypto.randomUUID(), ask, value }); return wake() },
  }
  await interpretScreen(document.getElementById("shell"), location.origin + "/", {
    screen: "pay",
    files: { html: "screen.html", css: "screen.css", handlers: ["ask.js", "toast.js"] },
    states: ["loading", "empty", "populated"],
  }, store, {}, { signal: leaving.signal })
  window.ready = true
</script></body></html>`

async function open(page: Page, search = "") {
  // The headless shell denies every write; Chrome allows a gesture's.
  if (browserName === "chromium") await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: ORIGIN })
  await page.route("**/*", async (route) => {
    const { pathname } = new URL(route.request().url())
    const served: Record<string, [string, string]> = {
      "/": ["text/html", PAGE],
      "/screen.html": ["text/html", SCREEN],
      "/screen.css": ["text/css", STYLE],
      "/toast.js": ["text/javascript", `({event}) => ({ effects: [{ op: "create", entity: "toast", values: { said: event.type } }] })`],
      "/ask.js": ["text/javascript", `({context, event}) => ({ effects: [{ op: "create", entity: "ask", values: { id: event.press, advance: event.id } }] })`],
    }
    const [contentType, body] = served[pathname] ?? ["text/javascript", await Deno.readTextFile(new URL(pathname.slice(1), INTERPRETER))]
    return route.fulfill({ contentType: `${contentType}; charset=utf-8`, body })
  })
  await page.goto(`${ORIGIN}/${search}`)
  await page.waitForFunction(() => (globalThis as unknown as { ready?: boolean }).ready === true)
}

const outcomes = (page: Page) => browserExpect.poll(() => page.evaluate(() => (globalThis as unknown as { lab: { outcomes: string[] } }).lab.outcomes))
const asks = (page: Page) => browserExpect.poll(() => page.evaluate(() => (globalThis as unknown as { lab: { asks(): unknown[] } }).lab.asks().length))
// Pasted, as a reader would, since not every engine lets a test read it.
async function pasted(page: Page) {
  await page.evaluate(() => {
    document.getElementById("paste")?.remove()
    const field = document.createElement("textarea")
    field.id = "paste"
    document.body.append(field)
    field.focus()
  })
  await page.keyboard.press("ControlOrMeta+v")
  return await page.locator("#paste").inputValue()
}

describe("a copy button", () => {
  it("copies the text it carries, and says so for a moment", () =>
    withPage(async (page) => {
      await open(page)
      await page.locator(".plain").click()
      await outcomes(page).toEqual(["copied plain"])
      await browserExpect(page.locator(".plain")).toHaveAttribute("data-copy-state", "copied")
      expect(await pasted(page)).toBe("key-1")
      await browserExpect(page.locator(".plain")).not.toHaveAttribute("data-copy-state")
    }))

  for (const button of ["asked", "handled"]) {
    it(`copies the answer to its own press, which comes after the click (${button})`, () =>
      withPage(async (page) => {
        await open(page)
        await page.locator(".plain").click()
        await outcomes(page).toHaveLength(1)
        await page.locator(`.${button}`).click()
        await asks(page).toBe(1)
        await browserExpect(page.locator(`.${button}`)).toHaveAttribute("data-copy-state", "pending")
        // Another press's row is drawn first, and is not this one's.
        await page.evaluate(() => (globalThis as unknown as { lab: { answer(value: string, ask: string): unknown } }).lab.answer("not yours", "another press"))
        // Nor is one in a region nested in the answers'.
        await page.evaluate(() => (globalThis as unknown as { lab: { nest(value: string): unknown } }).lab.nest("another region's"))
        await page.waitForTimeout(1500)
        await outcomes(page).toHaveLength(1)
        await page.evaluate(() => (globalThis as unknown as { lab: { answer(value: string): unknown } }).lab.answer("Banco 1, conta 2"))
        await outcomes(page).toEqual(["copied plain", `copied ${button}`])
        expect(await pasted(page)).toBe("Banco 1, conta 2")
      }))
  }

  it("fails, leaving the clipboard as it was, when its answer is empty or its write is refused", () =>
    withPage(async (page) => {
      await open(page)
      await page.locator(".plain").click()
      await outcomes(page).toHaveLength(1)
      await page.locator(".asked").click()
      await asks(page).toBe(1)
      await page.evaluate(() => (globalThis as unknown as { lab: { answer(value: null): unknown } }).lab.answer(null))
      await outcomes(page).toEqual(["copied plain", "failed asked"])
      await page.evaluate(() => (globalThis as unknown as { lab: { refuse(): void } }).lab.refuse())
      await page.locator(".asked").click()
      await outcomes(page).toEqual(["copied plain", "failed asked", "failed asked"])
      expect(await pasted(page)).toBe("key-1")
    }))

  it("says its own text was copied though the form it submits is invalid", () =>
    withPage(async (page) => {
      await open(page)
      await page.locator(".direct").click()
      await outcomes(page).toEqual(["copied direct"])
      await asks(page).toBe(0)
    }))

  it("copies an answer whose row is deleted as soon as it is drawn", () =>
    withPage(async (page) => {
      await open(page)
      await page.locator(".asked").click()
      await asks(page).toBe(1)
      await page.evaluate(() => (globalThis as unknown as { lab: { glimpse(value: string): unknown } }).lab.glimpse("Banco 1"))
      await outcomes(page).toEqual(["copied asked"])
      expect(await pasted(page)).toBe("Banco 1")
    }))

  // Such a row could be answered already, by another press.
  it("refuses a form that names its own key, writing nothing", () =>
    withPage(async (page) => {
      await open(page)
      await page.locator(".keyed").click()
      await outcomes(page).toEqual(["failed keyed"])
      await asks(page).toBe(0)
    }))

  it("fails after ten seconds though the browser still holds its write", () =>
    withPage(async (page) => {
      await page.clock.install()
      await page.addInitScript(() => Object.assign(navigator.clipboard, { write: () => new Promise(() => {}) }))
      await open(page)
      await page.locator(".asked").click()
      await asks(page).toBe(1)
      await page.evaluate(() => (globalThis as unknown as { lab: { answer(value: string): unknown } }).lab.answer("Banco 1"))
      await outcomes(page).toEqual([])
      await page.clock.runFor(10_000)
      await outcomes(page).toEqual(["failed asked"])
      await page.clock.runFor(2_000)
      await browserExpect(page.locator(".asked")).not.toHaveAttribute("data-copy-state")
    }))

  it("fails in a browser that has only part of the clipboard", () =>
    withPage(async (page) => {
      await page.addInitScript(() => Object.assign(globalThis, { ClipboardItem: undefined }))
      await open(page)
      await page.locator(".asked").click()
      await outcomes(page).toEqual(["failed asked"])
    }))

  // The browser's answer is in no row, so a replay cannot know it: an app that
  // could hear it would write rows its replay does not.
  it("writes the same rows whether the browser took the text or refused it", async () => {
    const written = (search: string) =>
      withPage(async (page) => {
        await page.addInitScript(() => {
          const refuse = () => Promise.reject(new Error("denied"))
          Object.assign(navigator.clipboard, { write: refuse, writeText: refuse })
        })
        await open(page, search)
        for (const [i, button] of ["plain", "asked", "handled"].entries()) {
          await page.locator(`.${button}`).click()
          if (button !== "plain") {
            await asks(page).toBe(i)
            await page.evaluate(() => (globalThis as unknown as { lab: { answer(value: string): unknown } }).lab.answer("Banco 1"))
          }
          await outcomes(page).toHaveLength(i + 1)
        }
        // The motion that draws the last outcome has ended.
        await page.waitForTimeout(300)
        const shown = await page.evaluate(() => (globalThis as unknown as { lab: { outcomes: string[] } }).lab.outcomes)
        const rows = await page.evaluate(() => {
          const { lab } = globalThis as unknown as { lab: { asks(): unknown[]; toasts(): string[] } }
          return { asks: lab.asks(), toasts: lab.toasts() }
        })
        return { shown, rows }
      })
    const session = await written("?seed=1")
    const replay = await written("?seed=1&clock=manual&epoch=2026-01-01T00:00:00Z")
    expect(session.shown).toEqual(["failed plain", "failed asked", "failed handled"])
    expect(replay.shown).toEqual(["copied plain", "copied asked", "copied handled"])
    expect(replay.rows).toEqual(session.rows)
    expect(session.rows.toasts).toEqual([])
  })

  it("leaves no wait and no mark behind on a screen that is left", () =>
    withPage(async (page) => {
      await open(page, "?clock=manual&epoch=2026-01-01T00:00:00Z&seed=1")
      const left = await page.evaluate(() => {
        const { lab, __prontoClock: clock } = globalThis as unknown as { lab: { leave(): void }; __prontoClock: { due(): { label: { kind: string } }[] } }
        const button = document.querySelector<HTMLButtonElement>(".plain")!
        const waits = () => clock.due().filter((wait) => wait.label.kind === "copy").length
        button.click()
        const pressed = waits()
        lab.leave()
        const after = waits()
        button.click()
        return { pressed, after, again: waits(), marked: button.hasAttribute("data-copy-state") }
      })
      expect(left).toEqual({ pressed: 1, after: 0, again: 0, marked: false })
    }))

  it("fails when no answer comes, and writes nothing under a held clock", () =>
    withPage(async (page) => {
      await page.addInitScript(() => {
        const refuse = () => { throw new Error("the clipboard was written under a held clock") }
        Object.assign(navigator.clipboard, { write: refuse, writeText: refuse })
      })
      await open(page, "?clock=manual&epoch=2026-01-01T00:00:00Z&seed=1")
      await page.locator(".plain").click()
      await outcomes(page).toEqual(["copied plain"])
      await page.locator(".asked").click()
      await asks(page).toBe(1)
      await page.evaluate(() => (globalThis as unknown as { __prontoClock: { advance(ms: number): void } }).__prontoClock.advance(10_000))
      await outcomes(page).toEqual(["copied plain", "failed asked"])
      await page.evaluate(() => (globalThis as unknown as { __prontoClock: { advance(ms: number): void } }).__prontoClock.advance(2_000))
      await browserExpect(page.locator("[data-copy-state]")).toHaveCount(0)
    }))
})
