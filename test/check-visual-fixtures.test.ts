import { describe, expect, it } from "@test/harness"
import { applyFixtures, fillFixture, fixtureSession, fixtureWrites, type Poster } from "../check-visual.ts"

// A route over rows only their member reads — a private row, which no seed can
// own for a guest minted at lint time — has a fixture only when the battery's
// guest makes one through the app's own requests. visual-fixtures.json names
// them; the battery posts them in order before it resolves :params.
describe("check-visual fixture writes", () => {
  it("reads the declared writes in order", () => {
    const writes = fixtureWrites(JSON.stringify({ writes: [{ table: "add_target", row: { id: "{uuid:t}" } }, { table: "scan_request", row: { target_id: "{uuid:t}" } }] }))
    expect(writes.map((w) => w.table)).toEqual(["add_target", "scan_request"])
  })

  it("refuses a file that is not a list of table writes", () => {
    expect(() => fixtureWrites("{}")).toThrow(/expected \{"writes"/)
    expect(() => fixtureWrites(JSON.stringify({ writes: [{ table: "Drop table", row: {} }] }))).toThrow(/table name/)
    expect(() => fixtureWrites(JSON.stringify({ writes: [{ table: "t", row: [1] }] }))).toThrow(/must be an object/)
  })

  it("signs in as a guest unless the file asks for a passkey member", () => {
    expect(fixtureSession(JSON.stringify({ writes: [] }))).toBe("guest")
    expect(fixtureSession(JSON.stringify({ session: "guest", writes: [] }))).toBe("guest")
    expect(fixtureSession(JSON.stringify({ session: "passkey", writes: [] }))).toBe("passkey")
    expect(() => fixtureSession(JSON.stringify({ session: "admin", writes: [] }))).toThrow(/"guest" or "passkey"/)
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
    const findings = await applyFixtures(fixtureWrites(JSON.stringify({ writes: [{ table: "add_target", row: { id: "{uuid:t}" } }, { table: "attestation", row: { target_id: "{uuid:t}" } }] })), post, () => "u1")
    expect(findings).toEqual([])
    expect(posted).toEqual([["add_target", { id: "u1" }], ["attestation", { target_id: "u1" }]])
  })

  it("stops at the first refusal and reports it as critical", async () => {
    const tables: string[] = []
    const post: Poster = (table) => {
      tables.push(table)
      return Promise.resolve(table === "attestation" ? "400 validation attestation.own-target" : undefined)
    }
    const findings = await applyFixtures(fixtureWrites(JSON.stringify({ writes: [{ table: "add_target", row: {} }, { table: "attestation", row: {} }, { table: "scan_request", row: {} }] })), post)
    expect(tables).toEqual(["add_target", "attestation"])
    expect(findings.length).toBe(1)
    expect(findings[0].severity).toBe("critical")
    expect(findings[0].message).toContain("writes[1] to attestation was refused (400 validation attestation.own-target)")
  })
})
