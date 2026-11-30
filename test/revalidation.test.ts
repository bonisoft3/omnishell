import { describe, expect, it } from "@test/harness"
import { purgeEntries } from "../interpreter/revalidation.js"

async function withWorker(run: (port: () => MessagePort) => Promise<void>) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator")!
  let reply: MessagePort
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {
    serviceWorker: { controller: { postMessage(data: unknown, ports: MessagePort[]) {
      expect(data).toEqual({ type: "pronto:purge-entries" })
      reply = ports[0]
    } } },
  } })
  try { await run(() => reply) }
  finally { reply!?.close(); Object.defineProperty(globalThis, "navigator", descriptor) }
}

describe("entry purge handoff", () => {
  it("does not release the restart while the worker has only received the request", async () => {
    await withWorker(async port => {
      let settled = false
      const purged = purgeEntries().then(() => { settled = true })
      await Promise.resolve()
      expect(settled).toBe(false)
      port().postMessage({ type: "pronto:entries-purged" })
      await purged
      expect(settled).toBe(true)
    })
  })

  it("rejects an unrelated reply instead of permitting the reload", async () => {
    await withWorker(async port => {
      const purged = purgeEntries()
      port().postMessage({ type: "received" })
      await expect(purged).rejects.toThrow("invalid entry-cache purge acknowledgement")
    })
  })
})
