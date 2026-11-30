// A command button is an action as a submitted form is: a deck created from a
// `commandfor` button announced nothing, so the lake held no track for the
// one action a reader came for.
import { describe, expect, it } from "@test/harness"
import { mountScreen } from "./screen-harness.ts"

const ROUTE = {
  screen: "maker",
  files: { html: "maker.html", css: "maker.css", handlers: ["shell/handlers/make.js"] },
  states: ["loading", "empty", "populated"],
}

const FILES = {
  "maker.html": `<section class="screen" data-screen="maker">
    <div id="maker" data-live="draft" data-handler="make" data-reads="draft">
      <template data-item>
        <div class="draft">
          <input class="topic" name="topic" value="a secret">
          <button type="button" class="create" commandfor="maker" command="create" data-on-click="make">go</button>
          <button type="button" class="plain" data-on-click="make">plain</button>
          <button type="button" class="dialog" commandfor="maker" command="show-modal" data-on-click="make">open</button>
          <button type="button" class="dashed" commandfor="maker" command="--draft" data-on-click="make">draft</button>
        </div>
      </template>
    </div>
  </section>`,
  "maker.css": "",
  "shell/handlers/make.js": `({ context, event }) => ({ updates: [] })`,
}

describe("a command button", () => {
  it("announces its command as the screen's action, with no field and no value", async () => {
    const m = await mountScreen({ route: ROUTE, files: FILES, tables: { draft: [{ id: "d1" }] }, seed: 1 })
    await m.settle()
    const heard: unknown[] = []
    const doc = (m.screen as unknown as { ownerDocument: { addEventListener(t: string, f: (e: { detail: unknown }) => void): void } }).ownerDocument
    doc.addEventListener("pronto:action", (e) => heard.push(e.detail))
    m.fire(".create")
    m.fire(".plain")
    m.fire(".dialog")
    m.fire(".dashed")
    await m.settle()
    // A built-in invoker (show-modal, close, toggle-popover) opens and shuts
    // the page's own furniture: it is no action of the reader's.
    expect(heard).toEqual([
      { screen: "maker", action: "create", fields: [], params: {} },
      { screen: "maker", action: "draft", fields: [], params: {} },
    ])
    expect(JSON.stringify(heard)).not.toContain("secret")
    await m.stop()
  })
})

const FORM_ROUTE = {
  screen: "cart",
  files: { html: "cart.html", css: "cart.css", handlers: ["shell/handlers/make.js"] },
  states: ["loading", "empty", "populated"],
}

// A submit button may carry a command too: the form's submit is the action,
// so the click announces nothing of its own and the action is counted once.
describe("a submit button with a command", () => {
  it("announces the form's action alone, once", async () => {
    const m = await mountScreen({
      route: FORM_ROUTE,
      files: {
        "cart.html": `<section class="screen" data-screen="cart">
          <div id="cart" data-live="line" data-handler="make" data-reads="line">
            <template data-item>
              <form class="add" data-form="add" data-entity="line" data-action="create">
                <input name="qty" value="3">
                <button type="submit" class="go" commandfor="cart" command="--add" data-on-click="make">go</button>
              </form>
            </template>
          </div>
        </section>`,
        "cart.css": "",
        "shell/handlers/make.js": `({ context, event }) => ({ updates: [] })`,
      },
      tables: { line: [{ id: "l1" }] },
      seed: 1,
    })
    await m.settle()
    const heard: { action: string }[] = []
    const doc = (m.screen as unknown as { ownerDocument: { addEventListener(t: string, f: (e: { detail: { action: string } }) => void): void } }).ownerDocument
    doc.addEventListener("pronto:action", (e) => heard.push(e.detail))
    m.fire(".go")
    m.fire(".add", "submit", { cancelable: true })
    await m.settle()
    expect(heard.map((d) => d.action)).toEqual(["create"])
    await m.stop()
  })
})

// Snapcards' Create is a command button a screen machine answers
// (click@btn-create), with no data-on-click of its own: the lake held every
// page and no deck until the machine's region announced it too.
const MACHINE = JSON.stringify({
  field: "phase",
  initial: "idle",
  states: { idle: { on: { "click@go": [{ target: "idle", assign: { phase: "idle" } }] } } },
})

describe("a command button a screen machine answers", () => {
  it("announces its command once, and a built-in invoker nothing", async () => {
    const m = await mountScreen({
      route: { screen: "make", files: { html: "make.html", css: "make.css", handlers: [] } },
      files: {
        "make.html": `<section class="screen" data-screen="make">
          <div data-live="job" data-filter="id=eq.the" data-machine='${MACHINE}' data-empty-row='{"id":"the","phase":"idle"}'>
            <button type="button" id="go" commandfor="make_set" command="create"><span class="label">go</span></button>
            <button type="button" id="open" commandfor="sheet" command="show-modal">open</button>
          </div>
        </section>`,
        "make.css": "",
      },
      tables: { job: [] },
      seed: 1,
    })
    await m.settle()
    const heard: unknown[] = []
    const doc = (m.screen as unknown as { ownerDocument: { addEventListener(t: string, f: (e: { detail: unknown }) => void): void } }).ownerDocument
    doc.addEventListener("pronto:action", (e) => heard.push(e.detail))
    m.fire(".label")
    m.fire("#open")
    await m.settle()
    expect(heard).toEqual([{ screen: "make", action: "create", fields: [], params: {} }])
    await m.stop()
  })
})

// Snapcards' generate screen wraps its form's region (a machine answering
// click@btn-create) in the device's (a machine answering the theme buttons'
// clicks). Each region kept its own record of what it had announced, so one
// click on Create bubbled through both and the lake held generate.create twice.
const THEME = JSON.stringify({
  field: "theme",
  initial: "auto",
  states: { auto: { on: { "click@dark": "dark" } }, dark: { on: { "click@auto": "auto" } } },
})

describe("a command button inside nested regions that each answer clicks", () => {
  it("announces its command once", async () => {
    const m = await mountScreen({
      route: { screen: "make", files: { html: "make.html", css: "make.css", handlers: ["shell/handlers/make.js"] } },
      files: {
        "make.html": `<section class="screen" data-screen="make">
          <div data-live="device" data-filter="id=eq.device" data-machine='${THEME}' data-empty-row='{"id":"device","theme":"auto"}'>
            <button type="button" id="auto">auto</button>
            <button type="button" id="dark">dark</button>
            <div data-live="job" data-filter="id=eq.the" data-machine='${MACHINE}' data-empty-row='{"id":"the","phase":"idle"}'>
              <button type="button" id="go" commandfor="make_set" command="create"><span class="label">go</span></button>
            </div>
            <div data-live="row" data-handler="make" data-reads="row">
              <template data-item>
                <button type="button" class="del" commandfor="make_set" command="delete" data-on-click="make">x</button>
              </template>
            </div>
          </div>
        </section>`,
        "make.css": "",
        "shell/handlers/make.js": `({ context, event }) => ({ updates: [] })`,
      },
      tables: { device: [], job: [], row: [{ id: "r1" }] },
      seed: 1,
    })
    await m.settle()
    const heard: { action: string }[] = []
    const doc = (m.screen as unknown as { ownerDocument: { addEventListener(t: string, f: (e: { detail: { action: string } }) => void): void } }).ownerDocument
    doc.addEventListener("pronto:action", (e) => heard.push(e.detail))
    m.fire(".label")
    m.fire(".del")
    await m.settle()
    expect(heard.map((d) => d.action)).toEqual(["create", "delete"])
    await m.stop()
  })
})
