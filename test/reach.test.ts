import { describe, expect, it } from "@test/harness"
import { createStore, reachOf } from "../interpreter/data-sync.js"
import { FIXTURE_CARRIERS } from "../interpreter/fixture-types.js"

type Row = Record<string, unknown>

const members = { table: "member", user: "user_id", group: "group_id" }
const access: Record<string, Row> = {
  company: { scope: "private", owner: "owner_id", groups: [{ group: "everyone", of: "id", members }] },
  advance: {
    scope: "private",
    owner: "owner_id",
    shared: { via: "advance_grant", on: "advance_id", user: "user_id", group: "group_id", members },
    groups: [
      { group: "approvers", of: "company_id", column: "group_approvers", members },
      { group: "managers", of: "company_id", members },
    ],
  },
  note: { scope: "private", owner: "owner_id", shared: { via: "note_grant", on: "note_id", user: "user_id" } },
  item: { scope: "folder", parent: "advance", on: "advance_id" },
  member: { scope: "group", user: "user_id" },
  audit: { scope: "internal" },
  rate: { scope: "public" },
}

/** The rule a row at a time, reading what the reader holds again for each. */
function rowByRow(tables: Record<string, Row[]>, uid: string | null) {
  const visible = (table: string, row: Row): boolean => {
    // deno-lint-ignore no-explicit-any
    const a = access[table] as any
    if (!a) return true
    if (row.$hasPendingWrites === true) return true
    if (a.scope === "public") return true
    if (a.scope === "internal") return false
    if (uid == null && a.scope !== "folder") return false
    if (a.scope === "group") return row[a.user] === uid
    if (a.scope === "private") {
      if (row[a.owner] === uid) return true
      if (a.shared) {
        const via = tables[a.shared.via]
        if (via !== undefined && via.some((s) => s[a.shared.on] === row.id && s[a.shared.user] === uid)) return true
        if (a.shared.group !== undefined && via !== undefined) {
          const mine = new Set((tables[a.shared.members.table] ?? []).filter((m) => m[a.shared.members.user] === uid).map((m) => m[a.shared.members.group]))
          if (via.some((s) => s[a.shared.on] === row.id && s[a.shared.group] != null && mine.has(s[a.shared.group]))) return true
        }
      }
      for (const g of a.groups ?? []) {
        if (row[g.of] == null) continue
        const group = (g.column !== undefined ? row[g.column] : undefined) ?? `${row[g.of]}:${g.group}`
        if ((tables[g.members.table] ?? []).some((m) => m[g.members.group] === group && m[g.members.user] === uid)) return true
      }
      return false
    }
    const p = (tables[a.parent] ?? []).find((r) => r.id === row[a.on])
    return p !== undefined && visible(a.parent, p)
  }
  return visible
}

function resolvedOnce(tables: Record<string, Row[]>, uid: string | null) {
  const read: string[] = []
  const reach = reachOf(access, uid, {
    rows: (t: string) => (read.push(t), tables[t]),
    row: (t: string, key: unknown) => tables[t]?.find((r) => r.id === key),
    keyOf: () => "id",
    visible: (t: string, row: Row): boolean => reach(t)(row),
  })
  return { visible: (table: string, row: Row): boolean => reach(table)(row), read }
}

/** A deterministic stream of small integers. */
function dice(seed: number) {
  let s = seed >>> 0
  return (n: number) => {
    // 32-bit throughout: a product past 2^53 keeps no low bits to draw from.
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return (s >>> 8) % n
  }
}

function world(seed: number): Record<string, Row[]> {
  const d = dice(seed)
  const pick = <T>(of: T[]) => of[d(of.length)]
  const users = ["u1", "u2", "u3"]
  const companies = ["c1", "c2", null]
  const groups = ["c1:approvers", "c2:approvers", "c1:managers", "c2:managers", "c1:everyone", "team"]
  const advance = Array.from({ length: 30 }, (_, i) => ({
    id: `a${i}`,
    owner_id: pick(users),
    company_id: pick(companies),
    group_approvers: pick([...groups, null, undefined]),
    ...(d(15) === 0 ? { $hasPendingWrites: true } : {}),
  }))
  return {
    company: [{ id: "c1", owner_id: pick(users) }, { id: "c2", owner_id: pick(users) }],
    advance,
    advance_grant: Array.from({ length: d(25) }, (_, i) => ({ id: `g${i}`, advance_id: `a${d(34)}`, user_id: pick([...users, null]), group_id: pick([...groups, null]) })),
    note: Array.from({ length: 8 }, (_, i) => ({ id: `n${i}`, owner_id: pick(users) })),
    note_grant: Array.from({ length: d(8) }, (_, i) => ({ id: `ng${i}`, note_id: `n${d(9)}`, user_id: pick(users) })),
    item: Array.from({ length: 40 }, (_, i) => ({ id: `i${i}`, advance_id: `a${d(34)}`, ...(d(20) === 0 ? { $hasPendingWrites: true } : {}) })),
    member: Array.from({ length: d(10) }, (_, i) => ({ id: `m${i}`, user_id: pick(users), group_id: pick(groups) })),
    audit: [{ id: "x1" }, { id: "x2", $hasPendingWrites: true }],
    rate: [{ id: "r1" }],
    plain: [{ id: "p1" }],
  }
}

describe("a reader's reach, resolved once", () => {
  // The rule is the row policies' mirror, and a row this admits that the
  // policy would not is a row shown to a reader who may not see it.
  it("admits the rows the rule admits a row at a time, for every scope and reader", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const tables = world(seed)
      for (const uid of ["u1", "u2", null]) {
        const one = rowByRow(tables, uid)
        const once = resolvedOnce(tables, uid).visible
        for (const [table, rows] of Object.entries(tables)) {
          expect(rows.map((r) => `${r.id}:${once(table, r)}`), `seed ${seed}, ${table}, as ${uid}`).toEqual(rows.map((r) => `${r.id}:${one(table, r)}`))
        }
      }
    }
  })

  it("draws every kind of row it is meant to judge", () => {
    const grants = Array.from({ length: 300 }, (_, i) => world(i + 1).advance_grant).flat()
    expect(new Set(grants.map((g) => g.user_id)).has(null)).toBe(true)
    expect(new Set(grants.map((g) => g.group_id)).has(null)).toBe(true)
  })

  // A grant to a group leaves its user empty, which is not the nobody who is
  // signed out.
  it("gives a signed-out reader no row a grant to a group names", () => {
    const tables = {
      advance: [{ id: "a1", owner_id: "u9", company_id: "c1" }, { id: "a2", owner_id: null, company_id: "c1" }],
      advance_grant: [{ id: "g1", advance_id: "a1", user_id: null, group_id: "team" }, { id: "g2", advance_id: "a2", user_id: undefined, group_id: null }],
      member: [{ id: "m1", user_id: null, group_id: "team" }],
      item: [{ id: "i1", advance_id: "a1" }],
    }
    const { visible } = resolvedOnce(tables, null)
    expect([...tables.advance, ...tables.item].map((r) => visible(r.id === "i1" ? "item" : "advance", r))).toEqual([false, false, false])
  })

  // Regression: a screen of 810 rows read its grants and its membership list
  // a million times before it drew, once or more per row of every read.
  it("reads a table's grants and memberships once however many rows it judges", () => {
    const tables = world(7)
    const { visible, read } = resolvedOnce(tables, "u1")
    for (let i = 0; i < 3; i++) for (const table of ["advance", "item", "company"]) for (const row of tables[table]) visible(table, row)
    expect(read.sort()).toEqual(["advance_grant", "member"])
  })

  it("reads no grant and no membership for rows that are the reader's own", () => {
    const tables = world(7)
    const { visible, read } = resolvedOnce(tables, "u1")
    for (const row of tables.advance.filter((r) => r.owner_id === "u1" || r.$hasPendingWrites === true)) expect(visible("advance", row)).toBe(true)
    expect(read).toEqual([])
  })

  // What one read resolved is that read's: held any longer, the next read
  // would judge another account's rows as the last reader's.
  it("judges the next read as whoever is signed in by then", async () => {
    let uid = "u1"
    const g = globalThis as unknown as { AuthBridge?: unknown }
    const before = g.AuthBridge
    g.AuthBridge = { loadSession: () => ({ token: "t", user: { id: uid } }), saveSession: () => {}, clearSession: () => {} }
    try {
      const store = await createStore("", {
        carriers: FIXTURE_CARRIERS,
        local: { note: "tab" },
        keys: { note: "id" },
        access: { note: { scope: "private", owner: "owner_id" } },
      }) as unknown as { query(t: string, o: null, opts: Row): Promise<Row[]>; answer(t: string, o: null, opts: Row): Row[] | undefined; add(t: string, rows: Row[]): Promise<void> }
      await store.add("note", [{ id: "a", owner_id: "u1" }, { id: "b", owner_id: "u2" }])
      await store.query("note", null, {})
      const ids = () => (store.answer("note", null, {}) ?? []).map((r) => r.id).sort()
      const first = ids()
      uid = "u2"
      expect([first, ids()]).toEqual([["a"], ["b"]])
    } finally {
      g.AuthBridge = before
    }
  })
})
