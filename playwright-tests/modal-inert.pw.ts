import { describe, expect, it, type Page, withPage } from "./harness.ts"
import { installModalInert } from "../interpreter/shell.js"

async function install(page: Page, ownership = "") {
  await page.setContent(`<button id="trigger">Open</button><aside id="unavailable" inert>Unavailable</aside><section id="modal" role="dialog" aria-modal="true" ${ownership} hidden><input></section>`)
  await page.evaluate(`(${installModalInert.toString()})(document)`)
}

describe("modal inert ownership", () => {
  it("shell modals release their background and preserve preexisting inert", () => withPage(async (page) => {
    await install(page)
    await page.locator("#modal").evaluate((modal: HTMLElement) => { modal.hidden = false })
    await page.waitForFunction(() => document.querySelector<HTMLElement>("#trigger")!.inert)
    await page.locator("#modal").evaluate((modal: HTMLElement) => { modal.hidden = true })
    await page.waitForFunction(() => !document.querySelector<HTMLElement>("#trigger")!.inert)
    expect(await page.locator("#unavailable").evaluate((element: HTMLElement) => element.inert)).toBe(true)
  }))

  it("host modals can restore focus synchronously without a second inert owner", () => withPage(async (page) => {
    await install(page, 'data-host-modal="reviewer"')
    await page.locator("#modal").evaluate((modal: HTMLElement) => { modal.hidden = false })
    await page.locator("#modal input").focus()
    // The SDK freezes after paint. A shell observer must not mark the trigger
    // first, which the SDK would correctly preserve as external inert ownership.
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
    expect(await page.locator("#trigger").evaluate((element: HTMLElement) => element.inert)).toBe(false)
    expect(await page.evaluate(() => {
      const trigger = document.querySelector<HTMLElement>("#trigger")!
      const modal = document.querySelector<HTMLElement>("#modal")!
      trigger.inert = true
      modal.hidden = true
      trigger.inert = false
      trigger.focus()
      return document.activeElement === trigger
    })).toBe(true)
    expect(await page.locator("#unavailable").evaluate((element: HTMLElement) => element.inert)).toBe(true)
  }))

  it("adding and removing host ownership updates an already visible modal", () => withPage(async (page) => {
    await install(page)
    await page.locator("#modal").evaluate((modal: HTMLElement) => { modal.hidden = false })
    await page.waitForFunction(() => document.querySelector<HTMLElement>("#trigger")!.inert)
    await page.locator("#modal").evaluate((modal) => modal.setAttribute("data-host-modal", "reviewer"))
    await page.waitForFunction(() => !document.querySelector<HTMLElement>("#trigger")!.inert)
    await page.locator("#modal").evaluate((modal) => modal.removeAttribute("data-host-modal"))
    await page.waitForFunction(() => document.querySelector<HTMLElement>("#trigger")!.inert)
    await page.locator("#modal").evaluate((modal: HTMLElement) => { modal.hidden = true })
    await page.waitForFunction(() => !document.querySelector<HTMLElement>("#trigger")!.inert)
  }))
})
