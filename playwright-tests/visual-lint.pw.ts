// The battery's own regression guard: a deliberately bad fixture must keep
// firing every rule, and a good one must stay silent. Every relaxation to a
// check is answerable here — the constrained-image rule's fixture is
// `width: 100%; height: 200px`, so "the image sets both dimensions" is not a
// safe reason to call a box constrained.
import { describe, expect, it, withPage, asCheckPage } from "./harness.ts"
import { assertVisualLint, visualLint } from "../src/lint/playwright/visual-lint.ts"
import { checkVerticalFit } from "../check-visual.ts"
import { checkClippedControls } from "../src/lint/playwright/checks/clipped-controls.ts"
import { checkClippedContent } from "../src/lint/playwright/checks/clipped-content.ts"
import { installModalInert } from "../interpreter/shell.js"
import { checkContrast } from "../src/lint/playwright/checks/contrast.ts"
import { checkFocusOrder } from "../src/lint/playwright/checks/focus-order.ts"
import { checkInteractiveOverlap } from "../src/lint/playwright/checks/interactive-overlap.ts"
import { checkThemeStability } from "../src/lint/playwright/checks/theme-stability.ts"
import { checkTouchTargets } from "../src/lint/playwright/checks/touch-targets.ts"
import { checkAlignmentDrift } from "../src/lint/playwright/checks/alignment-drift.ts"
import { checkGridBaseline } from "../src/lint/playwright/checks/grid-baseline.ts"
import { checkWhiteSpace } from "../src/lint/playwright/checks/whitespace-balance.ts"
import { checkEmptyStrip } from "../src/lint/playwright/checks/empty-strip.ts"

const fixtures = new URL("../test/lint/fixtures/", import.meta.url).href
const BAD = `${fixtures}bad-page.html`
const GOOD = `${fixtures}good-page.html`
const HIDDEN = `${fixtures}hidden-controls.html`

describe("visualLint - good page", () => {
  it("passes with no bugs", () =>
    withPage(async (page) => {
      await page.goto(GOOD)
      const result = await visualLint(asCheckPage(page))
      expect(result.passed).toBe(true)
      expect(result.bugs).toHaveLength(0)
    }))
})

describe("visualLint - bad page", () => {
  it("detects horizontal overflow", () =>
    withPage(async (page) => {
      await page.goto(BAD)
      const result = await visualLint(asCheckPage(page))
      expect(result.passed).toBe(false)
      const overflow = result.bugs.filter((b) => b.rule === "no-horizontal-overflow")
      expect(overflow.length).toBeGreaterThan(0)
      expect(overflow[0].severity).toBe("critical")
      expect(overflow[0].description).toContain("past viewport:")
    }))

  it("detects unconstrained object-cover images", () =>
    withPage(async (page) => {
      await page.goto(BAD)
      const result = await visualLint(asCheckPage(page))
      expect(result.bugs.filter((b) => b.rule === "unconstrained-object-cover").length).toBeGreaterThan(0)
    }))

  it("detects constrained image missing aspect-ratio", () =>
    withPage(async (page) => {
      await page.goto(BAD)
      const result = await visualLint(asCheckPage(page))
      expect(result.bugs.filter((b) => b.rule === "constrained-image-ratio").length).toBeGreaterThan(0)
    }))

  it("detects small touch targets at mobile viewport", () =>
    withPage(
      async (page) => {
        await page.goto(BAD)
        const result = await visualLint(asCheckPage(page))
        expect(result.bugs.filter((b) => b.rule === "touch-target-size").length).toBeGreaterThan(0)
      },
      { viewport: { width: 375, height: 812 } },
    ))
})

describe("assertVisualLint", () => {
  it("throws on bad page", () =>
    withPage(async (page) => {
      await page.goto(BAD)
      let threw = false
      try {
        await assertVisualLint(asCheckPage(page))
      } catch {
        threw = true
      }
      expect(threw).toBe(true)
    }))

  it("passes on good page", () =>
    withPage(async (page) => {
      await page.goto(GOOD)
      await assertVisualLint(asCheckPage(page))
    }))
})

describe("checkFocusOrder", () => {
  it("runs on good page without throwing", () =>
    withPage(async (page) => {
      await page.goto(GOOD)
      expect(Array.isArray(await checkFocusOrder(asCheckPage(page)))).toBe(true)
    }))

  // Fixed containers are independent focus sequences: a bottom-anchored rail
  // button before top-of-page flow content is fine, and a focusable that is
  // itself fixed is its own sequence — while out-of-order pairs WITHIN one
  // sequence must still be flagged.
  it("groups focus sequences per fixed container", () =>
    withPage(async (page) => {
      await page.goto(`${fixtures}focus-order.html`)
      const bugs = await checkFocusOrder(asCheckPage(page))
      expect(bugs.map((b) => b.element).sort()).toEqual(["flow-upper", "rail-upper"])
    }))

  // Tab skips a negative tabIndex and anything inert; an aria-hidden control
  // with neither is still a stop.
  it("leaves unreachable controls out of the sequence", () =>
    withPage(async (page) => {
      await page.goto(HIDDEN)
      const bugs = await checkFocusOrder(asCheckPage(page))
      expect(bugs.map((b) => b.element)).toEqual(["aria-hidden-ancestor", "reachable-covered"])
    }))
})

// A pointer reaches no control that is clipped to nothing or inert; an
// aria-hidden control with neither is still a target.
describe("hidden controls", () => {
  it("makes only modal background inert and restores previous inertness on close", () =>
    withPage(async (page) => {
      await page.setContent(`<style>[data-status="playing"] [role="dialog"] { display:none } [role="dialog"] { animation: fade 2s } @keyframes fade { from { opacity:0 } to { opacity:1 } }</style>
        <nav><button id="nav">Home</button></nav><main data-status="playing">
        <div role="dialog" aria-modal="true"><button id="close">Close</button></div>
        <button id="background">Background</button><section inert><button id="already">Unavailable</button></section></main>`)
      await page.evaluate((source) => (0, eval)(`(${source})(document)`), installModalInert.toString())
      await page.locator("main").evaluate((el) => el.setAttribute("data-status", "login"))
      await page.waitForFunction(() => !!document.querySelector("#background")?.closest("[inert]"))
      expect(await page.locator("#nav").evaluate((el) => !!el.closest("[inert]"))).toBe(true)
      expect(await page.locator("#close").evaluate((el) => !!el.closest("[inert]"))).toBe(false)
      await page.locator("main").evaluate((el) => el.setAttribute("data-status", "playing"))
      await page.waitForFunction(() => !document.querySelector("#background")?.closest("[inert]"))
      expect(await page.locator("#nav").evaluate((el) => !!el.closest("[inert]"))).toBe(false)
      expect(await page.locator("#already").evaluate((el) => !!el.closest("[inert]"))).toBe(true)
    }))
  // Checkbox-driven modals (<input type="checkbox"> ~ .login-modal-overlay) close
  // via <label for="..."> property toggle without mutating observed attributes;
  // keeping the checkbox non-inert and syncing on change restores background interactivity.
  it("keeps checkbox modal toggles activatable and restores background inertness on label close", () =>
    withPage(async (page) => {
      await page.setContent(`<style>#login-modal-toggle { display:none } #overlay { display:none } #login-modal-toggle:checked ~ #overlay { display:flex }</style>
        <section><input type="checkbox" id="login-modal-toggle">
        <div id="overlay"><div role="dialog" aria-modal="true"><label for="login-modal-toggle" id="close">Close</label></div></div>
        <label for="login-modal-toggle" id="open">Sign in</label>
        <button id="background">Filter</button></section>`)
      await page.evaluate((source) => (0, eval)(`(${source})(document)`), installModalInert.toString())
      await page.locator("#open").click()
      await page.waitForFunction(() => !!document.querySelector("#background")?.closest("[inert]"))
      expect(await page.locator("#login-modal-toggle").evaluate((el) => !!el.closest("[inert]"))).toBe(false)
      await page.locator("#close").click()
      await page.waitForFunction(() => !document.querySelector("#background")?.closest("[inert]"))
      await page.locator("#background").click()
    }))
  it("are not touch targets", () =>
    withPage(
      async (page) => {
        await page.goto(HIDDEN)
        const bugs = await checkTouchTargets(asCheckPage(page))
        expect(bugs.map((b) => b.element)).toEqual(["reachable-small", "visible-aria-hidden"])
      },
      { viewport: { width: 375, height: 812 } },
    ))

  it("are not obscured", () =>
    withPage(
      async (page) => {
        await page.goto(HIDDEN)
        const bugs = await checkInteractiveOverlap(asCheckPage(page))
        expect(bugs.map((b) => b.element)).toEqual(["reachable-covered"])
      },
      { viewport: { width: 375, height: 812 } },
    ))

  it("ignores controls made inert behind stacked modal dialogs while still catching overlap inside the active modal", () =>
    withPage(async (page) => {
      await page.setContent(`
        <button id="bg" style="position:fixed;inset:120px auto auto 120px;width:160px;height:48px">Behind modal</button>
        <dialog id="dlg1" style="position:fixed;inset:80px;width:360px;height:240px;padding:16px">
          <button id="ok1" style="width:120px;height:44px">First ok</button>
          <div style="position:relative;margin-top:16px;width:140px;height:44px">
            <button id="blocked1" style="width:140px;height:44px">First blocked</button>
            <div style="position:absolute;inset:0;background:red"></div>
          </div>
        </dialog>
        <dialog id="dlg2" style="position:fixed;inset:90px;width:340px;height:220px;padding:16px">
          <button id="ok2" style="width:120px;height:44px">Second ok</button>
          <div style="position:relative;margin-top:16px;width:140px;height:44px">
            <button id="blocked2" style="width:140px;height:44px">Second blocked</button>
            <div style="position:absolute;inset:0;background:blue"></div>
          </div>
        </dialog>
      `)
      // Open second dialog first, then first dialog second so dlg1 (earlier in DOM) is topmost in top-layer.
      await page.evaluate(() => {
        (document.getElementById("dlg2") as HTMLDialogElement).showModal();
        (document.getElementById("dlg1") as HTMLDialogElement).showModal();
      })
      const firstActive = await checkInteractiveOverlap(asCheckPage(page))
      expect(firstActive.map((b) => b.element)).toEqual(["First blocked"])

      // Close dlg1 so dlg2 becomes active; now dlg2's overlap is caught and bg remains ignored.
      await page.evaluate(() => {
        (document.getElementById("dlg1") as HTMLDialogElement).close();
      })
      const secondActive = await checkInteractiveOverlap(asCheckPage(page))
      expect(secondActive.map((b) => b.element)).toEqual(["Second blocked"])
    }))
})

describe("checkInteractiveOverlap - docked fixed/sticky bars", () => {
  it("allows controls covered by a fixed bottom bar when scroll-padding and padding let scrolling clear them, and restores smooth scroll", () =>
    withPage(
      async (page) => {
        await page.setContent(`<style>
          html { scroll-behavior: smooth; scroll-padding-block-end: 64px; }
          body { margin: 0; padding-block-end: 96px; }
          .spacer { height: 676px; }
          .tabs { display: flex; gap: 8px; padding: 0 16px; }
          .tabs button { height: 44px; padding: 0 16px; }
          .rd-bar { position: fixed; inset-block-end: 0; inset-inline: 0; height: 64px; background: #fff; display: flex; align-items: center; padding: 0 16px; z-index: 10; }
          .rd-bar-inner { width: 100%; height: 100%; display: flex; align-items: center; }
        </style>
        <div class="spacer"></div>
        <div class="tabs">
          <button data-testid="tab-payment">Pagamento</button>
          <button data-testid="tab-category">Categoria</button>
        </div>
        <div class="spacer"></div>
        <footer class="rd-bar"><div class="rd-bar-inner"><button data-testid="save">Salvar</button></div></footer>`)
        expect(await checkInteractiveOverlap(asCheckPage(page))).toEqual([])
        expect(await page.evaluate(() => window.scrollY)).toBe(0)
      },
      { viewport: { width: 1280, height: 720 } },
    ))

  it("allows controls covered by a sticky bottom bar on document scroll and inside a scroll container, restoring scroll positions", () =>
    withPage(
      async (page) => {
        await page.setContent(`<style>
          html { scroll-padding-block-end: 64px; }
          body { margin: 0; }
          .doc-spacer { height: 680px; }
          .bar { position: sticky; bottom: 0; height: 64px; background: #eee; z-index: 5; }
          .tail { height: 240px; }
        </style>
        <div class="doc-spacer"></div>
        <button data-testid="doc-tab" style="height:44px">Resumo</button>
        <div class="tail"></div>
        <div class="bar"><button data-testid="bar-action" style="height:44px">Ação</button></div>`)
        await page.evaluate(() => window.scrollTo(0, 40))
        expect(await checkInteractiveOverlap(asCheckPage(page))).toEqual([])
        expect(await page.evaluate(() => window.scrollY)).toBe(40)

        await page.setContent(`<style>
          body { margin: 0; }
          .pane { height: 300px; border: 6px solid #ccc; overflow-y: auto; scroll-padding-block-end: 56px; position: relative; }
          .pad { height: 260px; }
          .tail { height: 120px; }
          .bar { position: sticky; bottom: 0; height: 56px; background: #eee; z-index: 5; }
        </style>
        <div class="pane">
          <div class="pad"></div>
          <button data-testid="pane-btn" style="height:44px">Item</button>
          <div class="tail"></div>
          <div class="bar"><button data-testid="pane-action" style="height:40px">Ok</button></div>
        </div>`)
        await page.evaluate(() => {
          document.querySelector(".pane")!.scrollTop = 24
        })
        expect(await checkInteractiveOverlap(asCheckPage(page))).toEqual([])
        expect(await page.evaluate(() => document.querySelector(".pane")!.scrollTop)).toBe(24)
      },
      { viewport: { width: 1280, height: 720 } },
    ))

  // A wide table in a sideways scroller, beside a side column: the last headers
  // stand where the column is drawn, and a reader scrolls the table to them.
  it("allows controls scrolled out of their own container, and still reports one that scrolling leaves covered", () =>
    withPage(
      async (page) => {
        await page.setContent(`<style>
          body { margin: 0; display: grid; grid-template-columns: minmax(0, 1fr) 260px; }
          .wrap { overflow-x: auto; }
          .row { display: flex; width: 900px; }
          .row button { flex: none; width: 100px; height: 44px; }
          .covered { position: relative; }
          .covered i { position: absolute; inset: 0; background: red; }
          aside { background: #eee; height: 400px; }
        </style>
        <div class="wrap"><div class="row">
          ${[1, 2, 3, 4, 5, 6, 7].map((n) => `<button data-testid="col-${n}">${n}</button>`).join("")}
          <span class="covered"><button data-testid="col-covered">8</button><i></i></span>
        </div></div>
        <aside></aside>`)
        const bugs = await checkInteractiveOverlap(asCheckPage(page))
        expect(bugs.map((b) => b.element)).toEqual(["col-covered"])
        expect(await page.evaluate(() => document.querySelector(".wrap")!.scrollLeft)).toBe(0)
      },
      { viewport: { width: 820, height: 1180 } },
    ))

  // scrollIntoView also moves an overflow: hidden box, which no reader can scroll.
  it("keeps reporting a control only a hidden box's own scroll would uncover", () =>
    withPage(
      async (page) => {
        await page.setContent(`<style>
          body { margin: 0; display: grid; grid-template-columns: minmax(0, 1fr) 260px; }
          .wrap { overflow-x: auto; }
          .clip { overflow: hidden; width: 500px; }
          .row { display: flex; width: 900px; }
          .row button { flex: none; width: 100px; height: 44px; }
          aside { background: #eee; height: 400px; }
        </style>
        <div class="wrap"><div class="clip"><div class="row">
          ${[1, 2, 3, 4, 5, 6, 7].map((n) => `<button data-testid="col-${n}">${n}</button>`).join("")}
        </div></div></div>
        <aside></aside>`)
        const bugs = await checkInteractiveOverlap(asCheckPage(page))
        expect(bugs.map((b) => b.element)).toEqual(["col-6", "col-7"])
      },
      { viewport: { width: 820, height: 1180 } },
    ))

  it("keeps reporting overlap if a scroll retry still never hits the target itself", () =>
    withPage(
      async (page) => {
        await page.setContent(`<style>
          html { scroll-padding-block-end: 64px; }
          body { margin: 0; padding-block-end: 120px; }
          .spacer { height: 676px; }
          .rd-bar { position: fixed; inset-block-end: 0; inset-inline: 0; height: 64px; background: #fff; }
        </style>
        <div class="spacer"></div>
        <button data-testid="ghost-btn" style="height:44px;pointer-events:none">Pagamento</button>
        <div class="rd-bar"></div>`)
        const bugs = await checkInteractiveOverlap(asCheckPage(page))
        expect(bugs.map((b) => b.element)).toEqual(["ghost-btn"])
        expect(bugs[0].severity).toBe("critical")
      },
      { viewport: { width: 1280, height: 720 } },
    ))

  it("still reports overlap when scroll-padding-block-end is missing or bottom padding is insufficient", () =>
    withPage(
      async (page) => {
        await page.setContent(`<style>
          body { margin: 0; padding-block-end: 200px; }
          .spacer { height: 676px; }
          .rd-bar { position: fixed; inset-block-end: 0; inset-inline: 0; height: 64px; background: #fff; }
        </style>
        <div class="spacer"></div>
        <button data-testid="no-scroll-padding" style="height:44px">Pagamento</button>
        <div class="rd-bar"></div>`)
        const missingScrollPadding = await checkInteractiveOverlap(asCheckPage(page))
        expect(missingScrollPadding.map((b) => b.element)).toEqual(["no-scroll-padding"])
        expect(missingScrollPadding[0].severity).toBe("critical")

        await page.setContent(`<style>
          html { scroll-padding-block-end: 64px; }
          body { margin: 0; }
          .spacer { height: 676px; }
          .rd-bar { position: fixed; inset-block-end: 0; inset-inline: 0; height: 64px; background: #fff; }
        </style>
        <div class="spacer"></div>
        <button data-testid="no-bottom-padding" style="height:44px">Pagamento</button>
        <div class="rd-bar"></div>`)
        const missingBottomPadding = await checkInteractiveOverlap(asCheckPage(page))
        expect(missingBottomPadding.map((b) => b.element)).toEqual(["no-bottom-padding"])
        expect(missingBottomPadding[0].severity).toBe("critical")
      },
      { viewport: { width: 1280, height: 720 } },
    ))

  it("still reports overlap for fixed top bars at y=0, non-edge overlays, full-viewport scrims, and overlap inside a fixed bar", () =>
    withPage(
      async (page) => {
        await page.setContent(`<style>
          html { scroll-padding-block-start: 64px; }
          body { margin: 0; }
          .top-bar { position: fixed; inset-block-start: 0; inset-inline: 0; height: 64px; background: #333; z-index: 10; }
          .spacer { height: 1200px; }
        </style>
        <div class="top-bar"><button data-testid="bar-covered" style="position:absolute;top:8px;left:16px;height:40px;width:80px">A</button><div style="position:absolute;top:8px;left:16px;height:40px;width:80px;background:red"></div></div>
        <button data-testid="under-top" style="height:44px">Top</button>
        <div class="spacer"></div>`)
        const topBugs = await checkInteractiveOverlap(asCheckPage(page))
        expect(topBugs.map((b) => b.element).sort()).toEqual(["bar-covered", "under-top"])

        await page.setContent(`<style>
          body { margin: 0; height: 2000px; }
          .floater { position: fixed; top: 200px; left: 100px; width: 200px; height: 80px; background: #eee; }
        </style>
        <button data-testid="under-floater" style="position:absolute;top:210px;left:110px;width:120px;height:44px">Float</button>
        <div class="floater"></div>`)
        expect((await checkInteractiveOverlap(asCheckPage(page))).map((b) => b.element)).toEqual(["under-floater"])

        await page.setContent(`<style>
          body { margin: 0; height: 2000px; }
          .scrim { position: fixed; inset: 0; background: rgb(0 0 0 / 0.4); }
        </style>
        <button data-testid="under-scrim" style="position:absolute;top:210px;left:110px;width:120px;height:44px">Scrim</button>
        <div class="scrim"></div>`)
        expect((await checkInteractiveOverlap(asCheckPage(page))).map((b) => b.element)).toEqual(["under-scrim"])
      },
      { viewport: { width: 1280, height: 720 } },
    ))
})

describe("checkThemeStability", () => {
  it("runs on good page without throwing", () =>
    withPage(async (page) => {
      await page.goto(GOOD)
      expect(Array.isArray(await checkThemeStability(asCheckPage(page)))).toBe(true)
    }))
})

// The two cheapest ways to turn this battery green while leaving the page
// worse. The first assertion in each case records WHICH rule stays silent:
// that silence is the blind spot the second rule answers, not a defect to fix
// in the first.
describe("visualLint - the cheapest fix", () => {
  it("allows cropped decorative images but still reports clipped text and named images", () =>
    withPage(async (page) => {
      await page.setContent(`<style>.crop { width: 50px; height: 40px; overflow: hidden } .crop img { width: 100px; height: 40px } .wide { width: 100px }</style>
        <div id="decorative" class="crop"><img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=" /></div>
        <div id="named" class="crop"><img alt="Diagram" src="data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=" /></div>
        <div id="words" class="crop"><span class="wide" style="display:block">Hidden text</span></div>`)
      const bugs = await checkClippedContent(asCheckPage(page))
      expect(bugs.map((bug) => bug.element)).toEqual(["crop", "crop"])
    }))
  const CHEAP = `${fixtures}cheapest-fix.html`

  it("catches content a box hides, which the document's own width cannot see", () =>
    withPage(async (page) => {
      await page.goto(CHEAP)
      const bugs = (await visualLint(asCheckPage(page))).bugs
      // `overflow-x: hidden` on the document is what makes this rule quiet: the
      // metric moves the right way and the intent moves the wrong way.
      expect(bugs.filter((b) => b.rule === "no-horizontal-overflow")).toHaveLength(0)
      expect(bugs.filter((b) => b.rule === "clipped-content").length).toBeGreaterThan(0)
    }))

  it("catches a control that dodges three rules by becoming invisible", () =>
    withPage(async (page) => {
      await page.goto(CHEAP)
      const bugs = (await visualLint(asCheckPage(page))).bugs
      // Out of bounds, under the target floor, and over its neighbour — all
      // three skip what `checkVisibility` calls invisible, and `opacity: 0`
      // leaves the control in the tab order.
      const dodged = ["viewport-bounds", "touch-target-size", "interactive-overlap"]
      expect(bugs.filter((b) => dodged.includes(b.rule))).toHaveLength(0)
      expect(bugs.filter((b) => b.rule === "focusable-but-invisible").length).toBeGreaterThan(0)
    }))
})

describe("checkClippedContent carousel reachability", () => {
  const carousel = (slide = 'inert aria-hidden="true"', control: string | null = "") => `<style>
      #viewport { width: 160px; overflow: hidden } #content { display: flex } .slide { flex: 0 0 160px }
    </style><section aria-roledescription="carousel"><div id="viewport"><div id="content">
      <article class="slide" role="group" aria-roledescription="slide">Visible copy</article>
      <article class="slide" role="group" aria-roledescription="slide" ${slide}>Offscreen copy</article>
    </div></div>${control === null ? "" : `<button aria-controls="content" ${control}>Next</button>`}</section>`

  it("allows only inactive slides that an enabled associated control can reveal", () =>
    withPage(async (page) => {
      await page.setContent(carousel())
      expect(await checkClippedContent(asCheckPage(page))).toEqual([])
    }))

  it("still reports offscreen text when its slide is active, visible, or lacks a usable control", () =>
    withPage(async (page) => {
      for (const markup of [
        carousel('aria-hidden="true"'),
        carousel('inert'),
        carousel('inert aria-hidden="true"', 'aria-disabled="true"'),
        carousel('inert aria-hidden="true"', null),
      ]) {
        await page.setContent(markup)
        expect((await checkClippedContent(asCheckPage(page))).map((bug) => bug.rule)).toContain("clipped-content")
      }
    }))

  it("does not hide clipped direct text from the active slide", () =>
    withPage(async (page) => {
      await page.setContent(`<style>
        #viewport { width: 160px; overflow: hidden } #content { display:flex } .slide { flex:0 0 160px; min-width:0; white-space:nowrap }
      </style><section aria-roledescription="carousel"><div id="viewport"><div id="content">
        <article class="slide" role="group" aria-roledescription="slide">This active sentence is intentionally much too long for its slide.</article>
        <article class="slide" role="group" aria-roledescription="slide" inert aria-hidden="true">Inactive copy</article>
      </div></div><button aria-controls="content">Next</button></section>`)
      expect((await checkClippedContent(asCheckPage(page))).map((bug) => bug.rule)).toContain("clipped-content")
    }))

  it("accepts inactive slides clipped around the middle active slide on either axis", () =>
    withPage(async (page) => {
      await page.setContent(`<style>
        #viewport { width:160px; overflow:hidden } #content { display:flex } .slide { flex:0 0 160px }
      </style><section aria-roledescription="carousel"><div id="viewport"><div id="content">
        <article class="slide" role="group" aria-roledescription="slide" inert aria-hidden="true">Previous</article>
        <article class="slide" role="group" aria-roledescription="slide">Current</article>
        <article class="slide" role="group" aria-roledescription="slide" inert aria-hidden="true">Next</article>
      </div></div><button aria-controls="content">Previous</button><button aria-controls="content">Next</button></section>`)
      await page.locator("#viewport").evaluate((viewport) => { viewport.scrollLeft = 160 })
      expect(await checkClippedContent(asCheckPage(page))).toEqual([])
      await page.setContent(`<style>
        #viewport { height:40px; overflow:hidden } #content { display:flex; flex-direction:column } .slide { flex:0 0 40px }
      </style><section aria-roledescription="carousel"><div id="viewport"><div id="content">
        <article class="slide" role="group" aria-roledescription="slide" inert aria-hidden="true">Above</article>
        <article class="slide" role="group" aria-roledescription="slide">Current</article>
        <article class="slide" role="group" aria-roledescription="slide" inert aria-hidden="true">Below</article>
      </div></div><button aria-controls="content">Previous</button><button aria-controls="content">Next</button></section>`)
      await page.locator("#viewport").evaluate((viewport) => { viewport.scrollTop = 40 })
      expect(await checkClippedContent(asCheckPage(page))).toEqual([])
    }))
})

const CLIPPED = `${fixtures}contrast-clipping.html`

describe("checkClippedControls", () => {
  it("reports only a control nothing can bring back", () =>
    withPage(async (page) => {
      await page.goto(CLIPPED)
      const bugs = await checkClippedControls(asCheckPage(page))
      // The silent ones pin the rule's edges: a control inside a hidden box's
      // scrollable overflow, or cut in part, is not decided; a scroll container
      // holds its content a scroll away, even inside a board; a static box is
      // not the containing block of an absolute inside it, nor of an absolute
      // wrapper inside it; an inline box clips nothing; the screen-reader idiom
      // is not on the screen by design.
      expect(Object.fromEntries(bugs.map((b) => [b.element, b.severity]))).toEqual({
        "above the board": "critical",
        "behind the wall": "critical",
      })
    }))
})

describe("checkContrast", () => {
  it("holds every decidable pair to the floor, in each appearance", () =>
    withPage(async (page) => {
      await page.goto(CLIPPED)
      const bugs = await checkContrast(asCheckPage(page))
      // `veiled text` sits under a translucent layer, composited to the flat
      // colour it makes; `mixed text` is a colour the browser computes in
      // oklch; `twin text` fails in dark alone, and says so; `eased text` is
      // read once the transition the flip starts has ended, where it passes;
      // `outlined text` is read by its stroke, which passes on both grounds.
      expect([...new Set(bugs.map((b) => b.element?.split(",")[0]))].sort()).toEqual(
        ["dim text", "ghost text", "invisible text", "mixed text", "near text", "twin text", "veiled text"],
      )
      const twin = bugs.filter((b) => b.element?.startsWith("twin text"))
      expect(twin.map((b) => b.description.endsWith("(dark)"))).toEqual([true])
      expect(bugs.every((b) => b.severity === "critical")).toBe(true)
    }))

  it("skips a backdrop it cannot decide", () =>
    withPage(async (page) => {
      await page.goto(CLIPPED)
      await page.evaluate(() => {
        (document.querySelector("#ok") as HTMLElement).style.backgroundImage =
          "linear-gradient(#2b2b2b, #2b2b2b)"
      })
      const bugs = await checkContrast(asCheckPage(page))
      expect(bugs.filter((b) => b.element?.startsWith("ok text"))).toEqual([])
    }))

  it("reads only the dialog while one is modal", () =>
    withPage(async (page) => {
      await page.goto(CLIPPED)
      await page.evaluate(() => (document.querySelector("#modal") as HTMLDialogElement).showModal())
      expect(await checkContrast(asCheckPage(page))).toEqual([])
    }))

  it("leaves the page where it found it", () =>
    withPage(async (page) => {
      await page.goto(CLIPPED)
      await page.evaluate(() => {
        document.body.style.minHeight = "300vh"
        scrollTo(0, 40)
      })
      const state = () => page.evaluate(() => [scrollY, matchMedia("(prefers-color-scheme: dark)").matches])
      const before = await state()
      await checkContrast(asCheckPage(page))
      expect(await state()).toEqual(before)
      expect(before[0]).toBe(40)
    }))
})

describe("checkAlignmentDrift", () => {
  it("passes on good page", () =>
    withPage(async (page) => {
      await page.goto(GOOD)
      expect(await checkAlignmentDrift(asCheckPage(page))).toEqual([])
    }))

  it("catches 1px-3px near-miss misalignment between neighboring elements", () =>
    withPage(async (page) => {
      await page.setContent(`
        <!DOCTYPE html>
        <html><body>
          <button style="position: absolute; left: 16px; top: 10px; width: 100px; height: 32px">Btn A</button>
          <button style="position: absolute; left: 18px; top: 60px; width: 100px; height: 32px">Btn B</button>
        </body></html>
      `)
      const bugs = await checkAlignmentDrift(asCheckPage(page))
      expect(bugs).toHaveLength(1)
      expect(bugs[0].rule).toBe("alignment-drift")
      expect(bugs[0].severity).toBe("major")
      expect(bugs[0].description).toContain("drift by 2px")
    }))

  it("ignores intentional token offsets of 8px or more", () =>
    withPage(async (page) => {
      await page.setContent(`
        <!DOCTYPE html>
        <html><body>
          <button style="position: absolute; left: 16px; top: 10px; width: 100px; height: 32px">Btn A</button>
          <button style="position: absolute; left: 24px; top: 60px; width: 100px; height: 32px">Btn B</button>
        </body></html>
      `)
      const bugs = await checkAlignmentDrift(asCheckPage(page))
      expect(bugs).toEqual([])
    }))
})

describe("checkGridBaseline", () => {
  it("passes on good page", () =>
    withPage(async (page) => {
      await page.goto(GOOD)
      expect(await checkGridBaseline(asCheckPage(page))).toEqual([])
    }))

  it("catches interactive controls with non-4px multiple height", () =>
    withPage(async (page) => {
      await page.setContent(`
        <!DOCTYPE html>
        <html><body>
          <button style="height: 41px; width: 120px" data-testid="ragged-btn">Ragged</button>
        </body></html>
      `)
      const bugs = await checkGridBaseline(asCheckPage(page))
      expect(bugs).toHaveLength(1)
      expect(bugs[0].rule).toBe("grid-baseline")
      expect(bugs[0].severity).toBe("minor")
      expect(bugs[0].description).toContain("height (41px) is not a multiple of the 4px baseline grid")
    }))

  it("passes for controls snapping cleanly to 4px multiples", () =>
    withPage(async (page) => {
      await page.setContent(`
        <!DOCTYPE html>
        <html><body>
          <button style="height: 32px; width: 120px">32px</button>
          <input style="height: 40px; width: 120px; box-sizing: border-box" value="40px">
        </body></html>
      `)
      const bugs = await checkGridBaseline(asCheckPage(page))
      expect(bugs).toEqual([])
    }))
})

describe("checkWhiteSpace", () => {
  it("passes on good page", () =>
    withPage(async (page) => {
      await page.goto(GOOD)
      expect(await checkWhiteSpace(asCheckPage(page))).toEqual([])
    }))

  it("catches overcrowded screen under 15% white space", () =>
    withPage(async (page) => {
      await page.setContent(`
        <!DOCTYPE html>
        <html style="margin: 0; padding: 0"><body style="margin: 0; padding: 0; width: 400px; height: 400px">
          <div class="screen" style="width: 400px; height: 400px; margin: 0; padding: 0">
            <div class="card" style="width: 390px; height: 380px; margin: 5px; background: #eee">
              <button style="width: 100%; height: 100%">Filled</button>
            </div>
          </div>
        </body></html>
      `)
      const bugs = await checkWhiteSpace(asCheckPage(page))
      expect(bugs.length).toBeGreaterThan(0)
      expect(bugs[0].rule).toBe("whitespace-balance")
      expect(bugs[0].severity).toBe("minor")
      expect(bugs[0].description).toContain("Screen is overcrowded")
    }))
})

describe("checkVerticalFit", () => {
  it("ignores scrolling documents whose controls sit below the fold", () =>
    withPage(async (page) => {
      await page.setContent(`
        <!DOCTYPE html>
        <html><body style="margin: 0">
          <div data-screen="doc" style="min-height: 2000px">
            <button style="margin-top: 1500px">Below fold</button>
          </div>
        </body></html>
      `)
      expect(await checkVerticalFit(asCheckPage(page))).toEqual([])
    }))

  it("catches controls pushed outside a locked-viewport board while allowing inner scroll containers", () =>
    withPage(
      async (page) => {
        await page.setContent(`
          <!DOCTYPE html>
          <html><body style="margin: 0; height: 100dvh; overflow: hidden">
            <div data-screen="arena" style="height: 100%; overflow: hidden; position: relative">
              <div style="height: 100px; overflow-y: auto">
                <button style="margin-top: 300px">In scroller</button>
              </div>
              <button style="position: absolute; top: 820px; height: 40px">Pushed off board</button>
            </div>
          </body></html>
        `)
        const bugs = await checkVerticalFit(asCheckPage(page))
        expect(bugs.map((b) => [b.rule, b.severity, b.element])).toEqual([
          ["vertical-overflow", "critical", "Pushed off board"],
        ])
      },
      { viewport: { width: 1280, height: 800 } },
    ))
})

describe("checkEmptyStrip", () => {
  it("flags visible body > nav with no visible content, even when CSS hides .shell-me", () =>
    withPage(async (page) => {
      await page.setContent(`
        <!DOCTYPE html>
        <html><head><style>
          body { margin: 0; }
          body > nav { min-height: 52px; display: flex; align-items: center; border-bottom: 1px solid #ccc; }
          body > nav .shell-me { display: none; }
        </style></head><body>
          <nav><span class="shell-me"><button class="shell-signin">Sign in</button></span></nav>
          <div id="app"><h1>Arena</h1></div>
        </body></html>
      `)
      const bugs = await checkEmptyStrip(asCheckPage(page))
      expect(bugs.map((b) => [b.rule, b.severity, b.element])).toEqual([
        ["empty-strip", "critical", "body > nav"],
      ])
    }))

  it("ignores hidden nav and allows populated nav", () =>
    withPage(async (page) => {
      await page.setContent(`
        <!DOCTYPE html>
        <html><head><style>
          body > nav { min-height: 52px; display: flex; }
          body > nav[hidden] { display: none; }
        </style></head><body>
          <nav hidden></nav>
          <div id="app"><h1>Arena</h1></div>
        </body></html>
      `)
      expect(await checkEmptyStrip(asCheckPage(page))).toEqual([])

      await page.setContent(`
        <!DOCTYPE html>
        <html><head><style>
          body > nav { min-height: 52px; display: flex; align-items: center; }
        </style></head><body>
          <nav><a href="/">Home</a></nav>
          <div id="app"><h1>Arena</h1></div>
        </body></html>
      `)
      expect(await checkEmptyStrip(asCheckPage(page))).toEqual([])
    }))
})


describe("visual route isolation", () => {
  it("starts each route with the same guest and no device state from the last route", async () => {
    const app = await Deno.makeTempDir()
    const visits: unknown[] = []
    let guests = 0
    const server = Deno.serve({ hostname: "127.0.0.1", port: 0, onListen() {} }, async (req) => {
      const path = new URL(req.url).pathname
      if (path === "/auth/guest") return Response.json({ token: "fixture", user: { id: ++guests } }, {
        headers: { "Set-Cookie": "device=fixture; Path=/; HttpOnly" },
      })
      if (path === "/worker.js") return new Response("self.onactivate = e => e.waitUntil(clients.claim())", {
        headers: { "Content-Type": "text/javascript" },
      })
      if (path === "/visit") {
        visits.push({ ...await req.json(), cookies: req.headers.get("cookie") })
        return new Response(null, { status: 204 })
      }
      return new Response(`<!doctype html>
        <div id="app"><main class="shell-screen"><div class="screen" data-state="loading">Hello</div></main></div>
        <script type="module">
          const visit = {
            path: location.pathname, guest: JSON.parse(localStorage.getItem("pronto-token"))?.user.id,
            previous: localStorage.getItem("route"), controlled: !!navigator.serviceWorker.controller
          }
          localStorage.setItem("route", location.pathname)
          await navigator.serviceWorker.register("/worker.js")
          await navigator.serviceWorker.ready
          await fetch("/visit", { method: "POST", body: JSON.stringify(visit) })
          document.cookie = "visited=yes; Path=/"
          document.querySelector(".screen").dataset.state = "ready"
        </script>`, { headers: { "Content-Type": "text/html" } })
    })
    try {
      await Deno.mkdir(app + "/tests")
      await Deno.writeTextFile(app + "/tests/visual-session.ts", 'export const visualSession = (base, post) => post(base, "guest", {})')
      await Deno.mkdir(app + "/shell")
      await Deno.writeTextFile(app + "/shell/shell.json", JSON.stringify({
        server: true, floors: { touch: 24 }, routes: [{ path: "/first" }, { path: "/second" }],
      }))
      const result = await new Deno.Command(Deno.execPath(), {
        cwd: new URL("../", import.meta.url),
        args: ["run", "--config", "playwright-tests/deno.json", "--lock", "playwright-tests/deno.lock", "--frozen",
          "--cached-only", "-A", "check-visual.ts", "--viewports=phone", app],
        env: { APP_URL: `http://127.0.0.1:${server.addr.port}`, VISUAL_LANES: "1", SETTLE_TIMEOUT_MS: "10000" },
      }).output()
      if (!result.success) throw new Error(new TextDecoder().decode(result.stderr))
      expect(visits).toEqual(["/first", "/second"].map((path) => ({ path, guest: 1, previous: null, controlled: false, cookies: "device=fixture" })))
    } finally {
      await server.shutdown()
      await Deno.remove(app, { recursive: true })
    }
  })
})
