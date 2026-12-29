/// <reference lib="dom" />
// A game's keys beside fields: which element a key goes to, what its default
// does there and what a cancelled one leaves undone are the engine's word.
import { expect as browserExpect } from "npm:@playwright/test@1.65.1"
import { describe, expect, it, type Page, withPage } from "./harness.ts"

const ORIGIN = "http://localhost:4183"
const INTERPRETER = new URL("../interpreter/", import.meta.url)

const PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<button id="game">Game</button>
<form><input id="text" name="link"></form>
<textarea id="area"></textarea>
<select id="select"><option>one<option>two<option>bat</select>
<div id="rich" contenteditable="true"></div>
<div id="host"></div>
<input id="range" type="range" value="50"><input id="check" type="checkbox">
<script type="module">
  import { createKineticInput } from "./kinetic.js"
  document.getElementById("host").attachShadow({ mode: "open" }).innerHTML = '<input id="shadowed">'
  const keys = ["KeyA", "KeyB", "KeyC", "KeyV", "KeyW", "Backspace", "Enter", "ArrowLeft", "ArrowDown"]
  const input = createKineticInput({
    element: document.getElementById("game"),
    bindings: { ...Object.fromEntries(keys.map((key) => [key, [key]])), w: ["w"], typed: ["keyboard:typed"] },
    gamepad: false,
  })
  const lab = window.lab = {
    submits: 0,
    cancelled: [],
    // What a frame is told, which is all a recording holds.
    poll: () => Object.entries(input.poll()).filter(([, value]) => value).map(([action, value]) => action === "typed" ? "typed " + value : action),
  }
  document.querySelector("form").addEventListener("submit", (e) => {
    e.preventDefault()
    lab.submits++
    document.getElementById("text").blur()
  })
  for (const type of ["keydown", "keyup"]) window.addEventListener(type, (e) => { if (e.defaultPrevented) lab.cancelled.push(type + " " + e.code) })
  window.ready = true
</script></body></html>`

type Lab = { submits: number; cancelled: string[]; poll(): string[] }
const lab = <T>(page: Page, read: (lab: Lab) => T) => page.evaluate(`(${read})(window.lab)`) as Promise<T>
const poll = (page: Page) => lab(page, (l) => l.poll())
const untouched = async (page: Page) => {
  expect(await poll(page)).toEqual([])
  expect(await lab(page, (l) => l.cancelled)).toEqual([])
}

async function open(page: Page) {
  await page.route("**/*", async (route) => {
    const { pathname } = new URL(route.request().url())
    const [contentType, body] = pathname === "/" ? ["text/html", PAGE] : ["text/javascript", await Deno.readTextFile(new URL(pathname.slice(1), INTERPRETER))]
    return route.fulfill({ contentType: `${contentType}; charset=utf-8`, body })
  })
  await page.goto(`${ORIGIN}/`)
  await page.waitForFunction(() => (globalThis as unknown as { ready?: boolean }).ready === true)
}

// Regression: a game bound to letters, Enter and Backspace acted on them in a
// field of its screen, and cancelled them, so nothing could be typed there.
describe("a game's keys", () => {
  for (const field of ["#text", "#area", "#rich", "#shadowed"]) {
    it(`are the reader's in ${field}`, () =>
      withPage(async (page) => {
        await open(page)
        const read = () => page.locator(field).evaluate((el) => (el as HTMLInputElement).value ?? el.textContent)
        await page.locator(field).focus()
        await page.keyboard.type("abw")
        await page.keyboard.press("Backspace")
        await page.keyboard.press("ArrowLeft")
        await page.keyboard.type("c")
        expect(await read()).toBe("acb")
        await page.keyboard.press("ControlOrMeta+a")
        await page.keyboard.press("ControlOrMeta+c")
        await page.keyboard.press("Backspace")
        await page.keyboard.press("ControlOrMeta+v")
        await page.keyboard.press("ControlOrMeta+v")
        await browserExpect.poll(read).toBe("acbacb")
        await untouched(page)
      }))
  }

  it("are the reader's in a select, which is picked from by typing", () =>
    withPage(async (page) => {
      await open(page)
      await page.locator("#select").focus()
      await page.keyboard.press("b")
      await browserExpect(page.locator("#select")).toHaveValue("bat")
      await untouched(page)
    }))

  it("leave Enter to submit the form, and are not pressed by its repeats once the field is left", () =>
    withPage(async (page) => {
      await open(page)
      await page.locator("#text").focus()
      await page.keyboard.down("Enter")
      await browserExpect(page.locator("#text")).not.toBeFocused()
      expect(await lab(page, (l) => l.submits)).toBe(1)
      await page.keyboard.down("Enter")
      await untouched(page)
      await page.keyboard.up("Enter")
      await page.keyboard.down("Enter")
      expect(await poll(page)).toEqual(["Enter"])
    }))

  it("are let go of in a field they were held into", () =>
    withPage(async (page) => {
      await open(page)
      await page.keyboard.down("w")
      expect(await poll(page)).toEqual(["KeyW", "w", "typed w"])
      await page.locator("#text").focus()
      expect(await poll(page)).toEqual(["KeyW", "w"])
      await page.keyboard.up("w")
      expect(await poll(page)).toEqual([])
    }))

  for (const place of ["#game", "#range", "#check"]) {
    it(`are the game's on ${place}, where nothing is typed`, () =>
      withPage(async (page) => {
        await open(page)
        await page.locator(place).focus()
        await page.keyboard.press("ArrowLeft")
        await page.keyboard.press("a")
        expect(await poll(page)).toEqual(["KeyA", "ArrowLeft", "typed a"])
        await browserExpect(page.locator("#range")).toHaveValue("50")
        expect(await lab(page, (l) => l.cancelled)).toEqual(["keydown ArrowLeft", "keyup ArrowLeft", "keydown KeyA", "keyup KeyA"])
      }))
  }
})
