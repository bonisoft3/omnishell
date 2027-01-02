/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import type { Page } from "@playwright/test"
import type { VisualBug } from "../types"

export async function checkInteractiveOverlap(page: Page): Promise<VisualBug[]> {
  return page.evaluate(() => {
    const bugs: Array<{ rule: string; description: string; severity: "critical" | "major" | "minor"; element?: string }> = []
    const interactives = document.querySelectorAll('button, a[href], input, textarea, select, [role="button"], [tabindex="0"]')
    // Multiple sibling showModal() dialogs stack in opening order rather than DOM order;
    // pick the topmost interactive dialog via hit-testing so inert underneath dialogs are skipped.
    const modals = [...document.querySelectorAll("dialog:modal")]
    let modal: Element | null = null
    if (modals.length === 1) {
      modal = modals[0]
    } else if (modals.length > 1) {
      const topHits = modals.filter((candidate) => {
        const box = candidate.getBoundingClientRect()
        if (box.width <= 0 || box.height <= 0) return false
        const cx = Math.max(0, Math.min(box.left + box.width / 2, window.innerWidth - 1))
        const cy = Math.max(0, Math.min(box.top + box.height / 2, window.innerHeight - 1))
        const hit = document.elementFromPoint(cx, cy)
        return Boolean(hit && (hit === candidate || candidate.contains(hit)))
      })
      modal = topHits.find((candidate) =>
        !topHits.some((other) => other !== candidate && candidate.contains(other))
      ) ?? topHits[0] ?? modals[modals.length - 1]
    }

    const clippedAway = (el: Element): boolean => {
      for (let a: Element | null = el; a; a = a.parentElement) {
        const box = a.getBoundingClientRect()
        if (box.width > 1 && box.height > 1) continue
        const s = getComputedStyle(a)
        if (s.overflow !== "visible" || s.clipPath !== "none") return true
      }
      return false
    }

    const EDGE_TOLERANCE_PX = 2
    const touchesOneEdge = (
      r: DOMRect,
      bounds: { top: number; bottom: number; left: number; right: number },
    ): boolean => {
      const atTop = r.top <= bounds.top + EDGE_TOLERANCE_PX
      const atBottom = r.bottom >= bounds.bottom - EDGE_TOLERANCE_PX
      const atLeft = r.left <= bounds.left + EDGE_TOLERANCE_PX
      const atRight = r.right >= bounds.right - EDGE_TOLERANCE_PX
      return (atTop !== atBottom) || (atLeft !== atRight)
    }

    const findScrollContainer = (el: Element): Element | null => {
      for (let cur = el.parentElement; cur && cur !== document.documentElement; cur = cur.parentElement) {
        const s = getComputedStyle(cur)
        if (/(auto|scroll|overlay)/.test(`${s.overflowX} ${s.overflowY}`)) return cur
      }
      return null
    }

    const isDockedChrome = (blocker: Element, target: Element): boolean => {
      const viewport = { top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth }
      for (let cur: Element | null = blocker; cur && cur !== document.documentElement; cur = cur.parentElement) {
        if (cur.contains(target)) break
        const pos = getComputedStyle(cur).position
        if (pos !== "fixed" && pos !== "sticky") continue
        const r = cur.getBoundingClientRect()
        if (touchesOneEdge(r, viewport)) return true
        if (pos === "sticky") {
          const scroller = findScrollContainer(cur)
          if (scroller) {
            const sr = scroller.getBoundingClientRect()
            const scrollport = {
              top: sr.top + scroller.clientTop,
              left: sr.left + scroller.clientLeft,
              bottom: sr.top + scroller.clientTop + scroller.clientHeight,
              right: sr.left + scroller.clientLeft + scroller.clientWidth,
            }
            if (touchesOneEdge(r, scrollport)) return true
          }
        }
      }
      return false
    }

    // Whether a scroller of `target` cuts it off at this point: what is drawn
    // there is outside the scroller, and scrolling brings the target into view.
    const scrolledOut = (target: Element, x: number, y: number): boolean => {
      for (let cur = target.parentElement; cur && cur !== document.documentElement; cur = cur.parentElement) {
        const s = getComputedStyle(cur)
        const r = cur.getBoundingClientRect()
        if (/auto|scroll|overlay/.test(s.overflowX) && (x < r.left || x >= r.right)) return true
        if (/auto|scroll|overlay/.test(s.overflowY) && (y < r.top || y >= r.bottom)) return true
      }
      return false
    }

    const captureScroll = (el: Element): Array<readonly [Element, number, number]> => {
      const seen = new Set<Element>()
      const saved: Array<readonly [Element, number, number]> = []
      const record = (node: Element | null) => {
        if (!node || seen.has(node)) return
        seen.add(node)
        saved.push([node, node.scrollTop, node.scrollLeft])
      }
      for (let cur: Element | null = el.parentElement; cur; cur = cur.parentElement) record(cur)
      record(document.scrollingElement)
      record(document.documentElement)
      record(document.body)
      return saved
    }

    // scrollIntoView moves a box a reader cannot scroll.
    const movedHidden = (saved: Array<readonly [Element, number, number]>): boolean =>
      saved.some(([node, top, left]) => {
        const s = getComputedStyle(node)
        return (node.scrollLeft !== left && s.overflowX === "hidden") || (node.scrollTop !== top && s.overflowY === "hidden")
      })

    const restoreScroll = (saved: Array<readonly [Element, number, number]>) => {
      for (const [node, top, left] of saved) {
        if (node.scrollTop !== top || node.scrollLeft !== left) {
          if (typeof node.scrollTo === "function") {
            node.scrollTo({ top, left, behavior: "instant" })
          } else {
            node.scrollTop = top
            node.scrollLeft = left
          }
        }
      }
    }

    const findBlocker = (
      htmlEl: HTMLElement,
    ): { pointLabel: string; x: number; y: number; topElement: Element } | { state: "offscreen" | "clear"; hitTarget: boolean } => {
      const rect = htmlEl.getBoundingClientRect()
      if (rect.bottom < 0 || rect.top > window.innerHeight || rect.right < 0 || rect.left > window.innerWidth) {
        return { state: "offscreen", hitTarget: false }
      }

      const insetX = rect.width * 0.25
      const insetY = rect.height * 0.25
      const edgeY = Math.min(2, rect.height * 0.1)
      const hitPoints = [
        { label: "center", px: rect.left + rect.width / 2, py: rect.top + rect.height / 2 },
        { label: "top-edge", px: rect.left + rect.width / 2, py: rect.top + edgeY },
        { label: "top-center", px: rect.left + rect.width / 2, py: rect.top + insetY },
        { label: "bottom-edge", px: rect.left + rect.width / 2, py: rect.bottom - edgeY },
        { label: "bottom-center", px: rect.left + rect.width / 2, py: rect.bottom - insetY },
        { label: "left-center", px: rect.left + insetX, py: rect.top + rect.height / 2 },
        { label: "right-center", px: rect.right - insetX, py: rect.top + rect.height / 2 },
      ]

      let tested = 0
      let hitTarget = false
      for (const { label: pointLabel, px, py } of hitPoints) {
        if (px < 0 || px >= window.innerWidth || py < 0 || py >= window.innerHeight) continue
        tested++
        const x = Math.max(0, Math.min(px, window.innerWidth - 1))
        const y = Math.max(0, Math.min(py, window.innerHeight - 1))
        const topElement = document.elementFromPoint(x, y)

        if (topElement) {
          if (htmlEl.contains(topElement)) hitTarget = true
          else if (!topElement.contains(htmlEl)) {
            return { pointLabel, x, y, topElement }
          }
        }
      }
      return tested === 0 ? { state: "offscreen", hitTarget: false } : { state: "clear", hitTarget }
    }

    for (const el of interactives) {
      const htmlEl = el as HTMLElement
      // Computed style is not enough to know whether a reader can see this.
      // Content inside a collapsed <details> keeps display:block, visibility
      // visible, opacity 1 and a non-zero box, so every hand-rolled test
      // passes while nothing is on screen — and elementFromPoint then reports
      // whatever genuinely occupies that space as an obscuring blocker.
      if (!htmlEl.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, contentVisibilityAuto: true })) continue
      if (htmlEl.offsetWidth === 0 || htmlEl.offsetHeight === 0) continue
      // Unreachable by pointer: see touch-targets.ts.
      if (htmlEl.closest("[inert]") || (modal && !modal.contains(htmlEl)) || clippedAway(htmlEl)) continue

      let hit = findBlocker(htmlEl)
      if ("state" in hit) continue

      if (isDockedChrome(hit.topElement, htmlEl) || scrolledOut(htmlEl, hit.x, hit.y)) {
        const saved = captureScroll(htmlEl)
        try {
          htmlEl.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" })
          const recheck = findBlocker(htmlEl)
          if ("state" in recheck) {
            if (recheck.state === "clear" && recheck.hitTarget && !movedHidden(saved)) continue
          } else {
            hit = recheck
          }
        } finally {
          restoreScroll(saved)
        }
      }

      const id = htmlEl.getAttribute("data-testid") || htmlEl.getAttribute("aria-label") || htmlEl.textContent?.trim().slice(0, 30) || htmlEl.tagName.toLowerCase()
      const blockerId = (hit.topElement as HTMLElement).getAttribute("data-testid") || (hit.topElement as HTMLElement).className?.toString().slice(0, 40) || hit.topElement.tagName.toLowerCase()
      bugs.push({ rule: "no-interactive-overlap", description: `"${id}" is obscured by "${blockerId}" at ${hit.pointLabel} (${Math.round(hit.x)}, ${Math.round(hit.y)})`, severity: "critical", element: id })
    }
    return bugs
  })
}
