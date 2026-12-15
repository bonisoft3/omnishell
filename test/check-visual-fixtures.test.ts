import { describe, expect, it } from "@test/harness"
import { applyFixtures, fillFixture, parseFixtures, type Poster } from "../check-visual.ts"

describe("check-visual fixture writes", () => {
  it("reads the declared writes in order", () => {
    const { writes } = parseFixtures(JSON.stringify({ writes: [{ table: "add_target", row: { id: "{uuid:t}" } }, { table: "scan_request", row: { target_id: "{uuid:t}" } }] }))
    expect(writes.map((w) => w.table)).toEqual(["add_target", "scan_request"])
  })

  it("refuses a file that is not a list of table writes", () => {
    expect(() => parseFixtures("{}")).toThrow(/expected \{"writes"/)
    expect(() => parseFixtures(JSON.stringify({ writes: [{ table: "Drop table", row: {} }] }))).toThrow(/table name/)
    expect(() => parseFixtures(JSON.stringify({ writes: [{ table: "t", row: [1] }] }))).toThrow(/must be an object/)
  })

  it("distinguishes an inherited session from an explicit choice", () => {
    expect(parseFixtures(JSON.stringify({ writes: [] })).session).toBeUndefined()
    expect(parseFixtures(JSON.stringify({ session: "guest", writes: [] })).session).toBe("guest")
    expect(parseFixtures(JSON.stringify({ session: "passkey", writes: [] })).session).toBe("passkey")
    expect(() => parseFixtures(JSON.stringify({ session: "admin", writes: [] }))).toThrow(/"guest" or "passkey"/)
  })

  it("gives one uuid per name, shared across rows, and leaves other values alone", () => {
    let n = 0
    const mint = () => `uuid-${++n}`
    const ids = new Map<string, string>()
    const a = fillFixture({ id: "{uuid:t}", value: "a.invalid", n: 3, nested: ["{uuid:s}"] }, ids, mint)
    const b = fillFixture({ target_id: "{uuid:t}", note: "see {uuid:t}" }, ids, mint)
    expect(a).toEqual({ id: "uuid-1", value: "a.invalid", n: 3, nested: ["uuid-2"] })
    expect(b).toEqual({ target_id: "uuid-1", note: "see {uuid:t}" })
  })

  it("posts every write in order with the names filled, and reports nothing when all are admitted", async () => {
    const posted: [string, Record<string, unknown>][] = []
    const post: Poster = (table, row) => {
      posted.push([table, row])
      return Promise.resolve(undefined)
    }
    const findings = await applyFixtures(parseFixtures(JSON.stringify({ writes: [{ table: "add_target", row: { id: "{uuid:t}" } }, { table: "attestation", row: { target_id: "{uuid:t}" } }] })).writes, post, () => "u1")
    expect(findings).toEqual([])
    expect(posted).toEqual([["add_target", { id: "u1" }], ["attestation", { target_id: "u1" }]])
  })

  it("stops at the first refusal and reports it as critical", async () => {
    const tables: string[] = []
    const post: Poster = (table) => {
      tables.push(table)
      return Promise.resolve(table === "attestation" ? "400 validation attestation.own-target" : undefined)
    }
    const findings = await applyFixtures(parseFixtures(JSON.stringify({ writes: [{ table: "add_target", row: {} }, { table: "attestation", row: {} }, { table: "scan_request", row: {} }] })).writes, post)
    expect(tables).toEqual(["add_target", "attestation"])
    expect(findings.length).toBe(1)
    expect(findings[0].severity).toBe("critical")
    expect(findings[0].message).toContain("writes[1] to attestation was refused (400 validation attestation.own-target)")
  })
})
