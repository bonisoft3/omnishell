/// <reference lib="dom" />
import { expect as browserExpect } from "npm:@playwright/test@1.65.1"
import { describe, expect, it, withPage } from "./harness.ts"

const home = (extra = "") => `<section class="screen" data-screen="home"><h1>Home</h1><input name="draft" id="draft">${extra}</section>`
const route = (name: string, path: string) => ({ path, screen: name, nav: { label: name }, files: { html: `shell/screens/${name}.html`, css: `shell/screens/${name}.css`, handlers: [] } })

/** A development door: files as they stand, and the shape a save is told by. */
function door() {
  const config = { app: "sources", sources: "/pronto/source", tables: [], routes: [route("home", "/"), route("other", "/other")] }
  const files = new Map<string, string>([
    ["/shell/index.html", `<!doctype html><html><head><base href="/shell/"><link rel="stylesheet" href="shell.css"></head><body><div id="app"></div><script type="module" src="boot.js"></script></body></html>`],
    ["/shell/boot.js", `import { createShell } from "/omnishell/interpreter/shell.js"; createShell({ config: "./shell.json", mount: document.getElementById("app") }).then((app) => { window.navigate = app.navigate })`],
    ["/shell/shell.json", JSON.stringify(config)],
    ["/shell/shell.css", `@import url("shared/tokens.css");`],
    ["/shell/shared/tokens.css", "body { --token: before }"],
    ["/shell/screens/home.html", home()],
    ["/shell/screens/home.css", ".screen { --home: before }"],
    ["/shell/screens/other.html", `<section class="screen" data-screen="other"><h1>Other</h1></section>`],
    ["/shell/screens/other.css", ".screen { --other: before }"],
  ])
  const log: string[] = []
  let handle = "first"
  let wake = () => {}
  let holding = 0
  const server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, async (req) => {
    const { pathname, searchParams } = new URL(req.url)
    if (pathname === "/pronto/source") {
      const offset = searchParams.get("offset")!
      const headers = () => ({ "electric-handle": handle, "electric-offset": `${log.length}_0` })
      if (offset === "now") return Response.json([{ headers: { control: "up-to-date" } }], { headers: headers() })
      const at = Number(offset.split("_")[0])
      if (searchParams.get("handle") === handle && at === log.length) {
        holding++
        await new Promise<void>((resolve) => { wake = resolve; req.signal.addEventListener("abort", () => resolve()) })
        holding--
      }
      if (searchParams.get("handle") !== handle) return Response.json([{ headers: { control: "must-refetch" } }], { status: 409, headers: headers() })
      return Response.json([...log.slice(at).map((path) => ({ value: { path }, headers: { operation: "update" } })), { headers: { control: "up-to-date" } }], { headers: headers() })
    }
    const body = pathname.startsWith("/omnishell/")
      ? await Deno.readTextFile(new URL(`..${pathname.slice("/omnishell".length)}`, import.meta.url)).catch(() => undefined)
      : files.get(pathname) ?? (pathname === "/" || pathname === "/other" ? files.get("/shell/index.html") : undefined)
    if (body === undefined) return new Response("missing", { status: 404 })
    const type = pathname.endsWith(".js") ? "text/javascript" : pathname.endsWith(".css") ? "text/css" : pathname.endsWith(".json") ? "application/json" : "text/html"
    return new Response(body, { headers: { "content-type": type, "cache-control": "no-store" } })
  })
  return {
    config,
    origin: `http://127.0.0.1:${server.addr.port}`,
    holding: () => holding,
    save(path: string, text: string) {
      files.set(path, text)
      log.push(path)
      wake()
    },
    relaunch() {
      handle = "second"
      wake()
    },
    close: () => server.shutdown(),
  }
}

describe("a development door's saved files", () => {
  it("reach the open page in place, keeping what was typed", async () => {
    const dev = door()
    try {
      await withPage(async (page) => {
        const errors: string[] = []
        page.on("pageerror", (error) => errors.push(error.message))
        const variable = (selector: string, name: string) => page.locator(selector).first().evaluate((el, name) => getComputedStyle(el).getPropertyValue(name), name)
        await page.goto(dev.origin)
        await browserExpect(page.locator("h1")).toHaveText("Home")
        await browserExpect.poll(dev.holding).toBe(1)
        await page.evaluate(() => { (globalThis as unknown as { same: boolean }).same = true })
        await page.locator("#draft").fill("half a thought")

        // The first save: a preload's unread copy once answered its fetch with the older file.
        dev.save("/shell/screens/home.css", ".screen { --home: after }")
        await browserExpect.poll(() => variable(".screen", "--home")).toBe("after")
        dev.save("/shell/shared/tokens.css", "body { --token: after }")
        await browserExpect.poll(() => variable("body", "--token")).toBe("after")
        dev.save("/shell/screens/home.html", home('<p id="added">Added</p>'))
        await browserExpect(page.locator("#added")).toHaveText("Added")
        await browserExpect(page.locator("#draft")).toHaveValue("half a thought")
        await browserExpect(page.locator("#draft")).toBeFocused()

        // A screen not on show is read as it was last saved.
        dev.save("/shell/screens/other.css", ".screen { --other: after }")
        await page.evaluate(() => (globalThis as unknown as { navigate(to: string): unknown }).navigate("/other"))
        await browserExpect(page.locator("h1:visible")).toHaveText("Other")
        await browserExpect.poll(() => variable('[data-screen="other"]', "--other")).toBe("after")
        expect(await page.evaluate(() => (globalThis as unknown as { same?: boolean }).same)).toBe(true)
        expect(errors).toEqual([])
      })
    } finally { await dev.close() }
  })

  it("that lint refuses are listed over the page until they are fixed", async () => {
    const dev = door()
    const finding = (message: string) => JSON.stringify([{ severity: "error", path: "shell/screens/home.html", message }])
    try {
      dev.save("/shell/shell.json", JSON.stringify({ ...dev.config, findings: "/shell/findings.json" }))
      dev.save("/shell/findings.json", finding("found before the page opened"))
      await withPage(async (page) => {
        await page.goto(dev.origin)
        const panel = page.locator("[data-pronto-findings]")
        await browserExpect(panel).toContainText("found before the page opened")
        await browserExpect.poll(dev.holding).toBe(1)
        await page.evaluate(() => { (globalThis as unknown as { same: boolean }).same = true })
        await page.locator("#draft").fill("half a thought")

        // A message is text, whatever it quotes from the markup.
        dev.save("/shell/findings.json", finding('<img src="x"> reads "nothing"'))
        await browserExpect(panel).toContainText('<img src="x"> reads "nothing"')
        await browserExpect(panel).toContainText("shell/screens/home.html")
        await browserExpect(page.locator("#draft")).toBeFocused()

        await panel.getByRole("button", { name: "Dismiss" }).click()
        await browserExpect(panel).toHaveCount(0)
        dev.save("/shell/findings.json", finding("another"))
        await browserExpect(panel).toBeVisible()
        dev.save("/shell/findings.json", "[]")
        await browserExpect(panel).toHaveCount(0)
        await browserExpect(page.locator("#draft")).toHaveValue("half a thought")
        expect(await page.evaluate(() => (globalThis as unknown as { same?: boolean }).same)).toBe(true)
      })
    } finally { await dev.close() }
  })

  it("mend a page the last save broke, and one that never drew", async () => {
    const dev = door()
    const broken = home('<div data-live="nonexistent"><template data-item><p></p></template></div>')
    try {
      await withPage(async (page) => {
        const error = page.locator("[data-shell-error]")
        await page.goto(dev.origin)
        await browserExpect.poll(dev.holding).toBe(1)
        await page.locator("#draft").fill("half a thought")
        dev.save("/shell/screens/home.html", broken)
        await browserExpect(error).toContainText("nonexistent")

        // Another file's save says nothing of this one, which is still broken.
        dev.save("/shell/shared/tokens.css", "body { --token: after }")
        await browserExpect.poll(() => page.evaluate(() => getComputedStyle(document.body).getPropertyValue("--token"))).toBe("after")
        await browserExpect(error).toContainText("nonexistent")
        dev.save("/shell/screens/home.html", home())
        await browserExpect(error).toHaveCount(0)
        // The markup it was broken from, whole again, though it was on show before.
        await browserExpect(page.locator('[data-live="nonexistent"]')).toHaveCount(0)
        await browserExpect(page.locator("#draft")).toHaveValue("half a thought")

        dev.save("/shell/screens/home.html", broken)
        await browserExpect(error).toBeVisible()
        await page.reload()
        await browserExpect(error).toContainText("nonexistent")
        await browserExpect.poll(dev.holding).toBe(1)
        dev.save("/shell/screens/home.html", home('<p id="mended">Mended</p>'))
        await browserExpect(page.locator("#mended")).toHaveText("Mended")
        await browserExpect(error).toHaveCount(0)
      })
    } finally { await dev.close() }
  })

  it("made before a page opened in the background is first seen reach it", async () => {
    const dev = door()
    try {
      await withPage(async (page) => {
        await page.addInitScript(() => Object.defineProperty(document, "hidden", { value: true, configurable: true }))
        await Promise.all([page.waitForResponse((res) => res.url().includes("/pronto/source")), page.goto(dev.origin)])
        await browserExpect(page.locator("h1")).toHaveText("Home")
        dev.save("/shell/screens/home.css", ".screen { --home: missed }")
        await page.evaluate(() => {
          Object.defineProperty(document, "hidden", { value: false, configurable: true })
          document.dispatchEvent(new Event("visibilitychange"))
        })
        await browserExpect.poll(() => page.locator(".screen").first().evaluate((el) => getComputedStyle(el).getPropertyValue("--home"))).toBe("missed")
      })
    } finally { await dev.close() }
  })

  it("leave an open dialog usable under what lint finds", async () => {
    const dev = door()
    try {
      dev.save("/shell/shell.json", JSON.stringify({ ...dev.config, findings: "/shell/findings.json" }))
      dev.save("/shell/findings.json", "[]")
      await withPage(async (page) => {
        await page.goto(dev.origin)
        await browserExpect.poll(dev.holding).toBe(1)
        await page.evaluate(() => {
          const dialog = document.createElement("dialog")
          dialog.style.cssText = "inset:auto 0 0 0;margin:0"
          dialog.innerHTML = "<button>Under</button>"
          dialog.querySelector("button")!.onclick = () => dialog.close()
          document.body.append(dialog)
          dialog.showModal()
        })
        dev.save("/shell/findings.json", JSON.stringify([{ severity: "error", path: "a", message: "b" }]))
        await browserExpect(page.locator("[data-pronto-findings]")).toBeVisible()
        await page.getByRole("button", { name: "Under" }).click()
        await page.getByRole("button", { name: "Dismiss" }).click()
        await browserExpect(page.locator("[data-pronto-findings]")).toHaveCount(0)
      })
    } finally { await dev.close() }
  })

  it("wait for a hidden page, which holds no request, and a relaunched stack reloads it", async () => {
    const dev = door()
    try {
      await withPage(async (page) => {
        await page.goto(dev.origin)
        await browserExpect.poll(dev.holding).toBe(1)
        const hide = (hidden: boolean) => page.evaluate((hidden) => {
          Object.defineProperty(document, "hidden", { value: hidden, configurable: true })
          document.dispatchEvent(new Event("visibilitychange"))
        }, hidden)
        await hide(true)
        await browserExpect.poll(dev.holding).toBe(0)
        dev.save("/shell/screens/home.css", ".screen { --home: missed }")
        await hide(false)
        await browserExpect.poll(() => page.locator(".screen").first().evaluate((el) => getComputedStyle(el).getPropertyValue("--home"))).toBe("missed")

        await browserExpect.poll(dev.holding).toBe(1)
        await Promise.all([page.waitForEvent("load"), dev.relaunch()])
        await browserExpect(page.locator("h1")).toHaveText("Home")
      })
    } finally { await dev.close() }
  })
})
