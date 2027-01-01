import { expect } from "@test/harness"
import { parseHTML } from "linkedom"
import { adoptLiveSession, prepareDocument, requiredSession } from "../interpreter/signin.js"

const policy = { service: "/auth", guests: false, entry: { rpc: "role", admit: "employer" } }
const claims = btoa(JSON.stringify({ sub: "reader", role: "app_user", iss: "mecha:stack", acr: "1" }))
const session = { token: `fixture.${claims}.fixture`, user: { id: "reader" } }

for (const state of ["absent", "revoked", "worker", "employer", "failed"]) {
  Deno.test(`private document checks ${state} before revealing and hands the decision to boot`, async () => {
    const { document } = parseHTML('<html><head><style id="pronto-gate"></style></head><body><nav></nav><main id="app"><div data-served></div></main></body></html>')
    const original = document.querySelector("[data-served]")
    const calls: string[] = []
    const data = new Map<string, string>()
    if (state !== "absent") data.set("pronto-token", JSON.stringify(session))
    const globals = {
      document,
      location: new URL("https://example.test/archive"),
      localStorage: {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => data.set(k, v),
        removeItem: (k: string) => data.delete(k),
      },
      sessionStorage: { removeItem() {} },
      fetch(url: string) {
        expect(document.getElementById("pronto-gate")).not.toBe(null)
        calls.push(url)
        if (url === "/auth/session") return state === "revoked" ? new Response(null, { status: 401 }) : Response.json(session)
        if (url === "/crud/rpc/role") return Response.json(state, { status: state === "failed" ? 503 : 200 })
        throw new Error(url)
      },
    }
    const saved = Object.getOwnPropertyDescriptors(globalThis)
    try {
      for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true })
      await prepareDocument(document, policy)
      expect(document.getElementById("pronto-gate")).toBe(null)
      expect(document.querySelector("[data-served]")).toBe(state === "employer" ? original : null)
      expect(document.querySelector("nav") !== null).toBe(state === "employer")
      const boot = requiredSession({ auth: { ...policy, required: true } }, undefined)
      if (state === "failed") await expect(boot).rejects.toThrow("503 POST")
      else expect((await boot).session).toEqual(["absent", "revoked"].includes(state) ? null : session)
      expect(calls.length).toBe(state === "absent" ? 0 : state === "revoked" ? 1 : 2)
    } finally {
      for (const key of Object.keys(globals)) {
        const previous = Reflect.get(saved, key)
        if (previous) Object.defineProperty(globalThis, key, previous)
        else Reflect.deleteProperty(globalThis, key)
      }
    }
  })
}

// Each of these is a round trip a reader waits out before any row is asked for.
for (const [name, held, hinted, answers, calls, alive] of [
  ["an issued session is not asked about again", { ...session, user: { id: "reader", guest: true } }, true, [{ id: "reader" }], ["/auth/session"], true],
  ["an account's live session is asked about once", session, true, [{ id: "reader" }], ["/crud/app_user"], true],
  ["a session with no cookie is still asked about", session, false, [{ id: "reader" }], ["/crud/app_user"], true],
  ["an account gone is still found gone", session, false, [], ["/crud/app_user"], false],
] as const) {
  Deno.test(`adopting a device session: ${name}`, async () => {
    const asked: string[] = []
    const data = new Map([["pronto-token", JSON.stringify(held)]])
    const globals = {
      document: { cookie: hinted ? "mecha_session_hint=1" : "" },
      location: new URL("https://example.test/"),
      localStorage: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v), removeItem: (k: string) => data.delete(k) },
      sessionStorage: { removeItem() {} },
      fetch(url: string) {
        asked.push(url.split("?")[0])
        return url === "/auth/session" ? Response.json(held) : Response.json(answers)
      },
    }
    const saved = Object.getOwnPropertyDescriptors(globalThis)
    try {
      for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true })
      const device = await adoptLiveSession({ auth: { service: "/auth" } }, undefined)
      expect(await device.alive(data.get("pronto-token")!)).toBe(alive)
      expect(asked).toEqual([...calls])
      const other = JSON.stringify({ ...session, user: { id: "reader", handle: "another-tab" } })
      await device.alive(other)
      expect(asked.length).toBe(calls.length + 1)
    } finally {
      for (const key of Object.keys(globals)) {
        const previous = Reflect.get(saved, key)
        if (previous) Object.defineProperty(globalThis, key, previous)
        else Reflect.deleteProperty(globalThis, key)
      }
    }
  })
}
