import { expect } from "@test/harness"
import { parseHTML } from "linkedom"
import { prepareDocument, requiredSession } from "../interpreter/signin.js"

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
        if (url.startsWith("/crud/app_user?")) return Response.json([{ id: "reader" }])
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
      expect(calls.length).toBe(state === "absent" ? 0 : state === "revoked" ? 1 : 3)
    } finally {
      for (const key of Object.keys(globals)) {
        const previous = Reflect.get(saved, key)
        if (previous) Object.defineProperty(globalThis, key, previous)
        else Reflect.deleteProperty(globalThis, key)
      }
    }
  })
}
