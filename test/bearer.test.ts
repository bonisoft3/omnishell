import { describe, expect, it } from "@test/harness"
import { parseHTML } from "linkedom"
import { FIXTURE_CARRIERS } from "../interpreter/fixture-types.js"
import { http } from "../interpreter/data-sync.js"
import { createShell } from "../interpreter/shell.js"

// An app that signs its reader in itself hands the shell the bearer it got:
// the shell carries it in place of the device's session, in memory only, and
// gives it up on the first refusal instead of renewing it or reloading.

const CONFIG_YAML = `
carriers: ${JSON.stringify(FIXTURE_CARRIERS)}
app: bearer
auth:
  service: /auth
i18n:
  default: pt-BR
  locales:
    pt-BR: {path: pt-br}
tables: [app_user]
schema:
  app_user:
    durability: live
    fields:
      - {name: id, type: string}
routes:
  - path: /
    screen: home
    nav: {label: Home, key: nav_home}
    files: {html: shell/screens/home.html, css: shell/screens/home.css, handlers: []}
`

type Seen = { url: string; method: string; authorization: string | null }
type Bearers = { setBearer(token: string, opts?: { base?: string }): Promise<void>; clearBearer(): Promise<void> }

const GUEST = "guest-token"
const APP = "app-token"
const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms))

async function inShell(fn: (t: {
  seen: Seen[]
  answer: { status: number; body: string }
  reloaded: () => boolean
  events: string[]
  omnishell: Bearers
}) => Promise<void>) {
  const global = globalThis as unknown as Record<string, unknown>
  const ambient = ["document", "location", "fetch", "navigation", "addEventListener", "scrollTo"]
    .map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)] as const)
  const seen: Seen[] = []
  const answer = { status: 200, body: "[]" }
  const events: string[] = []
  let reloaded = false
  const listener = (e: Event) => events.push((e as CustomEvent).detail.state)
  try {
    const { document } = parseHTML("<!doctype html><html><head></head><body><div id=shell></div></body></html>")
    global.document = document
    global.window = globalThis
    global.requestAnimationFrame = (fn: () => void) => setTimeout(fn, 0)
    global.scrollTo = () => {}
    Object.defineProperty(globalThis, "scrollY", { get: () => 0, configurable: true })
    global.navigation = { addEventListener: () => {} }
    Object.defineProperty(globalThis, "location", {
      value: { href: "http://localhost:8099/", origin: "http://localhost:8099", pathname: "/", search: "", hash: "", reload: () => { reloaded = true } },
      configurable: true,
    })
    sessionStorage.clear()
    localStorage.clear()
    localStorage.setItem("pronto-token", JSON.stringify({ token: GUEST, user: { id: "g1", guest: true }, refresh_token: "r1" }))
    global.fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input)
      const headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined))
      if (url.endsWith("shell.yaml")) return new Response(CONFIG_YAML)
      if (url.includes("/messages/")) return new Response("{}")
      if (url.endsWith("home.html")) return new Response('<section class="screen" data-screen="home"><h2>home</h2></section>')
      if (url.endsWith(".css")) return new Response("")
      seen.push({ url, method: init.method ?? "GET", authorization: headers.get("authorization") })
      if (url.endsWith("/auth/shape")) return Response.json({ token: "shape-token", where: "true", expires_in: 900 })
      if (url.endsWith("/auth/refresh")) return Response.json({ token: "renewed" })
      if (url.includes("/electric/")) return new Promise(() => {})
      return new Response(answer.body, { status: answer.status })
    }
    globalThis.addEventListener("omnishell:bearer", listener)
    await createShell({ config: "./shell.yaml", mount: document.getElementById("shell")!, hostDomModules: undefined })
    await settle()
    seen.length = 0
    await fn({ seen, answer, reloaded: () => reloaded, events, omnishell: (globalThis as unknown as { omnishell: Bearers }).omnishell })
  } finally {
    globalThis.removeEventListener("omnishell:bearer", listener)
    await (globalThis as unknown as { __prontoStore?: { close(): Promise<void> } }).__prontoStore?.close()
    delete global.omnishell
    for (const [n, d] of ambient) {
      if (d === undefined) delete global[n]
      else Object.defineProperty(globalThis, n, d)
    }
    localStorage.clear()
  }
}

const writes = (seen: Seen[]) => seen.filter((s) => s.method === "POST")

describe("a bearer the app hands over", () => {
  it("is carried by a write, not the guest's token", { sanitizeOps: false, sanitizeResources: false }, async () => {
    await inShell(async ({ seen, omnishell }) => {
      await http("/crud/note", { method: "POST", body: "{}" })
      expect(writes(seen).at(-1)?.authorization).toBe(`Bearer ${GUEST}`)
      await omnishell.setBearer(APP)
      await http("/crud/note", { method: "POST", body: "{}" })
      expect(writes(seen).at(-1)?.authorization).toBe(`Bearer ${APP}`)
    })
  })

  it("is carried by the shape mint of a live read", { sanitizeOps: false, sanitizeResources: false }, async () => {
    await inShell(async ({ seen, omnishell }) => {
      await omnishell.setBearer(APP)
      const store = (globalThis as unknown as { __prontoStore: { subscribe(t: string, f: () => void): () => void } }).__prontoStore
      const stop = store.subscribe("app_user", () => {})
      try {
        for (let i = 0; i < 20 && !seen.some((s) => s.url.endsWith("/auth/shape")); i++) await settle(10)
        expect(seen.find((s) => s.url.endsWith("/auth/shape"))?.authorization).toBe(`Bearer ${APP}`)
      } finally {
        stop()
      }
    })
  })

  it("is refused without a refresh, a reload or forgetting the stored session, and the app hears of it", { sanitizeOps: false, sanitizeResources: false }, async () => {
    await inShell(async ({ seen, answer, reloaded, events, omnishell }) => {
      await omnishell.setBearer(APP)
      answer.status = 401
      answer.body = JSON.stringify({ error: "invalid token" })
      await expect(http("/crud/note", { method: "POST", body: "{}" })).rejects.toThrow("401 POST /crud/note")
      expect(seen.some((s) => s.url.endsWith("/auth/refresh"))).toBe(false)
      expect(reloaded()).toBe(false)
      expect(JSON.parse(localStorage.getItem("pronto-token")!).token).toBe(GUEST)
      expect(events).toEqual(["set", "refused"])
      // The bearer is gone: the next call is the guest's.
      answer.status = 200
      await http("/crud/note", { method: "POST", body: "{}" })
      expect(writes(seen).at(-1)?.authorization).toBe(`Bearer ${GUEST}`)
    })
  })

  it("keeps a row security refusal as the write's own, without dropping the bearer", { sanitizeOps: false, sanitizeResources: false }, async () => {
    await inShell(async ({ answer, reloaded, events, omnishell }) => {
      await omnishell.setBearer(APP)
      answer.status = 401
      answer.body = JSON.stringify({ code: "42501", message: "new row violates row-level security policy" })
      await expect(http("/crud/note", { method: "POST", body: "{}" })).rejects.toThrow("401 POST /crud/note")
      expect(reloaded()).toBe(false)
      expect(events).toEqual(["set"])
      answer.status = 200
      await http("/crud/note", { method: "POST", body: "{}" })
      expect(events).toEqual(["set"])
    })
  })

  it("is given up by clearBearer, which puts the guest's token back", { sanitizeOps: false, sanitizeResources: false }, async () => {
    await inShell(async ({ seen, events, omnishell }) => {
      await omnishell.setBearer(APP)
      await omnishell.clearBearer()
      await http("/crud/note", { method: "POST", body: "{}" })
      expect(writes(seen).at(-1)?.authorization).toBe(`Bearer ${GUEST}`)
      expect(events).toEqual(["set", "cleared"])
      expect(JSON.parse(localStorage.getItem("pronto-token")!).token).toBe(GUEST)
    })
  })

  it("moves the store's calls to the base it was given", { sanitizeOps: false, sanitizeResources: false }, async () => {
    await inShell(async ({ seen, omnishell }) => {
      await omnishell.setBearer(APP, { base: "/x" })
      const store = (globalThis as unknown as { __prontoStore: { subscribe(t: string, f: () => void): () => void } }).__prontoStore
      const stop = store.subscribe("app_user", () => {})
      try {
        for (let i = 0; i < 20 && !seen.some((s) => s.url.includes("/x/electric/")); i++) await settle(10)
        const urls = seen.map((s) => new URL(s.url, "http://localhost:8099").pathname)
        expect(urls).toContain("/x/auth/shape")
        expect(urls.some((u) => u.startsWith("/x/electric/"))).toBe(true)
        expect(urls.every((u) => u.startsWith("/x/"))).toBe(true)
      } finally {
        stop()
      }
      await omnishell.clearBearer()
      const back = (globalThis as unknown as { __prontoStore: { subscribe(t: string, f: () => void): () => void } }).__prontoStore
      seen.length = 0
      const again = back.subscribe("app_user", () => {})
      try {
        for (let i = 0; i < 20 && !seen.some((s) => s.url.endsWith("/auth/shape")); i++) await settle(10)
        expect(seen.some((s) => s.url.includes("/x/"))).toBe(false)
      } finally {
        again()
      }
    })
  })

  it("sends a write under its base", { sanitizeOps: false, sanitizeResources: false }, async () => {
    await inShell(async ({ seen, omnishell }) => {
      await omnishell.setBearer(APP, { base: "/x" })
      const store = (globalThis as unknown as { __prontoStore: { upload(k: string, f: Blob): Promise<unknown> } }).__prontoStore
      await Promise.race([store.upload("k", new Blob(["x"])).catch(() => {}), settle(300)])
      expect(seen.map((s) => s.url)).toContain("/x/blob-claim/k")
      expect(seen.find((s) => s.url === "/x/blob-claim/k")?.authorization).toBe(`Bearer ${APP}`)
    })
  })

  it("is never stored nor handed to the native bridge", { sanitizeOps: false, sanitizeResources: false }, async () => {
    await inShell(async ({ omnishell }) => {
      const saved: unknown[] = []
      ;(globalThis as unknown as Record<string, unknown>).AuthBridge = {
        saveSession: (s: unknown) => saved.push(s),
        clearSession: () => saved.push("cleared"),
      }
      try {
        await omnishell.setBearer(APP)
        await http("/crud/note", { method: "POST", body: "{}" })
        const everything = JSON.stringify([...Object.entries(localStorage), ...Object.entries(sessionStorage), saved])
        expect(everything).not.toContain(APP)
        expect(saved).toEqual([])
      } finally {
        delete (globalThis as unknown as Record<string, unknown>).AuthBridge
      }
    })
  })
})
