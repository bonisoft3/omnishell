/// <reference lib="dom" />
import { expect as browserExpect } from "npm:@playwright/test@1.65.1"
import { describe, expect, it, type Page, withPage } from "./harness.ts"

const ORIGIN = "http://localhost:4181"
const INTERPRETER = new URL("../interpreter/", import.meta.url)

const SCREEN = `<section class="screen" data-screen="join">
  <ul data-live="spot" data-on-animationend="toast"><template data-item><li><form data-entity="ask" data-action="create">
    <input id="link" name="other">
    <input class="field" name="link" required pattern=".*-code-.*" maxlength="20">
    <button type="button" class="fill" data-paste="link">Paste</button>
    <button class="send" data-paste="link">Paste and join</button>
    <button class="join" data-paste="link" data-paste-empty>Join</button>
    <p class="invalid" hidden>Paste a link.</p>
  </form></li></template></ul>
  <form data-entity="ask" data-action="create">
    <fieldset><input class="own" name="link"></fieldset>
    <button class="keyed" data-paste="link" shortcut="mod+e">Paste and join</button>
  </form>
</section>`

const STYLE = `[data-paste-state="failed"] { animation: said 1ms } @keyframes said { from { opacity: .5 } }`

const PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="shell"></div>
<script type="module">
  import { interpretScreen } from "./screen.js"
  const rows = { ask: [], toast: [], spot: [{ id: "s" }] }
  const heard = []
  const leaving = new AbortController()
  for (const type of ["input", "change"]) document.addEventListener(type, (e) => heard.push(type + " " + e.target.value))
  window.lab = { asks: () => rows.ask.map((row) => row.link), toasts: () => rows.toast.length, heard, leave: () => leaving.abort() }
  await interpretScreen(document.getElementById("shell"), location.origin + "/", {
    screen: "join",
    files: { html: "screen.html", css: "screen.css", handlers: ["toast.js"] },
    states: ["loading", "empty", "populated"],
  }, {
    query: async (table) => rows[table].map((r) => ({ ...r })),
    subscribe: () => () => {},
    add: async (table, list) => { rows[table].push(...list) },
  }, {}, { signal: leaving.signal })
  window.ready = true
</script></body></html>`

type Lab = { asks(): string[]; toasts(): number; heard: string[]; leave(): void; give(text: string): void; refuse(): void; reads: number }

/** The screen over a clipboard the test answers for: engines differ in whether
 * a test may read theirs. `later` holds each read until `give` or `refuse`. */
async function open(page: Page, clipboard: string | null | "later", search = "") {
  await page.addInitScript((held) => {
    const lab = { reads: 0 } as unknown as Lab
    const readText = () => {
      lab.reads++
      Object.assign((globalThis as unknown as { lab: Lab }).lab, { reads: lab.reads })
      if (held === null) return Promise.reject(new DOMException("denied", "NotAllowedError"))
      if (held !== "later") return Promise.resolve(held)
      const { promise, resolve, reject } = Promise.withResolvers<string>()
      Object.assign((globalThis as unknown as { lab: Lab }).lab, { give: resolve, refuse: () => reject(new Error("denied")) })
      return promise
    }
    Object.defineProperty(navigator, "clipboard", { value: { readText }, configurable: true })
  }, clipboard)
  await page.route("**/*", async (route) => {
    const { pathname } = new URL(route.request().url())
    const served: Record<string, [string, string]> = {
      "/": ["text/html", PAGE],
      "/screen.html": ["text/html", SCREEN],
      "/screen.css": ["text/css", STYLE],
      "/toast.js": ["text/javascript", `({event}) => ({ effects: [{ op: "create", entity: "toast", values: { said: event.type } }] })`],
    }
    const [contentType, body] = served[pathname] ?? ["text/javascript", await Deno.readTextFile(new URL(pathname.slice(1), INTERPRETER))]
    return route.fulfill({ contentType: `${contentType}; charset=utf-8`, body })
  })
  await page.goto(`${ORIGIN}/${search}`)
  await page.waitForFunction(() => (globalThis as unknown as { ready?: boolean }).ready === true)
}

const lab = <T>(page: Page, read: (lab: Lab) => T) => page.evaluate(`(${read})(window.lab)`) as Promise<T>
const asks = (page: Page) => browserExpect.poll(() => lab(page, (l) => l.asks()))
const state = (page: Page, button: string, value: string) => browserExpect(page.locator(button)).toHaveAttribute("data-paste-state", value)

describe("a paste button", () => {
  it("fills its field as a reader's paste would, and says so for a moment", () =>
    withPage(async (page) => {
      await open(page, "  my-code-1\n")
      await page.locator(".field").fill("typed")
      await page.locator(".fill").click()
      await state(page, ".fill", "pasted")
      await browserExpect(page.locator(".field")).toHaveValue("my-code-1")
      expect((await lab(page, (l) => l.heard)).slice(-2)).toEqual(["input my-code-1", "change my-code-1"])
      await asks(page).toEqual([])
      await browserExpect(page.locator(".fill")).not.toHaveAttribute("data-paste-state")
    }))

  // Regression: a form's elements are looked up by id as well as by name.
  it("fills the field of that name, not one whose id it is", () =>
    withPage(async (page) => {
      await open(page, "my-code-1")
      await page.locator(".fill").click()
      await browserExpect(page.locator(".field")).toHaveValue("my-code-1")
      await browserExpect(page.locator("#link")).toHaveValue("")
    }))

  it("keeps to the field's length", () =>
    withPage(async (page) => {
      await open(page, "my-code-1234567890123456789")
      await page.locator(".fill").click()
      await browserExpect(page.locator(".field")).toHaveValue("my-code-123456789012")
    }))

  it("submits its form with what it pasted, once", () =>
    withPage(async (page) => {
      await open(page, "my-code-1")
      await page.locator(".field").fill("old-code-0")
      await page.locator(".send").click()
      await state(page, ".send", "pasted")
      await asks(page).toEqual(["my-code-1"])
    }))

  it("submits nothing the form refuses", () =>
    withPage(async (page) => {
      await open(page, "a shopping list")
      await page.locator(".send").click()
      await state(page, ".send", "pasted")
      await browserExpect(page.locator(".field")).toHaveValue("a shopping list")
      await asks(page).toEqual([])
    }))

  it("with data-paste-empty, reads nothing when the field is filled", () =>
    withPage(async (page) => {
      await open(page, "my-code-1")
      await page.locator(".field").fill("typed-code-2")
      await page.locator(".join").click()
      await asks(page).toEqual(["typed-code-2"])
      expect(await lab(page, (l) => l.reads ?? 0)).toBe(0)
    }))

  it("with data-paste-empty, pastes and submits when it is empty", () =>
    withPage(async (page) => {
      await open(page, "my-code-1")
      await page.locator(".join").click()
      await asks(page).toEqual(["my-code-1"])
    }))

  // Regression: Enter clicks the form's first submit button, here a paste one,
  // which replaced what the reader had typed with the clipboard.
  it("reads nothing when Enter submits the form", () =>
    withPage(async (page) => {
      await open(page, "my-code-1")
      await page.locator(".field").press("Enter")
      await browserExpect(page.locator(".invalid")).toBeVisible()
      await page.locator(".field").fill("typed-code-2")
      await page.locator(".field").press("Enter")
      await asks(page).toEqual(["typed-code-2"])
      expect(await lab(page, (l) => l.reads ?? 0)).toBe(0)
    }))

  it("is pressed from the keyboard as from a pointer", () =>
    withPage(async (page) => {
      await open(page, "my-code-1")
      await page.locator(".send").press("Enter")
      await asks(page).toEqual(["my-code-1"])
    }))

  for (const [why, clipboard] of [["refuses", null], ["holds nothing", ""]] as const) {
    it(`says what an empty form lacks when the clipboard ${why}`, () =>
      withPage(async (page) => {
        await open(page, clipboard)
        await page.locator(".join").click()
        await state(page, ".join", "failed")
        await browserExpect(page.locator(".invalid")).toBeVisible()
        await browserExpect(page.locator(".field")).toBeFocused()
        await asks(page).toEqual([])
      }))
  }

  it("with data-paste-empty, keeps what the reader typed while the browser asked", () =>
    withPage(async (page) => {
      await open(page, "later")
      await page.locator(".join").click()
      await state(page, ".join", "pending")
      await page.locator(".field").fill("typed-code-2")
      await lab(page, (l) => l.give("my-code-1"))
      await asks(page).toEqual(["typed-code-2"])
    }))

  for (const [why, clipboard] of [["refuses", null], ["holds nothing", ""]] as const) {
    it(`leaves the field to the reader when the clipboard ${why}, and tells no handler`, () =>
      withPage(async (page) => {
        await open(page, clipboard)
        await page.locator(".field").fill("typed-code-2")
        await page.locator(".send").click()
        await state(page, ".send", "failed")
        await browserExpect(page.locator(".field")).toBeFocused()
        await browserExpect(page.locator(".field")).toHaveValue("typed-code-2")
        await page.waitForTimeout(200)
        await asks(page).toEqual([])
        expect(await lab(page, (l) => l.toasts())).toBe(0)
      }))
  }

  // A browser may ask its reader first, for as long as they take.
  it("waits for the reader's leave, and drops what comes once the screen is left", () =>
    withPage(async (page) => {
      await open(page, "later")
      await page.locator(".fill").click()
      await state(page, ".fill", "pending")
      await lab(page, (l) => l.give("my-code-1"))
      await browserExpect(page.locator(".field")).toHaveValue("my-code-1")
      await page.locator(".send").click()
      await state(page, ".send", "pending")
      await lab(page, (l) => { l.leave(); l.give("late-code-2") })
      await page.waitForTimeout(100)
      expect((await lab(page, (l) => l.heard)).at(-1)).toBe("change my-code-1")
      await asks(page).toEqual([])
    }))

  // Regression: the read outlived the form's own submission, then replaced the
  // typed link and submitted a second one.
  it("ends a read its form was submitted under", () =>
    withPage(async (page) => {
      await open(page, "later")
      await page.locator(".send").click()
      await state(page, ".send", "pending")
      await page.locator(".field").fill("typed-code-2")
      await page.locator(".join").click()
      await asks(page).toEqual(["typed-code-2"])
      await browserExpect(page.locator("[data-paste-state]")).toHaveCount(0)
      await lab(page, (l) => l.give("late-code-1"))
      await page.waitForTimeout(200)
      await asks(page).toEqual(["typed-code-2"])
      expect(await lab(page, (l) => l.heard.filter((said) => said.includes("late")))).toEqual([])
      await browserExpect(page.locator("[data-paste-state]")).toHaveCount(0)
    }))

  it("ends a read when another paste is pressed in its form", () =>
    withPage(async (page) => {
      await open(page, "later")
      await page.locator(".send").click()
      await state(page, ".send", "pending")
      await page.evaluate(() => { const { lab } = globalThis as unknown as { lab: Lab & { first(text: string): void } }; lab.first = lab.give })
      await page.locator(".fill").click()
      await state(page, ".fill", "pending")
      await browserExpect(page.locator(".send")).not.toHaveAttribute("data-paste-state")
      await page.evaluate(() => (globalThis as unknown as { lab: { first(text: string): void } }).lab.first("late-code-1"))
      await lab(page, (l) => l.give("my-code-2"))
      await state(page, ".fill", "pasted")
      await browserExpect(page.locator(".field")).toHaveValue("my-code-2")
      await asks(page).toEqual([])
    }))

  // Regression: a shortcut's click, which has no pointer behind it either, was
  // taken for Enter in the field, and submitted what the field held.
  it("is pressed by its shortcut while the reader is in the field", () =>
    withPage(async (page) => {
      await open(page, "my-code-1")
      await page.locator(".own").fill("old-code-0")
      await page.keyboard.press("ControlOrMeta+e")
      await asks(page).toEqual(["my-code-1"])
    }))

  // Regression: a script writes to a field its reader may no longer edit.
  it("writes nothing to a field closed while the browser asked", () =>
    withPage(async (page) => {
      await open(page, "later")
      await page.locator(".keyed").click()
      await state(page, ".keyed", "pending")
      await page.evaluate(() => { document.querySelector("fieldset")!.disabled = true })
      await lab(page, (l) => l.give("my-code-1"))
      await state(page, ".keyed", "failed")
      await browserExpect(page.locator(".own")).toHaveValue("")
      await asks(page).toEqual([])
    }))

  // What the reader's clipboard holds is in no recording.
  it("reads nothing under a held clock", () =>
    withPage(async (page) => {
      await open(page, "my-code-1", "?clock=manual&epoch=2026-01-01T00:00:00Z&seed=1")
      await page.locator(".fill").click()
      await state(page, ".fill", "failed")
      expect(await lab(page, (l) => l.reads ?? 0)).toBe(0)
    }))
})
