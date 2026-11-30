/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import type { Page } from "@playwright/test"
import type { VisualBug } from "../types"

/**
 * Content a box is hiding, measured rather than inferred.
 *
 * `no-horizontal-overflow` asks whether the document is wider than the
 * viewport, and the cheapest way to satisfy it is `overflow: hidden` — which
 * makes the document narrow by making its content unreachable, so the metric
 * moves the opposite way from its own intent. This asks the question that
 * survives that fix: is there content inside a clipping box that the box does
 * not show and offers no way to reach?
 *
 * A clip with `text-overflow: ellipsis` is truncation an author chose and a
 * reader can see; a clip that scrolls is reachable; a zero-sized box is the
 * screen-reader idiom, where invisibility is the point. What is left is content
 * that is simply gone.
 */
export async function checkClippedContent(page: Page): Promise<VisualBug[]> {
  return page.evaluate(() => {
    const bugs: Array<{ rule: string; description: string; severity: "critical" | "major" | "minor"; element?: string }> = []
    const visibleEnabledControl = (control: HTMLButtonElement) =>
      !control.disabled && control.getAttribute("aria-disabled") !== "true" &&
      !control.closest("[inert]") && control.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, contentVisibilityAuto: true })
    const reachableInactiveSlide = (element: HTMLElement, clip: HTMLElement) => {
      const slide = element.closest<HTMLElement>('[role="group"][aria-roledescription="slide"]')
      if (!slide || !clip.contains(slide) || !slide.inert || slide.getAttribute("aria-hidden") !== "true") return false
      const carousel = slide.closest<HTMLElement>('[aria-roledescription="carousel"]')
      const content = slide.parentElement
      if (!carousel || !content?.id) return false
      return [...carousel.querySelectorAll<HTMLButtonElement>('button[aria-controls]')].some((control) =>
        control.getAttribute("aria-controls") === content.id && visibleEnabledControl(control))
    }
    for (const el of document.querySelectorAll<HTMLElement>("*")) {
      if (el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1) continue
      const cs = getComputedStyle(el)
      if (cs.overflowX !== "hidden" && cs.overflowY !== "hidden") continue
      if (cs.webkitLineClamp !== undefined && cs.webkitLineClamp !== "none") continue
      // The screen-reader idiom and anything else the reader was never shown.
      if (el.clientWidth <= 1 || el.clientHeight <= 1) continue
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, contentVisibilityAuto: true })) continue
      const id = el.getAttribute("data-testid") || el.className.toString().trim().split(/\s+/)[0] ||
        el.tagName.toLowerCase()
      if (cs.textOverflow === "ellipsis") {
        // Below the 48px touch/pill width floor, an ellipsis box whose content
        // is over twice its width shows at most a character or two plus "…".
        if (el.clientWidth < 48 && el.scrollWidth > el.clientWidth * 2) {
          bugs.push({
            rule: "clipped-content",
            description: `"${id}" is crushed to ${el.clientWidth}px with ellipsis (${el.scrollWidth}px content)`,
            severity: "major",
            element: id,
          })
        }
        continue
      }
      const overX = cs.overflowX === "hidden" && el.scrollWidth > el.clientWidth + 1
      const overY = cs.overflowY === "hidden" && el.scrollHeight > el.clientHeight + 1
      if (!overX && !overY) continue
      const box = el.getBoundingClientRect()
      const outside = (rect: DOMRect) =>
        overX && (rect.left < box.left - 1 || rect.right > box.right + 1) ||
        overY && (rect.top < box.top - 1 || rect.bottom > box.bottom + 1)
      const clipped = [...el.querySelectorAll<HTMLElement>("*")].filter((child) => {
        const rect = child.getBoundingClientRect()
        if (!child.checkVisibility() || !outside(rect)) return false
        // A translated track can itself lie beyond the viewport while its
        // slides are the actual readable units. Text ranges below still catch
        // any direct track text that a slide does not contain.
        return ![...child.querySelectorAll<HTMLElement>('[role="group"][aria-roledescription="slide"]')]
          .some((slide) => outside(slide.getBoundingClientRect()))
      })
      // A carousel keeps future slides in its clipped track, but makes every
      // offscreen slide inert and hidden while an enabled associated control can reveal it.
      if (clipped.length > 0 && clipped.every((child) => reachableInactiveSlide(child, el))) {
        const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        const clippedText: HTMLElement[] = []
        for (let node = text.nextNode(); node; node = text.nextNode()) {
          if (!node.textContent?.trim()) continue
          const range = document.createRange()
          range.selectNodeContents(node)
          if ([...range.getClientRects()].some(outside) && node.parentElement) clippedText.push(node.parentElement)
        }
        if (clippedText.every((node) => reachableInactiveSlide(node, el))) continue
      }
      // Cropping a purely decorative image does not hide readable content.
      if (!el.textContent?.trim() && el.querySelector('img') &&
          !el.querySelector('button, a, input, select, textarea, [tabindex], [role="button"], img:not([alt=""])')) continue
      const lost = overX
        ? `${el.scrollWidth - el.clientWidth}px of width`
        : `${el.scrollHeight - el.clientHeight}px of height`
      const culprit = clipped[0]
      const name = culprit?.id || culprit?.className?.toString().trim().split(/\s+/)[0] || culprit?.tagName.toLowerCase()
      bugs.push({
        rule: "clipped-content",
        description: `"${id}" hides ${lost} with no ellipsis and no way to scroll to it${name ? ` (${name})` : ""}`,
        severity: "critical",
        element: id,
      })
    }
    return bugs
  })
}
