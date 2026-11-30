// A choice among buttons written in the markup is one stored field and a
// projection: each button's aria-pressed is an `eq` against a literal, merged
// before binding. The regression is the spelling apps reached for instead — a
// stored flag per button (`easy`, `medium`, `hard`), a CEL invariant keeping
// them in step with `mines`, and a handler writing all of them — because a
// binding interpolates and never compares.
import { describe, expect, it } from "@test/harness"
import { type El, mountScreen, type Mounted } from "./screen-harness.ts"

const ROUTE = { screen: "game", files: { html: "game.html", css: "game.css", handlers: [] } }

const level = (name: string, mines: number) => `
          <form id="pick-${name}" data-entity="game" data-action="update">
            <input type="hidden" name="mines" value="${mines}">
            <button type="submit" aria-pressed="{${name}}">${name}</button>
          </form>`

const FILES = {
  "game.html": `<section class="screen" data-screen="game">
    <div data-live="game" data-filter="id=eq.game"
         data-project='{"easy":{"eq":["mines","10"]},"medium":{"eq":["mines","15"]},"hard":{"eq":["mines","20"]}}'>
      <template data-item>
        <div role="group">${level("easy", 10)}${level("medium", 15)}${level("hard", 20)}
        </div>
      </template>
    </div>
  </section>`,
  "game.css": "",
}

const mount = (mines: number) =>
  mountScreen({ route: ROUTE, files: FILES, tables: { game: [{ id: "game", mines }] }, seed: 1 })

const pressed = (m: Mounted) => (m.all("button") as El[]).map((el) => el.getAttribute("aria-pressed"))

describe("aria-pressed over one field", () => {
  it("presses the button whose literal the field holds, comparing an integer as text", async () => {
    const m = await mount(15)
    await m.settle()
    expect(pressed(m)).toEqual(["false", "true", "false"])
    await m.stop()
  })

  it("moves the press when the one field is written, and stores no flag", async () => {
    const m = await mount(10)
    await m.settle()
    m.fire("#pick-hard", "submit")
    await m.settle()
    expect(pressed(m)).toEqual(["false", "false", "true"])
    // Derived names never reach the store: a guard or a reduce reads mines.
    // The harness store has no schema to type the form's text, hence String.
    const [row] = m.store.rows("game")
    expect(Object.keys(row)).toEqual(["id", "mines"])
    expect(String(row.mines)).toBe("20")
    await m.stop()
  })

  it("presses nothing when the field holds a value no button names", async () => {
    const m = await mount(12)
    await m.settle()
    expect(pressed(m)).toEqual(["false", "false", "false"])
    await m.stop()
  })
})
