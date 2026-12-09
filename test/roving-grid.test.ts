// A grid on one tab stop, as llms.txt teaches it: the container keeps focus and
// names the square with aria-activedescendant; each arrow submits the form of
// the caret's own row, which writes the neighbour id that row stores (its own
// id at an edge), so the arrows stop at the edges with no reduce and no command
// column. The list version is roving.test.ts.
import { describe, expect, it } from "@test/harness"
import { type El, mountScreen, type Mounted } from "./screen-harness.ts"
const ROUTE = { screen: "g", files: { html: "g.html", css: "g.css", handlers: [] } }
const FILES = {
  "g.html": `<section class="screen" data-screen="g">
  <div class="board" data-live="game" data-filter="id=eq.game">
    <template data-item><div class="wrap">
      <div role="grid" id="grid" tabindex="0" aria-label="Board" aria-activedescendant="cell-{caret}"
           data-key='{"ArrowUp":"up-{caret}","ArrowDown":"down-{caret}","ArrowLeft":"left-{caret}","ArrowRight":"right-{caret}"}'
           data-live="cell" data-order="id.asc" data-reads="cell,game"
           data-project='{"active":{"eq":["id","{caret}"]}}'>
        <template data-item>
          <div id="cell-{id}" class="cell" role="gridcell" aria-selected="{active}" data-cell="{state}" aria-label="{id}, {state}"></div>
        </template>
      </div>
    </div></template>
  </div>
  <div hidden data-live="cell" data-order="id.asc"><template data-item><div>
    <form role="none" id="right-{id}" data-entity="game" data-action="upsert"><input type="hidden" name="id" data-value="game"><input type="hidden" name="caret" data-value="{right}"></form>
    <form role="none" id="left-{id}" data-entity="game" data-action="upsert"><input type="hidden" name="id" data-value="game"><input type="hidden" name="caret" data-value="{left}"></form>
    <form role="none" id="up-{id}" data-entity="game" data-action="upsert"><input type="hidden" name="id" data-value="game"><input type="hidden" name="caret" data-value="{up}"></form>
    <form role="none" id="down-{id}" data-entity="game" data-action="upsert"><input type="hidden" name="id" data-value="game"><input type="hidden" name="caret" data-value="{down}"></form>
  </div></template></div>
</section>`,
  "g.css": "",
}
const N = 3
const id = (r: number, c: number) => `r${r}c${c}`
const cells = () => {
  const out = []
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) out.push({
    id: id(r, c), state: "hidden",
    up: id(Math.max(0, r - 1), c), down: id(Math.min(N - 1, r + 1), c),
    left: id(r, Math.max(0, c - 1)), right: id(r, Math.min(N - 1, c + 1)),
  })
  return out
}
const mount = (caret: string) => mountScreen({ route: ROUTE, files: FILES, tables: { game: [{ id: "game", caret }], cell: cells() }, seed: 1 })
const active = (m: Mounted) => (m.one("#grid") as El).getAttribute("aria-activedescendant")
const press = (m: Mounted, key: string) => {
  const el = m.one("#grid") as unknown as { dispatchEvent(e: unknown): void }
  const E = (globalThis as unknown as { document: { defaultView: { Event: new (t: string, i: object) => object } } }).document.defaultView.Event
  const ev = new E("keydown", { bubbles: true }); Object.defineProperty(ev, "key", { value: key }); el.dispatchEvent(ev)
}
describe("the lesson's grid", () => {
  it("walks right and down, stops at edges, keeps one tab stop", async () => {
    const m = await mount("r0c0"); await m.settle()
    expect(active(m)).toBe("cell-r0c0")
    press(m, "ArrowLeft"); await m.settle(); expect(active(m)).toBe("cell-r0c0")
    press(m, "ArrowUp"); await m.settle(); expect(active(m)).toBe("cell-r0c0")
    press(m, "ArrowRight"); await m.settle(); expect(active(m)).toBe("cell-r0c1")
    press(m, "ArrowDown"); await m.settle(); expect(active(m)).toBe("cell-r1c1")
    press(m, "ArrowDown"); await m.settle(); press(m, "ArrowDown"); await m.settle(); expect(active(m)).toBe("cell-r2c1")
    const marked = (m.all('[role="gridcell"]') as El[]).filter((e) => e.getAttribute("aria-selected") === "true")
    expect(marked.map((e) => e.getAttribute("id"))).toEqual(["cell-r2c1"])
    expect((m.one("#grid") as El).getAttribute("tabindex")).toBe("0")
    await m.stop()
  })
})
