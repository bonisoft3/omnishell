import { createRequire } from "node:module"
const [, , modules, executablePath, repeats] = process.argv
const require = createRequire(modules + "/package.json")
const { default: puppeteer } = await import(require.resolve("puppeteer-core"))
const { default: lighthouse } = await import(require.resolve("lighthouse"))
const base = "http://127.0.0.1:8731"
const browser = await puppeteer.launch({ executablePath, headless: true })
try {
  const page = await browser.newPage()
  await page.setViewport({ width: 412, height: 823, isMobile: true })
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.evaluateOnNewDocument(() => {
    globalThis.shifts = 0
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (!entry.hadRecentInput) globalThis.shifts += entry.value
    }).observe({ type: "layout-shift", buffered: true })
    function check() {
      const heading = document.querySelector("[data-served] h1")
      if (heading?.getClientRects().length || document.querySelector("body > nav")?.getClientRects().length) {
        globalThis.initialHeading ??= heading
        if (["absent", "revoked", "denied"].includes(location.search.slice(1))) {
          throw Error("visible before sign-in")
        }
      }
      requestAnimationFrame(check)
    }
    requestAnimationFrame(check)
  })
  for (const state of ["absent", "revoked", "denied", "employer", "en"]) {
    await page.setExtraHTTPHeaders({})
    await page.goto(base + "/setup")
    await page.evaluate(async (state) => {
      localStorage.clear()
      if (state !== "absent") {
        const session = await fetch("/auth/session", { method: "POST" }).then((r) => r.json())
        localStorage.setItem("pronto-token", JSON.stringify(session))
      }
    }, state)
    await page.setExtraHTTPHeaders({ "x-fixture": state })
    const admitted = state === "employer" || state === "en"
    await page.goto(base + (state === "en" ? "/en" : "") + "/archive?" + state)
    await page.waitForSelector(
      admitted ? ".document-title" : state === "denied" ? "#redirect" : ".shell-login",
      { visible: true },
    )
    await new Promise(resolve => setTimeout(resolve, 250))
    const [adopted, shift] = await page.evaluate(
      () => [globalThis.initialHeading === document.querySelector("h1"), globalThis.shifts],
    )
    console.log(state, { adopted, shift })
    if (errors.length || admitted !== adopted || shift > 0.1) throw Error(state + " " + errors.join(", "))
  }
  await page.close()
  for (let i = 0; i < Number(repeats); i++) {
    for (const variant of ["spa", "ssg"]) {
      const target = await browser.newPage()
      const cdp = await target.createCDPSession()
      await cdp.send("Network.clearBrowserCache")
      const { lhr } = await lighthouse(
        base + "/en/archive?" + variant,
        {
          port: Number(new URL(browser.wsEndpoint()).port),
          onlyCategories: ["performance"],
          disableStorageReset: true,
        },
        undefined,
        target,
      )
      await target.waitForSelector(".document-title", { visible: true, timeout: 8000 })
      if (!await target.evaluate(() => document.body.innerText.includes("Fixture title"))) {
        throw Error("missing document")
      }
      await target.close()
      console.log(
        variant,
        lhr.configSettings.formFactor,
        ...["largest-contentful-paint", "cumulative-layout-shift", "total-blocking-time"].map((k) =>
          lhr.audits[k].numericValue
        ),
        lhr.runWarnings,
      )
    }
  }
} finally {
  await browser.close()
}
