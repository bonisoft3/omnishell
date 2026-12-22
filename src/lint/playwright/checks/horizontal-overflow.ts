/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import type { Page } from "@playwright/test"
import type { VisualBug } from "../types"

export async function checkHorizontalOverflow(page: Page): Promise<VisualBug[]> {
  return page.evaluate(() => {
    const bugs: Array<{ rule: string; description: string; severity: "critical" | "major" | "minor" }> = []
    const docWidth = document.documentElement.scrollWidth
    const viewportWidth = window.innerWidth
    if (docWidth > viewportWidth + 1) {
      const clipped = (el: Element): boolean => {
        for (let p = el.parentElement; p !== null; p = p.parentElement) {
          if (getComputedStyle(p).overflowX !== "visible") return true
        }
        return false
      }
      const past: string[] = []
      for (const el of document.querySelectorAll("body *")) {
        const r = el.getBoundingClientRect()
        if (r.width === 0 || r.height === 0 || r.right <= viewportWidth + 1 || clipped(el)) continue
        const cls = typeof el.className === "string" && el.className.trim() ? `.${el.className.trim().split(/\s+/).slice(0, 2).join(".")}` : ""
        past.push(`${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : cls}@${Math.round(r.right)}px`)
        if (past.length >= 5) break
      }
      const blame = past.length > 0 ? ` (past viewport: ${past.join(", ")})` : ""
      bugs.push({ rule: "no-horizontal-overflow", description: `Document width (${docWidth}px) exceeds viewport (${viewportWidth}px) by ${docWidth - viewportWidth}px${blame}`, severity: "critical" })
    }
    return bugs
  })
}
