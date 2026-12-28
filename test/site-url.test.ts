import { describe, expect, it } from "@test/harness"
import { parseHTML } from "linkedom"
import { renderDocument } from "../interpreter/document.js"
import { screenEnv } from "../interpreter/fragment.js"
import { flagBindings } from "../interpreter/lint.ts"
import { interpretScreen } from "../interpreter/screen.js"

const TEMPLATE = `<section class="screen" data-screen="home">
  <button class="app" type="button" data-copy="{.site.url}/">Copy</button>
  <p data-text="{.site.url}"></p>
  <ul data-live="room" data-order="id.asc">
    <template data-item><li><button type="button" data-copy="{.site.url}/?join={id}">Copy</button></li></template>
  </ul>
</section>`
const ROUTE = { path: "/", screen: "home", nav: { label: "Home", strip: false }, files: { html: "home.html", css: "home.css", handlers: [] } }
const ENTRY = `<!doctype html><html><head><title>rooms</title></head><body><main id="app"></main><script type="module" src="./boot.js"></script></body></html>`

const store = {
  query: () => Promise.resolve([{ id: "r1" }]),
  subscribe: () => () => {},
}
const serve = () => {
  globalThis.fetch = ((url: unknown) => Promise.resolve(new Response(String(url).endsWith(".html") ? TEMPLATE : ""))) as typeof fetch
}
const said = (root: { querySelector(s: string): Element | null }) => [
  root.querySelector(".app")!.getAttribute("data-copy"),
  root.querySelector("p")!.textContent,
  root.querySelector("li button")!.getAttribute("data-copy"),
]
const at = (site: string) => [`${site}/`, site, `${site}/?join=r1`]

const rendered = async (cfg: Record<string, unknown>) => {
  serve()
  const { html, handle } = await renderDocument({
    entry: ENTRY,
    parse: (text: string) => parseHTML(text).document,
    cfg: { app: "rooms", routes: [ROUTE], tables: ["room"], ...cfg },
    appBase: new URL("https://render.test/"),
    route: ROUTE,
    store,
    messages: {},
    rows: true,
    origin: "https://rooms.test",
    here: "/",
  })
  handle.stop()
  return html
}

describe("{.site.url}", () => {
  it("is the deployment's address in a rendered document, on the screen and in its rows", async () => {
    expect(said(parseHTML(await rendered({})).document)).toEqual(at("https://rooms.test"))
  })

  it("carries the path the app is mounted under", async () => {
    expect(said(parseHTML(await rendered({ prefix: "/keep" })).document)).toEqual(at("https://rooms.test/keep"))
  })

  // A document may be read at an address other than the one it was rendered
  // for, as a preview's is, and a link copied there must lead back to it.
  it("becomes the reader's own address once the shell takes the document over", async () => {
    const { document } = parseHTML(await rendered({}))
    ;(globalThis as unknown as { document: Document }).document = document
    const mount = document.querySelector(".shell-screen[data-served]")!
    const screen = mount.querySelector(".screen")!
    const handle = await interpretScreen(mount, "https://preview.test/", ROUTE, store, {}, screenEnv({ routes: [ROUTE] }, {
      origin: "https://preview.test",
      served: { screen, cas: document.querySelector('meta[name="pronto-cas"]')!.getAttribute("content") },
    }))
    try {
      expect(mount.firstElementChild).toBe(screen)
      expect(said(document)).toEqual(at("https://preview.test"))
    } finally { handle.stop() }
  })

  it("throws where no origin was given, rather than copying a broken link", async () => {
    const { document } = parseHTML(ENTRY)
    ;(globalThis as unknown as { document: Document }).document = document
    serve()
    await expect(interpretScreen(document.getElementById("app"), "https://rooms.test/", ROUTE, store, {}, screenEnv({ routes: [ROUTE] })))
      .rejects.toThrow("{.site.url}")
  })

  // Spelled `{site.url}`, it answered for a row's own embed of that name.
  it("leaves a row's embedded site.url, and an enclosing site's, to the row", async () => {
    const { document } = parseHTML(ENTRY)
    ;(globalThis as unknown as { document: Document }).document = document
    const template = `<section class="screen" data-screen="home">
      <ul data-live="room" data-order="id.asc"><template data-item><li data-copy="{.site.url}" data-text="{site.url}"></li></template></ul>
      <div data-live="site" data-order="id.asc"><template data-item><div>
        <ol data-live="room" data-order="id.asc" data-empty><template data-item><li data-text="{site.url}"></li></template></ol>
      </div></template></div>
    </section>`
    globalThis.fetch = ((url: unknown) => Promise.resolve(new Response(String(url).endsWith(".html") ? template : ""))) as typeof fetch
    const rows = (site: Record<string, unknown>) => ({
      query: (table: string) => Promise.resolve(table === "site" ? [{ id: "s1", url: "https://enclosing.test" }] : [{ id: "r1", ...site }]),
      subscribe: () => () => {},
    })
    const drawn = async (site: Record<string, unknown>) => {
      const mount = document.createElement("div")
      document.body.append(mount)
      const handle = await interpretScreen(mount, "https://rooms.test/", ROUTE, rows(site), {}, screenEnv({ routes: [ROUTE] }, { origin: "https://rooms.test" }))
      try {
        return [mount.querySelector("ul li")?.textContent, mount.querySelector("ul li")?.getAttribute("data-copy"), mount.querySelector("ol li")?.textContent]
      } finally { handle.stop() }
    }
    expect(await drawn({ site: { url: "https://row.test" } })).toEqual(["https://row.test", "https://rooms.test", "https://row.test"])
    expect((await drawn({ $hasPendingWrites: true }))[2]).toBe("https://enclosing.test")
  })

  it("is no feature flag inside a flags region", () => {
    expect(flagBindings('<div data-live="flags"><a title="{.site.url}" data-text="{banner}"></a></div>')).toEqual(["banner"])
  })
})
