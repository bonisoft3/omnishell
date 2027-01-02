/// <reference lib="dom" />
import { ACTING, type Ask, personApp, sessionOf } from "../test/person-fixture.ts"
import { describe, expect, it, type Page, withPage } from "./harness.ts"

// A page drawn with its reader's session (server/person.ts), from the cookie to
// the app's takeover. The fixture's door stands for Caddy; what Caddy lets
// through is plugins/pronto/caddy-person.integration.test.ts.

// The policy every app is served under, as its emitter reads it.
const cue = await new Deno.Command("cue", { args: ["export", ".:terminal", "-e", "#Terminal.surface.contentSecurityPolicy", "--out", "text"], cwd: new URL("../", import.meta.url) }).output()
if (!cue.success) throw new Error(new TextDecoder().decode(cue.stderr))
const policy = new TextDecoder().decode(cue.stdout).trim()

/** Another tab, or the sign-in itself, making `name` the device's account. */
async function signIn(page: Page, origin: string, name: string) {
  await page.request.get(`${origin}/test/signin?who=${name}`)
}

const member = (page: Page) => page.locator(".member").allTextContents()

/** Everything the browser keeps for this origin, as text. */
const kept = (page: Page) => page.evaluate(async () => {
  const out: string[] = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })]
  for (const name of await caches.keys()) {
    const cache = await caches.open(name)
    for (const request of await cache.keys()) out.push(`${name} ${request.url} ${await (await cache.match(request))!.text()}`)
  }
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open(name!)
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    for (const store of db.objectStoreNames) {
      const all = await new Promise((resolve, reject) => {
        const get = db.transaction(store).objectStore(store).getAll()
        get.onsuccess = () => resolve(get.result)
        get.onerror = () => reject(get.error)
      })
      out.push(`${name} ${store} ${JSON.stringify(all)}`)
    }
    db.close()
  }
  return out.join("\n")
})

async function withApp(run: (page: Page, app: App, hooks: Hooks) => Promise<void>, options: Omit<Parameters<typeof personApp>[0] & object, "before" | "door" | "policy"> = {}) {
  const hooks = { before: async (_ask: Ask): Promise<Response | void> => {}, door: async (_req: Request): Promise<Response | void> => {} }
  const app = await personApp({ policy, ...options, before: (ask) => hooks.before(ask), door: (req) => hooks.door(req) })
  try {
    await withPage(async (page) => {
      const refused: string[] = []
      await page.exposeFunction("refusedByPolicy", (what: string) => { refused.push(what) })
      await page.addInitScript(() => addEventListener("securitypolicyviolation", (e) => {
        (globalThis as unknown as { refusedByPolicy(what: string): void }).refusedByPolicy(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`)
      }))
      await run(page, app, hooks)
      expect(refused).toEqual([])
    })
  } finally {
    await app.close()
  }
}

type App = Awaited<ReturnType<typeof personApp>>
type Hooks = { before: (ask: Ask) => Promise<Response | void>; door: (req: Request) => Promise<Response | void> }

/** Opens ana's page with one of the app's modules held at the door, and does
 * `meanwhile` before waiting for it to be asked for. */
async function holdCode(page: Page, app: App, hooks: Hooks, module: string, meanwhile = async () => {}) {
  const code = Promise.withResolvers<void>()
  const asked = Promise.withResolvers<void>()
  const door = hooks.door
  hooks.door = async (req) => {
    if (new URL(req.url).pathname !== `/omnishell/interpreter/${module}`) return door(req)
    asked.resolve()
    await code.promise
  }
  await signIn(page, app.origin, "ana")
  await page.goto(app.origin, { waitUntil: "commit" })
  await meanwhile()
  await asked.promise
  return code
}

/** Another tab signs `name` in. */
async function takeUp(page: Page, app: App, name: string) {
  const other = await page.context().newPage()
  await other.goto(`${app.origin}/shell/shell.css`)
  await signIn(page, app.origin, name)
  await other.evaluate((session) => localStorage.setItem("pronto-token", session), JSON.stringify(sessionOf(name)))
  await other.close()
}

/** Holds bea's reads, so what the page shows while they are out is looked at
 * too: nothing of ana's, in the document or kept, then or after. */
function ofBea(hooks: Hooks) {
  const reads = Promise.withResolvers<void>()
  const asked = Promise.withResolvers<void>()
  const before = hooks.before
  hooks.before = async (ask) => {
    if (ask.who === "bea") {
      asked.resolve()
      await reads.promise
    }
    return before(ask)
  }
  return async (page: Page) => {
    await Promise.race([asked.promise, new Promise((_, reject) => setTimeout(() => reject(new Error("bea's rows were never asked for")), 5000))])
    expect(await page.content()).not.toContain("of ana")
    reads.resolve()
    await page.locator(".duty", { hasText: "duty of bea" }).waitFor({ timeout: 5000 })
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("pronto-token")!).user.id)).toBe("bea")
    expect(await page.content()).not.toContain("of ana")
    expect(await kept(page)).not.toContain("of ana")
  }
}

describe("a page drawn with its reader's session", () => {
  it("shows the rows while the session is still being checked, then starts from them without asking again", () => withApp(async (page, app, hooks) => {
    const check = Promise.withResolvers<void>()
    let exchanges = 0
    // The renderer's exchange is the first; the page's own waits.
    hooks.before = ({ table }) => table === "session" && ++exchanges > 1 ? check.promise : Promise.resolve()
    await signIn(page, app.origin, "ana")
    await page.goto(app.origin, { waitUntil: "commit" })
    await page.locator(".duty").waitFor({ state: "visible" })
    await page.waitForFunction(() => document.readyState !== "loading")
    expect(await member(page)).toEqual(["member of ana"])
    expect(await page.evaluate(() => document.body.dataset.booted !== undefined)).toBe(false)
    const asked = app.asks.length
    expect(asked).toBe(2)
    check.resolve()
    await page.waitForFunction(() => document.body.dataset.booted !== undefined)
    expect(await member(page)).toEqual(["member of ana"])
    expect(app.asks.length).toBe(asked)
    expect(await page.locator("#pronto-reads, [data-drawn-for]").count()).toBe(0)
    // Used once: the same screen opened again asks the door.
    await page.locator('nav a[data-route="other"]').click()
    await page.locator('[data-screen="other"]').waitFor()
    await page.locator('nav a[data-route="home"]').click()
    await page.locator(".member").waitFor()
    await page.waitForFunction(() => performance.getEntriesByType("resource").some((e) => e.name.includes("/crud/member")))
    expect(app.asks.slice(asked).every(({ who }) => who === "ana")).toBe(true)
  }))

  it("gives way to the login when the check refuses the session", () => withApp(async (page, app, hooks) => {
    let exchanges = 0
    hooks.before = async ({ table }) => table === "session" && ++exchanges > 1 ? new Response(null, { status: 401 }) : undefined
    await signIn(page, app.origin, "ana")
    await page.goto(app.origin, { waitUntil: "commit" })
    await page.waitForFunction(() => document.querySelector("#app > form, #app .shell-login, #app [class*=login]") !== null)
    expect(await page.locator("body").innerText()).not.toContain("of ana")
    expect(await page.locator("#pronto-reads").count()).toBe(0)
  }))

  it("leaves no row in what the browser keeps, on the first visit or the next", () => withApp(async (page, app) => {
    await signIn(page, app.origin, "ana")
    await page.goto(app.origin)
    await page.waitForFunction(() => document.body.dataset.booted !== undefined && navigator.serviceWorker.controller !== null)
    await page.waitForFunction(async () => {
      for (const name of await caches.keys()) for (const r of await (await caches.open(name)).keys()) if (new URL(r.url).pathname === "/") return true
      return false
    })
    expect(await kept(page)).not.toContain("of ana")
    await page.reload()
    await page.locator(".member").waitFor()
    await page.waitForFunction(() => document.body.dataset.booted !== undefined)
    expect(await member(page)).toEqual(["member of ana"])
    expect(await kept(page)).not.toContain("of ana")
  }))

  // A worker's fetch of a navigation says `Sec-Fetch-Dest: empty`, which the
  // door does not take for a page being opened.
  it("is the frame alone when a running worker fetches it, and the rows load after", () => withApp(async (page, app) => {
    await signIn(page, app.origin, "ana")
    await page.goto(`${app.origin}/other`)
    await page.waitForFunction(() => document.body.dataset.booted !== undefined && navigator.serviceWorker.controller !== null)
    const answer = await page.goto(app.origin)
    expect(answer!.fromServiceWorker()).toBe(true)
    expect(await answer!.text()).not.toContain("of ana")
    await page.locator(".member", { hasText: "member of ana" }).waitFor()
    expect(await kept(page)).not.toContain("of ana")
  }))

  // The page names the account it was drawn for, and the check that settles on
  // another drops it. Without that, the page booted as bea and answered her
  // reads from ana's carried rows.
  for (const [name, before] of [
    ["drawn whole", undefined],
    ["finished from the frame after its first region", async (page: Page, { table, who }: Ask) => {
      if (table !== "duty" || who !== "ana") return
      await page.locator(".member").waitFor({ state: "attached" })
      return new Response(null, { status: 503 })
    }],
  ] as const) {
    it(`gives way to an account taken up before the app's code listens, when ${name}`, () => withApp(async (page, app, hooks) => {
      if (before) hooks.before = (ask) => before(page, ask)
      const code = await holdCode(page, app, hooks, "signin.js")
      await page.locator(".member").waitFor()
      expect(await page.content()).toContain('data-drawn-for="ana"')
      await takeUp(page, app, "bea")
      const seen = ofBea(hooks)
      code.resolve()
      await seen(page)
    }))
  }

  it("starts from the answers where the renderer's door has a path", () => withApp(async (page, app) => {
    await signIn(page, app.origin, "ana")
    await page.goto(app.origin)
    await page.waitForFunction(() => document.body.dataset.booted !== undefined)
    expect(await member(page)).toEqual(["member of ana"])
    expect(app.asks.map(({ table }) => table).sort()).toEqual(["duty", "member"])
  }, { doorPath: "/v1.0/invoke/caddy/method" }))

  // The connection is lost once the first region is in. Chromium then leaves
  // the document loading for good, so no module runs: no check, no app, and the
  // region stays as it was sent until the reader reloads.
  for (const taken of ["ana", "bea"]) {
    it(`runs no app when the connection is lost after its first region, with ${taken} signed in, and reloads into ${taken}'s`, () => withApp(async (page, app, hooks) => {
      hooks.before = ({ table, who }) => table === "duty" && who === "ana" && !lost ? new Promise(() => {}) : Promise.resolve()
      let lost = false
      const lose = Promise.withResolvers<void>()
      hooks.door = async (req) => {
        const { pathname } = new URL(req.url)
        if (pathname !== "/" || req.headers.get("sec-fetch-dest") !== "document" || lost) return
        const page = (await fetch(`${app.renderer}/`, { headers: { cookie: req.headers.get("cookie")! } })).body!.getReader()
        const text = new TextDecoder()
        let sent = ""
        return new Response(new ReadableStream({
          async pull(out) {
            if (/member of ana[^]*<\/ul>/.test(sent)) {
              await lose.promise
              lost = true
              // Errors the body, which resets the connection under it.
              out.error(new Error("connection lost"))
              await page.cancel()
              return
            }
            const { value, done } = await page.read()
            if (done) throw new Error("the page ended before the connection was lost")
            sent += text.decode(value, { stream: true })
            out.enqueue(value)
          },
        }), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" } })
      }
      const failed = page.waitForEvent("requestfailed", (request) => request.isNavigationRequest())
      await signIn(page, app.origin, "ana")
      await page.goto(app.origin, { waitUntil: "commit" })
      await page.locator(".member").waitFor()
      if (taken === "bea") await takeUp(page, app, "bea")
      lose.resolve()
      expect((await failed).failure()?.errorText).toMatch(/INCOMPLETE|RESET|CLOSED|ABORTED/)
      expect(await page.content()).toContain('data-drawn-for="ana"')
      const asked = app.asks.length
      await page.waitForTimeout(1500)
      expect(await page.evaluate(() => [document.readyState, document.body.dataset.booted !== undefined])).toEqual(["loading", false])
      expect(await member(page)).toEqual(["member of ana"])
      expect(app.asks.length).toBe(asked)
      await page.reload()
      await page.locator(".duty", { hasText: `duty of ${taken}` }).waitFor({ timeout: 5000 })
      await page.waitForFunction(() => document.body.dataset.booted !== undefined)
      expect(await member(page)).toEqual([`member of ${taken}`])
      if (taken === "bea") expect(await page.content()).not.toContain("of ana")
    }))
  }

  it("gives way to an account taken up between the check and the shell", () => withApp(async (page, app, hooks) => {
    const code = await holdCode(page, app, hooks, "shell.js")
    await page.waitForFunction(() => document.querySelector("script[data-pronto-boot]") === null)
    expect(await member(page)).toEqual(["member of ana"])
    await takeUp(page, app, "bea")
    const seen = ofBea(hooks)
    code.resolve()
    await seen(page)
  }))

  it("gives way to an account taken up once the shell listens", () => withApp(async (page, app, hooks) => {
    await page.addInitScript(() => {
      const listen = globalThis.addEventListener
      globalThis.addEventListener = function (this: unknown, type: string, ...rest: unknown[]) {
        if (type === "storage") document.documentElement.dataset.listening = ""
        return Reflect.apply(listen, this, [type, ...rest])
      } as typeof listen
    })
    const code = await holdCode(page, app, hooks, "data-sync.js")
    await page.waitForFunction(() => document.documentElement.dataset.listening !== undefined)
    expect(await member(page)).toEqual(["member of ana"])
    const seen = ofBea(hooks)
    await takeUp(page, app, "bea")
    code.resolve()
    await seen(page)
  }))
})

const state = (page: Page) => page.locator('[data-screen="home"]').getAttribute("data-state")
const booted = (page: Page) => page.waitForFunction(() => document.body.dataset.booted !== undefined)
const sees = async (page: Page) => [await state(page), await page.locator(".skeleton").isVisible(), await page.locator(".member").isVisible()]
const writes = (app: App) => app.asks.filter(({ method }) => method !== "GET").map(({ method, table, who }) => `${method} ${table} ${who}`)

// The frame says the screen is loading, in a tag sent before anyone's rows are
// known, and a screen that hides its lists while it loads kept them hidden under
// the skeleton until the app ran.
describe("a screen that hides its lists while it loads, before the app runs", () => {
  it("shows the rows once every region is in, and no sooner", () => withApp(async (page, app, hooks) => {
    const duty = Promise.withResolvers<void>()
    hooks.before = ({ table }) => table === "duty" ? duty.promise : Promise.resolve()
    const code = await holdCode(page, app, hooks, "signin.js", async () => {
      await page.locator(".member").waitFor({ state: "attached" })
      // A list still on its way would read as an empty one.
      expect(await sees(page)).toEqual(["loading", true, false])
      duty.resolve()
    })
    await page.locator(".duty").waitFor({ timeout: 2000 })
    expect(await sees(page)).toEqual(["populated", false, true])
    code.resolve()
    await booted(page)
    expect(await sees(page)).toEqual(["populated", false, true])
    expect(app.asks.length).toBe(2)
  }, { files: ACTING }))

  it("says so when there is nothing to show", () => withApp(async (page, app, hooks) => {
    hooks.before = async ({ table }) => table === "session" ? undefined : Response.json([])
    const code = await holdCode(page, app, hooks, "signin.js")
    await page.locator(".none").waitFor({ timeout: 2000 })
    expect(await sees(page)).toEqual(["empty", false, false])
    code.resolve()
    await booted(page)
    expect(await state(page)).toBe("empty")
  }, { files: ACTING }))

  for (const [name, duty] of [
    ["a read failed", async () => new Response(null, { status: 503 })],
    ["the time limit passed", () => new Promise<Response>(() => {})],
  ] as const) {
    it(`stays loading when ${name}, and the app says the rest`, () => withApp(async (page, app, hooks) => {
      let drawing = true
      hooks.before = async ({ table }) => table !== "duty" ? undefined : drawing ? await duty() : new Response(null, { status: 503 })
      const code = await holdCode(page, app, hooks, "signin.js")
      await page.waitForFunction(() => document.readyState !== "loading")
      expect(await sees(page)).toEqual(["loading", true, false])
      drawing = false
      code.resolve()
      await page.locator('[data-screen="home"][data-state="network-error"]').waitFor({ timeout: 5000 })
    }, { files: ACTING, limitMs: 600 }))
  }

  it("shows nothing of the last account after another is taken up, and answers none of its taps", () => withApp(async (page, app, hooks) => {
    const code = await holdCode(page, app, hooks, "signin.js")
    await page.locator(".member").waitFor({ timeout: 2000 })
    expect(await state(page)).toBe("populated")
    await page.locator(".member .done").click()
    await takeUp(page, app, "bea")
    const seen = ofBea(hooks)
    code.resolve()
    await seen(page)
    await booted(page)
    expect(writes(app)).toEqual([])
  }, { files: ACTING }))
})

// The listener was a file of its own, asked for from the head: on a slow phone
// the rows were on screen half a second before it came, and a tap in between
// was lost, or sent a form as a navigation. Here no such file ever comes.
describe("what a reader does before the app runs", () => {
  const shown = { ...ACTING, "shell/screens/home.css": "" }
  const alone = (hooks: Hooks) => {
    hooks.door = (req) => new URL(req.url).pathname.endsWith("/early-gestures.js") ? new Promise(() => {}) : Promise.resolve()
  }

  it("answers a tap once, made while the page is still arriving", () => withApp(async (page, app, hooks) => {
    const duty = Promise.withResolvers<void>()
    hooks.before = ({ table }) => table === "duty" ? duty.promise : Promise.resolve()
    alone(hooks)
    const code = await holdCode(page, app, hooks, "signin.js", async () => {
      await page.locator(".member .done").click()
      expect(await page.evaluate(() => document.readyState)).toBe("loading")
      duty.resolve()
    })
    expect(writes(app)).toEqual([])
    code.resolve()
    await booted(page)
    await page.waitForTimeout(500)
    expect(writes(app)).toEqual(["PATCH member ana"])
  }, { files: shown }))

  it("keeps the page when a form is submitted early, and sends it once", () => withApp(async (page, app, hooks) => {
    alone(hooks)
    const code = await holdCode(page, app, hooks, "signin.js")
    await page.locator("input[name=note]").fill("Dishes")
    await page.locator(".member form button").click()
    await page.waitForTimeout(300)
    expect(page.url()).toBe(`${app.origin}/`)
    expect(writes(app)).toEqual([])
    // A form that declares its write takes nothing until it is ready.
    expect(await page.locator("form[data-action]").getAttribute("inert")).toBe("")
    code.resolve()
    await booted(page)
    await page.waitForTimeout(500)
    expect(writes(app)).toEqual(["PATCH member ana"])
    await page.locator("form[data-action] input").fill("Dishes")
    await page.locator("form[data-action] button").click()
    await page.waitForTimeout(500)
    expect(writes(app)).toEqual(["PATCH member ana", "POST duty ana"])
    expect(page.url()).toBe(`${app.origin}/`)
  }, { files: shown }))
})
