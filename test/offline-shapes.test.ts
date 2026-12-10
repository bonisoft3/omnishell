import { expect, it } from "@test/harness"
import { browserShapeSnapshots } from "../interpreter/revalidation.js"

it("publishes complete acquisitions and removes stale rows even when the replacement is empty", async () => {
  const table = "expense", subject = "A", app = crypto.randomUUID()
  const cfg = { schema: { expense: { durability: "offline" } } }
  const open = (config = "v1") => browserShapeSnapshots(cfg, app, config)!
  const writer = open(), reader = open(), next = open("v2")
  const online = Object.getOwnPropertyDescriptor(navigator, "onLine")
  Object.defineProperty(navigator, "onLine", { value: false, configurable: true })
  try {
    await writer.load(table, subject)
    await writer.applyBatch(table, subject, [{ type: "upsert", key: "1", value: { id: "1" } }], false)
    expect(await reader.load(table, subject)).toEqual({ ready: false, rows: [] })
    await writer.applyBatch(table, subject, [], true)
    expect(await reader.load(table, subject)).toEqual({ ready: true, rows: [{ id: "1" }] })
    expect(await next.load(table, subject)).toEqual({ ready: false, rows: [] })
    await writer.truncate(table, subject)
    expect(await reader.load(table, subject)).toEqual({ ready: true, rows: [{ id: "1" }] })
    await expect(writer.applyBatch(table, subject, [
      { type: "upsert", key: "2", value: { id: "2" } },
      { type: "upsert", key: "3", value: { id: "3", invalid: () => {} } },
    ], true)).rejects.toThrow()
    expect(await reader.load(table, subject)).toEqual({ ready: true, rows: [{ id: "1" }] })
    await writer.load(table, subject)
    await writer.applyBatch(table, subject, [], true)
    expect(await reader.load(table, subject)).toEqual({ ready: true, rows: [] })
    await writer.wipe(subject)
    expect(await reader.load(table, subject)).toEqual({ ready: false, rows: [] })
  } finally {
    if (online) Object.defineProperty(navigator, "onLine", online)
    else Reflect.deleteProperty(navigator, "onLine")
    await Promise.all([writer.close(), reader.close(), next.close()])
  }
})
