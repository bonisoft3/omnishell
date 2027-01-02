import { describe, expect, it } from "@test/harness"
import { parseHTML } from "linkedom"
import { renderDocuments } from "../render-documents.ts"
import { templateHash } from "../interpreter/screen.js"

// A document rendered before any request: the screen the shell draws first,
// with the head it would write, and nothing that claims to know rows it has
// not seen. truco is the app because its rules are prerendered and slugged in
// five languages.
const APP = new URL("../../../apps/truco/", import.meta.url)
// What stands for the origin where the documents are served: the door spells
// the deployment's there (pronto's Caddyfile).
const ORIGIN = "{{$o}}"
const rendered = await renderDocuments(APP, ORIGIN)
const doc = (address: string) => {
  const html = rendered.get(address)
  if (html === undefined) throw new Error(`no document at ${address}: ${[...rendered.keys()]}`)
  return parseHTML(html).document
}

// A copy of the app's shell and messages, which a test changes and renders.
const withCopy = async (change: (app: string) => Promise<void>, use: (app: URL) => Promise<void>) => {
  const app = await Deno.makeTempDir()
  try {
    const copy = async (rel: string) => {
      for await (const e of Deno.readDir(new URL(rel, APP))) {
        const path = `${rel}${e.name}`
        if (e.isDirectory) {
          await Deno.mkdir(`${app}/${path}`, { recursive: true })
          await copy(`${path}/`)
        } else await Deno.copyFile(new URL(path, APP), `${app}/${path}`)
      }
    }
    for (const dir of ["shell/", "messages/", ".pronto/shell/"]) {
      try {
        await Deno.stat(new URL(dir, APP))
      } catch (e) {
        if (e instanceof Deno.errors.NotFound) continue
        throw e
      }
      await Deno.mkdir(`${app}/${dir}`, { recursive: true })
      await copy(dir)
    }
    await change(app)
    await use(new URL(`file://${app}/`))
  } finally {
    await Deno.remove(app, { recursive: true })
  }
}

describe("a prerendered document", () => {
  it("is written at every prerendered address in every locale", () => {
    for (const address of ["/regras", "/ar/reglas", "/uy/reglas", "/py/reglas", "/ca/regles"]) {
      expect(rendered.has(address)).toBe(true)
    }
    // A :param route has no address before a row names one.
    expect([...rendered.keys()].some((a) => a.includes(":"))).toBe(false)
  })

  it("prerenders the entry home and its original localized addresses", async () => {
    await withCopy(async app => {
      const entry = `${app}/shell/index.html`
      await Deno.writeTextFile(entry, (await Deno.readTextFile(entry)).replace("<html", '<html data-home="regras"'))
    }, async app => {
      const docs = await renderDocuments(app, ORIGIN)
      for (const address of ["/", "/ca", "/regras", "/ca/regles"]) {
        const { document } = parseHTML(docs.get(address)!)
        expect(document.querySelector("#app [data-screen]")?.getAttribute("data-screen")).toBe("regras")
        expect(document.documentElement.getAttribute("data-home")).toBe("regras")
      }
    })
  })

  it("omits the displaced static root when the entry home is dynamic", async () => {
    const app = await Deno.makeTempDir()
    try {
      await Deno.mkdir(`${app}/shell`)
      await Deno.writeTextFile(`${app}/shell/index.html`, '<html data-home="live"></html>')
      await Deno.writeTextFile(`${app}/shell/shell.json`, JSON.stringify({ routes: [
        { path: "/", screen: "old", prerender: true },
        { path: "/live", screen: "live" },
      ] }))
      expect((await renderDocuments(new URL(`file://${app}/`), ORIGIN)).size).toBe(0)
    } finally {
      await Deno.remove(app, { recursive: true })
    }
  })

  for (const [address, lang, title] of [["/regras", "pt-BR", "Como se joga — truco"], ["/ca/regles", "ca-ES", "Com es juga — truco"]]) {
    it(`says what it is in its own language at ${address}`, () => {
      const d = doc(address)
      expect(d.documentElement.getAttribute("lang")).toBe(lang)
      expect(d.querySelector("title")?.textContent).toBe(title)
    })

    it(`names itself and its other languages absolutely at ${address}`, () => {
      const d = doc(address)
      const href = (selector: string) => d.querySelector(selector)?.getAttribute("href")
      expect(href('link[rel="canonical"]')).toBe(`${ORIGIN}${address}`)
      expect(href('link[hreflang="ca-ES"]')).toBe(`${ORIGIN}/ca/regles`)
      expect(href('link[hreflang="pt-BR"]')).toBe(`${ORIGIN}/regras`)
      expect(href('link[hreflang="x-default"]')).toBe(`${ORIGIN}/regras`)
      expect(d.querySelectorAll("link[hreflang]").length).toBe(6)
    })

    it(`names the template it was rendered from at ${address}`, async () => {
      const template = await Deno.readTextFile(new URL("shell/screens/regras.html", APP))
      expect(doc(address).querySelector('meta[name="pronto-cas"]')?.getAttribute("content")).toBe(templateHash(template))
    })

    it(`is the screen before its first read lands at ${address}`, () => {
      const d = doc(address)
      const screens = d.querySelectorAll("#app > .shell-screen > section.screen[data-screen]")
      expect(screens.length).toBe(1)
      expect(screens[0].getAttribute("data-state")).toBe("loading")
      expect(screens[0].getAttribute("data-screen")).toBe("regras")
      // No empty note: the build cannot know a region has no row, and saying
      // so under rows about to arrive is a claim and a layout shift.
      expect(d.querySelectorAll("[data-live] > .empty").length).toBe(0)
      expect(d.querySelector("[data-storybook]")).toBe(null)
    })

    it(`carries its stylesheet once, under the id the shell looks for, at ${address}`, () => {
      const d = doc(address)
      expect(d.querySelectorAll("style").length).toBe(1)
      expect(d.querySelectorAll("style#screen-css-regras").length).toBe(1)
    })

    it(`draws the strip a guest sees at ${address}`, () => {
      // truco puts no route on its strip but declares auth and Google, so Sign
      // in is drawn from the first paint onto a panel holding Google; the
      // device's way in, which only the browser can say it asks alone, is
      // drawn hidden, and the boot shows it where it can.
      const strip = doc(address).querySelectorAll("body > nav")
      expect(strip.length).toBe(1)
      expect(strip[0].querySelector(".shell-me > .shell-signin:not([hidden])")).not.toBe(null)
      expect(strip[0].querySelector('.shell-signin-panel[hidden] .shell-provider[data-provider="google"]')).not.toBe(null)
      expect(strip[0].querySelector('.shell-signin-panel[hidden] .shell-passkey[data-auth-action="accounts"][hidden]')).not.toBe(null)
    })

    it(`boots only after it has painted, at ${address}`, () => {
      const d = doc(address)
      // Every module the entry would preload is asked for by the loader, after
      // the first contentful paint, and nothing the shell boots from is
      // fetched ahead of it.
      expect(d.querySelectorAll('link[rel="modulepreload"], link[rel="preload"]').length).toBe(0)
      // But for the one script that holds what a reader does until the shell
      // arrives, inline and waiting for no stylesheet.
      const early = d.querySelector("script:not([src])")
      expect(early?.textContent).toContain("__prontoEarlyGestures")
      expect(d.querySelector('script:not([src]) ~ link[rel="stylesheet"]')).not.toBe(null)
      expect(d.querySelector('link[rel="stylesheet"] ~ script:not([src]):not([type])')).toBe(null)
      const scripts = [...d.querySelectorAll("script")].filter((s) => s.getAttribute("type") !== "speculationrules" && s !== early)
      expect(scripts.length).toBe(1)
      expect(scripts[0].getAttribute("src")).toBe("/omnishell/interpreter/deferred-boot.js")
      expect(scripts[0].getAttribute("data-pronto-boot")).toBe("./boot.js")
      expect(scripts[0].getAttribute("data-pronto-preloads")).toContain("/omnishell/interpreter/vendor/mecha-client.js")
    })
  }

  it("leaves a list without a default row loading behind required sign-in", async () => {
    await withCopy(async (app) => {
      const screen = `${app}/shell/screens/regras.html`
      await Deno.writeTextFile(screen, '<section class="screen" data-screen="regras"><h1>Rules</h1><div data-live="match"><template data-item><p data-text="{id}"></p></template><p data-empty>None yet</p></div></section>')
      const index = `${app}/.pronto/shell/index.json`
      const cfg = JSON.parse(await Deno.readTextFile(index))
      cfg.auth = { required: true, service: "/auth" }
      await Deno.writeTextFile(index, JSON.stringify(cfg))
    }, async (app) => {
      const docs = await renderDocuments(app, ORIGIN)
      for (const address of ["/regras", "/ca/regles"]) {
        const d = parseHTML(docs.get(address)!).document
        expect(d.querySelector("[data-served] [data-state=loading] h1")?.textContent).toBe("Rules")
        expect(d.querySelector("[data-id], [data-empty]")).toBe(null)
        expect(d.querySelector("#pronto-gate")?.textContent).toContain("display: none")
        expect(d.querySelector("script[data-pronto-gate]")?.hasAttribute("async")).toBe(false)
        expect(d.querySelector('meta[name=robots]')?.getAttribute("content")).toBe("noindex")
      }
    })
  })

  it("says the page, not the app, on the social card an entry carries", async () => {
    // An entry's og:url left standing beside the page's own named the app's
    // root, or carried two og:url a scraper picks between. pronto's card
    // names a local image from the root, since the origin is the
    // deployment's, which a scraper cannot resolve against.
    const card = [
      '<meta property="og:type" content="article">',
      '<meta property="og:title" content="truco">',
      '<meta property="og:description" content="o jogo">',
      '<meta property="og:url" content="https://truco.example">',
      '<meta property="og:image" content="/card.png">',
      '<meta name="twitter:card" content="summary">',
      '<meta name="twitter:title" content="truco">',
      '<meta name="twitter:image" content="https://cdn.example/card.png">',
    ].join("\n")
    await withCopy(async (app) => {
      const entry = `${app}/shell/index.html`
      // In place of the card the app carries: beside it, a title would be said twice.
      const bare = (await Deno.readTextFile(entry)).replace(/^<meta (property="og:|name="twitter:)[^\n]*\n/gm, "")
      await Deno.writeTextFile(entry, bare.replace('<link rel="icon" href="data:,">', `<link rel="icon" href="data:,">\n${card}`))
    }, async (app) => {
      const d = parseHTML((await renderDocuments(app, ORIGIN)).get("/ca/regles")!).document
      const content = (selector: string) => [...d.querySelectorAll(selector)].map((m) => m.getAttribute("content"))
      expect(content('meta[property="og:url"]')).toEqual([`${ORIGIN}/ca/regles`])
      expect(content('meta[property="og:title"]')).toEqual(["Com es juga — truco"])
      expect(content('meta[name="twitter:title"]')).toEqual(["Com es juga — truco"])
      expect(content('meta[property="og:type"]')).toEqual(["article"])
      expect(content('meta[property="og:description"]')).toEqual(["o jogo"])
      expect(content('meta[property="og:image"]')).toEqual([`${ORIGIN}/card.png`])
      expect(content('meta[name="twitter:image"]')).toEqual(["https://cdn.example/card.png"])
      expect(d.querySelectorAll('link[rel="canonical"]').length).toBe(1)
    })
  })

  // meta.name is the app's identifier (a Worker's, a slot's); meta.title,
  // emitted only where it differs, is what a reader sees after the dash.
  it("ends its title in the app's display name when the shell carries one", async () => {
    await withCopy(async (app) => {
      const splitIndex = `${app}/.pronto/shell/index.json`
      const legacy = `${app}/shell/shell.json`
      const shell = await Deno.stat(splitIndex).then(() => splitIndex, () => legacy)
      await Deno.writeTextFile(shell, JSON.stringify({ ...JSON.parse(await Deno.readTextFile(shell)), title: "Truco" }))
    }, async (app) => {
      const d = parseHTML((await renderDocuments(app, ORIGIN)).get("/ca/regles")!).document
      expect(d.querySelector("title")?.textContent).toBe("Com es juga — Truco")
      expect(d.querySelector('meta[property="og:title"]')?.getAttribute("content")).toBe("Com es juga — Truco")
    })
  })

  it("keeps rendered forms inactive until the browser wires them", async () => {
    await withCopy(async (app) => {
      const file = `${app}/shell/screens/regras.html`
      const html = await Deno.readTextFile(file)
      await Deno.writeTextFile(file, html.replace("</section>", '<form id="ready-later" data-action="create" data-entity="note"><input name="title"><button>Save</button></form></section>'))
    }, async (app) => {
      const d = parseHTML((await renderDocuments(app, ORIGIN)).get("/regras")!).document
      const form = d.getElementById("ready-later")!
      expect(form.hasAttribute("inert")).toBe(true)
      expect(form.getAttribute("aria-busy")).toBe("true")
      expect(form.hasAttribute("data-form-pending")).toBe(true)
    })
  })

  it("is the same bytes every time it is rendered", async () => {
    // A compiler commits these and checks them for drift.
    const again = await renderDocuments(APP, ORIGIN)
    for (const [address, html] of rendered) expect(again.get(address)).toBe(html)
  })
})
