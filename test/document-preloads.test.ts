import { startDeferredBoot } from "../interpreter/deferred-boot.js"
import { describe, expect, it } from "@test/harness"
import { parseHTML } from "linkedom"
import { renderDocument } from "../interpreter/document.js"
import { assetURL, preloadLinkedScreens, preloadScreen, skeletonRoutes } from "../interpreter/preloads.js"

const files = {
  html: "shell/screens/home.html",
  css: "shell/screens/home.css",
  handlers: ["shell/handlers/save.js", "shell/handlers/save.js"],
  renderers: ["shell/renderers/body.js"],
  adapters: ["/omnishell/interpreter/adapters/wallclock.js"],
  shared: ["shell/shared/common.css"],
}
const route = { path: "/", screen: "home", nav: { strip: false }, files }

async function rendered(appBase: string, base: string, hints = "", preloadBase?: string) {
  const ambientFetch = globalThis.fetch
  globalThis.fetch = ((url: URL | string) => Promise.resolve(new Response(
    String(url).endsWith(".html") ? '<section class="screen" data-screen="home"><h1>Home</h1></section>' : "",
  ))) as typeof fetch
  try {
    const { html, handle } = await renderDocument({
      entry: `<html><head><base href="${base}"><title>App</title>${hints}</head><body><div id="app"></div><script type="module" src="./boot.js"></script></body></html>`,
      parse: (text: string) => parseHTML(text).document,
      cfg: { app: "App", routes: [route, { path: "/other", screen: "other", nav: { strip: false }, files: { html: "shell/screens/other.html", css: "shell/screens/other.css" } }] },
      appBase,
      preloadBase,
      route,
      store: {},
      messages: {},
      rows: false,
      origin: "{{$o}}",
    })
    handle.stop()
    return parseHTML(html).document
  } finally {
    globalThis.fetch = ambientFetch
  }
}

function loader(document: ReturnType<typeof parseHTML>["document"]) {
  Object.defineProperty(document, "baseURI", { value: new URL(document.querySelector("base")!.getAttribute("href")!, "https://reader.test").href });
  let paint!: (list: { getEntriesByName: (name: string) => object[] }, observer: { disconnect: () => void }) => void
  let disconnected = false
  const observer = { disconnect: () => { disconnected = true } }
  class PerformanceObserver {
    constructor(callback: typeof paint) { paint = callback }
    observe(options: object) { expect(options).toEqual({ type: "paint", buffered: true }) }
  }
  startDeferredBoot(document, PerformanceObserver)
  return (name: string) => {
    paint({ getEntriesByName: (asked) => asked === name ? [{}] : [] }, observer)
    return disconnected
  }
}

describe("a rendered document's hydration preloads", () => {
  it("acquires after paint while the stream is open, but activates only after parsing", async () => {
    const document = await rendered("https://reader.test/", "/shell/", '<link rel="modulepreload" href="/omnishell/interpreter/screen.js">')
    const deferred = document.querySelector('script[data-pronto-boot]')!
    expect(deferred.parentElement).toBe(document.head)
    expect(deferred.hasAttribute("async")).toBe(true)
    Object.defineProperty(document, "readyState", { configurable: true, value: "loading" })
    const paint = loader(document)
    paint("first-contentful-paint")
    expect(document.querySelector('link[rel="modulepreload"]')).not.toBe(null)
    expect(document.querySelector('script[src="https://reader.test/shell/boot.js"]')).toBe(null)
    Object.defineProperty(document, "readyState", { value: "interactive" })
    document.dispatchEvent(new document.defaultView!.Event("DOMContentLoaded"))
    expect(document.querySelector('script[src="https://reader.test/shell/boot.js"]')).not.toBe(null)
    expect(document.querySelector('script[data-pronto-boot]')).toBe(null)
  })
  it("leaves the loader's own modules in the head, after the import map, and defers the rest", async () => {
    const document = await rendered("https://reader.test/", "/shell/", '<script type="importmap" id="pronto-assets">{"imports":{}}</script><link rel="modulepreload" href="/chunk.js" integrity="sha256-x" data-pronto-loader=""><link rel="modulepreload" href="/omnishell/interpreter/screen.js">')
    const hints = [...document.querySelectorAll('link[rel="modulepreload"]')]
    expect(hints.map(link => link.getAttribute("href"))).toEqual(["/chunk.js"])
    expect(hints[0].getAttribute("integrity")).toBe("sha256-x")
    const order = [...document.head.children]
    const loader = document.querySelector("script[data-pronto-boot]")!
    expect(order.indexOf(document.getElementById("pronto-assets")!)).toBeLessThan(order.indexOf(hints[0]))
    expect(order.indexOf(hints[0])).toBeLessThan(order.indexOf(loader))
    const ahead = JSON.parse(loader.getAttribute("data-pronto-preloads")!).map((link: { href: string }) => link.href)
    expect(ahead).toContain("/omnishell/interpreter/screen.js")
    expect(ahead).not.toContain("/chunk.js")
  })
  it("uses one release map for navigation preloads and screen fetches while retaining canonical role names", () => {
    const imports = Object.fromEntries(Object.values(files).flat().map(path => {
      const canonical = new URL(path, "https://reader.test/").pathname
      return [canonical, canonical.replace(/([^/]+)$/, "_immutable-abc-$1")]
    }))
    const { document } = parseHTML(`<html><head><base href="/shell/"><script type="importmap" id="pronto-assets">${JSON.stringify({ imports })}</script></head></html>`)
    Object.defineProperty(document, "baseURI", { value: "https://reader.test/shell/" })
    preloadScreen(document, "https://reader.test/", route)
    preloadScreen(document, "https://reader.test/", route)
    const hints = [...document.querySelectorAll('link[rel="preload"]')].map(link => link.getAttribute("href"))
    expect(hints.length).toBe(Object.keys(imports).length)
    for (const [canonical, hashed] of Object.entries(imports)) {
      expect(hints).toContain(hashed)
      expect(assetURL(new URL(canonical, "https://reader.test"), document).pathname).toBe(hashed)
      expect(assetURL(canonical, document).pathname).toBe(hashed)
      expect(assetURL(new URL(canonical, "https://external.test"), document).pathname).toBe(canonical)
    }
    expect(assetURL("handlers/save.js", document).pathname).toBe(imports["/shell/handlers/save.js"])
    expect(route.files.handlers[0]).toBe("shell/handlers/save.js")
  })
  it("starts only this screen's fetches and styles together after its first contentful paint", async () => {
    // Jessie is fetched as source, not imported: modulepreload would both
    // miss the fetch cache and parse modules outside their compartment.
    const document = await rendered("http://renderer.internal/", "/shell/", '<link rel="modulepreload" href="/omnishell/interpreter/screen.js">')
    const paint = loader(document)
    expect(document.querySelectorAll('link[rel="preload"], link[rel="modulepreload"], script[src]:not([data-pronto-boot], [async])').length).toBe(0)
    expect(paint("first-paint")).toBe(false)
    expect(document.querySelectorAll('link[rel="preload"], link[rel="modulepreload"], script[src]:not([data-pronto-boot], [async])').length).toBe(0)
    expect(paint("first-contentful-paint")).toBe(true)
    const fetches = [...document.querySelectorAll('link[rel="preload"][as="fetch"]')]
    expect(fetches.map((link) => link.getAttribute("href"))).toEqual([
      "/shell/screens/home.html", "/shell/screens/home.css", "/shell/handlers/save.js",
      "/shell/renderers/body.js", "/omnishell/interpreter/adapters/wallclock.js",
    ])
    expect(fetches.every((link) => link.getAttribute("crossorigin") === "anonymous")).toBe(true)
    expect(document.querySelector('link[as="style"]')?.getAttribute("href")).toBe("/shell/shared/common.css")
    expect(document.querySelector('link[as="style"]')?.hasAttribute("crossorigin")).toBe(false)
    expect([...document.querySelectorAll('link[rel="modulepreload"]')].map((link) => link.getAttribute("href")))
      .toEqual(["/omnishell/interpreter/screen.js"])
    expect(document.querySelector("script[src]:not([async])")?.getAttribute("src")).toBe("https://reader.test/shell/boot.js")
    expect(document.querySelector('link[href*="other"]')).toBe(null)
    expect(document.documentElement.outerHTML).not.toContain("renderer.internal")
  })

  it("reuses equivalent entry hints under the entry base and preserves an app prefix", async () => {
    const document = await rendered("http://renderer.internal/site/", "/site/shell/", [
      '<link rel="preload" href="./screens/home.html" as="fetch" crossorigin="anonymous">',
      '<link rel="preload" href="/site/shell/screens/home.html" as="fetch" crossorigin="anonymous">',
      '<link rel="modulepreload" href="/omnishell/interpreter/screen.js">',
      '<link rel="modulepreload" href="http://renderer.internal/omnishell/interpreter/screen.js">',
    ].join(""))
    loader(document)("first-contentful-paint")
    const links = [...document.querySelectorAll('link[rel="preload"], link[rel="modulepreload"]')]
    const urls = links.map((link) => new URL(link.getAttribute("href")!, "https://reader.test/site/shell/").href)
    expect(new Set(urls).size).toBe(links.length)
    expect(links.filter((link) => link.getAttribute("href") === "./screens/home.html").length).toBe(1)
    expect(document.querySelector('link[href="/site/shell/screens/home.css"]')).not.toBe(null)
    expect(document.querySelector('link[href="/site/shell/handlers/save.js"]')).not.toBe(null)
    expect(document.querySelector('link[href="/site/shell/shared/common.css"]')).not.toBe(null)
    expect(document.querySelector('link[href="/omnishell/interpreter/adapters/wallclock.js"]')).not.toBe(null)
  })

  it("maps sidecar-fetched screen assets to the reader's release without duplicate hints", async () => {
    // The transport prefix must not reach the browser or prevent release-map lookup.
    const imports = {
      "/shell/screens/home.html": "/_immutable/home.html",
      "/shell/screens/home.css": "/_immutable/home.css",
      "/shell/handlers/save.js": "/_immutable/save.js",
      "/shell/shared/common.css": "/_immutable/common.css",
    }
    const document = await rendered("http://daprd:3500/v1.0/invoke/caddy/method/", "/shell/", [
      `<script type="importmap" id="pronto-assets">${JSON.stringify({ imports })}</script>`,
      '<link rel="preload" href="./screens/home.html" as="fetch" crossorigin="anonymous">',
      '<link rel="stylesheet" href="/shell/shared/common.css">',
    ].join(""), "https://reader.test/")
    loader(document)("first-contentful-paint")
    const hints = [...document.querySelectorAll('link[rel="preload"]')].map(link => link.getAttribute("href"))
    expect(hints.filter(href => href?.includes("home.html")).length).toBe(1)
    expect(hints).toContain("/_immutable/home.css")
    expect(hints).toContain("/_immutable/save.js")
    expect(hints).toContain("/omnishell/interpreter/adapters/wallclock.js")
    expect(document.querySelector('link[rel="preload"][as="style"]')).toBe(null)
    expect(document.documentElement.outerHTML).not.toContain("/v1.0/invoke/")
    expect(document.documentElement.outerHTML).not.toContain("daprd")
  })

  it("preserves a public app prefix independently of the sidecar path", async () => {
    const document = await rendered("http://daprd:3500/v1.0/invoke/caddy/method/site/", "/site/shell/", "", "https://reader.test/site/")
    loader(document)("first-contentful-paint")
    expect(document.querySelector('link[href="/site/shell/screens/home.html"]')).not.toBe(null)
    expect(document.querySelector('link[href="/site/shell/shared/common.css"]')).not.toBe(null)
    expect(document.querySelector('link[href="/omnishell/interpreter/adapters/wallclock.js"]')).not.toBe(null)
    expect(document.documentElement.outerHTML).not.toContain("/v1.0/invoke/")
  })

  it("starts the SPA route's remaining assets alongside its existing template fetch without duplicating served hints", () => {
    // The SPA already prefetches HTML/CSS and installs the arriving sheet;
    // issuing their hints as well would race those requests with duplicates.
    const { document } = parseHTML('<html><head><base href="/shell/"></head><body></body></html>')
    preloadScreen(document, "https://reader.test/", route, { template: false })
    expect([...document.querySelectorAll('link[as="fetch"]')].map((link) => link.getAttribute("href")))
      .toEqual(["/shell/handlers/save.js", "/shell/renderers/body.js", "/omnishell/interpreter/adapters/wallclock.js"])
    expect(document.querySelector('link[as="style"]')?.getAttribute("href")).toBe("/shell/shared/common.css")
    preloadScreen(document, "https://reader.test/", route)
    const count = document.querySelectorAll("link").length
    preloadScreen(document, "https://reader.test/", route, { template: false })
    expect(document.querySelectorAll("link").length).toBe(count)
    expect(count).toBe(6)
  })

  it("keeps the entry's linked sheets without issuing unused style hints or suppressing source fetches", async () => {
    // Shared sheets already load for the first paint. A fetch of CSS source
    // uses a different destination, so a stylesheet cannot cover that read.
    const sheets = [
      '<link rel="stylesheet" href="../shell/shared/common.css">',
      '<link rel="stylesheet" href="/site/shell/shared/common.css" media="print">',
      '<link rel="stylesheet" href="./screens/home.css">',
    ]
    const document = await rendered("http://renderer.internal/site/", "/site/shell/", sheets.join(""))
    loader(document)("first-contentful-paint")
    preloadScreen(document, "https://reader.test/site/", route, { template: false })
    expect([...document.querySelectorAll('link[rel="stylesheet"]')].map((link) => link.outerHTML)).toEqual(sheets)
    expect(document.querySelector('link[rel="preload"][as="style"]')).toBe(null)
    expect(document.querySelector('link[rel="preload"][as="fetch"][href="/site/shell/screens/home.css"]')).not.toBe(null)
  })

  it("extracts skeleton data-route links including item templates and preloads their screens", () => {
    const html = `
      <section class="screen" data-screen="home">
        <!-- <a data-route="commented">ignore</a> -->
        <a data-route="players">Players</a>
        <div data-live="game">
          <template data-item>
            <article>
              <a data-route="game" data-param-id="{id}">Game</a>
              <a data-route='team' data-param-id="{home_id}">Team</a>
              <a data-route="{dynamic}">Ignore placeholder</a>
            </article>
          </template>
        </div>
      </section>
    `
    expect(skeletonRoutes(html)).toEqual(["players", "game", "team"])
    const cfg = {
      routes: [
        route,
        { path: "/players", screen: "players", files: { html: "shell/screens/players.html", css: "shell/screens/players.css" } },
        { path: "/game/:id", screen: "game", files: { html: "shell/screens/game.html", css: "shell/screens/game.css" } },
        { path: "/team/:id", screen: "team", files: { html: "shell/screens/team.html", css: "shell/screens/team.css" } },
      ],
    }
    const { document } = parseHTML('<html><head><base href="/shell/"></head><body></body></html>')
    preloadLinkedScreens(document, "https://reader.test/", cfg, "home", ["home", ...skeletonRoutes(html)])
    // Prefetched, not preloaded: a preload is fetched at the page's own
    // priority and warned about when unused, and golaberto's pages named
    // hundreds of linked screens' files the reader never opened.
    expect(document.querySelectorAll('link[rel="preload"]').length).toBe(0)
    expect([...document.querySelectorAll('link[rel="prefetch"]')].map((link) => link.getAttribute("href"))).toEqual([
      "/shell/screens/players.html", "/shell/screens/players.css",
      "/shell/screens/game.html", "/shell/screens/game.css",
      "/shell/screens/team.html", "/shell/screens/team.css",
    ])
  })

  it("shares hints across linked screens and discovers head changes on the next navigation", () => {
    const { document } = parseHTML('<html><head><base href="/shell/"><link rel="stylesheet" href="shared/common.css"></head><body></body></html>')
    const cfg = { routes: [
      { screen: "one", files: { ...files, html: "shell/one.html", css: "shell/one.css" } },
      { screen: "two", files: { ...files, html: "shell/two.html", css: "shell/two.css" } },
    ] }
    const prefetch = () => preloadLinkedScreens(document, "https://reader.test/", cfg, "home", ["one", "two", "one", "missing"])
    const hints = () => [...document.querySelectorAll('link[rel="prefetch"]')].map(link => link.getAttribute("href"))
    prefetch()
    const first = hints()
    expect(first.length).toBe(7)
    expect(new Set(first).size).toBe(first.length)
    expect(first.includes("/shell/shared/common.css")).toBe(false)
    document.querySelector('link[rel="prefetch"]')!.remove()
    prefetch()
    expect(hints().sort()).toEqual(first.sort())
  })

  it("settles budgeted hint insertion only after preserving every synchronous hint", async () => {
    const cfg = { routes: [{ screen: "next", files }] }
    const make = () => parseHTML('<html><head></head><body></body></html>').document
    const baseline = make()
    const document = make()
    const hints = (doc: Document) => [...doc.querySelectorAll('link')].map(link => link.outerHTML)
    preloadLinkedScreens(baseline, "https://reader.test/", cfg, "home", ["next"])
    let resume!: () => void
    let checks = 0
    let settled = false
    const done = Promise.resolve(preloadLinkedScreens(document, "https://reader.test/", cfg, "home", ["next"], {
      breathe: () => ++checks === 2 ? new Promise<void>(resolve => { resume = resolve }) : undefined,
    })).then(() => { settled = true })
    await Promise.resolve()
    expect(hints(document).length).toBe(1)
    expect(settled).toBe(false)
    resume()
    await done
    expect(hints(document)).toEqual(hints(baseline))
  })

  it("cannot append stale hints after a new navigation fills the head during its yield", async () => {
    const cfg = { routes: [{ screen: "next", files }] }
    const { document } = parseHTML('<html><head></head><body></body></html>')
    let resume!: () => void
    let checks = 0
    let active = true
    const done = preloadLinkedScreens(document, "https://reader.test/", cfg, "home", ["next"], {
      breathe: () => ++checks === 2 ? new Promise<void>(resolve => { resume = resolve }) : undefined,
      active: () => active,
    })
    expect(document.querySelectorAll('link').length).toBe(1)
    active = false
    preloadLinkedScreens(document, "https://reader.test/", cfg, "home", ["next"])
    const hints = [...document.querySelectorAll('link')]
    resume()
    await done
    expect([...document.querySelectorAll('link')]).toEqual(hints)
    expect(new Set(hints.map(link => link.href)).size).toBe(hints.length)
  })
})
