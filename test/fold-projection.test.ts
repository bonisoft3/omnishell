// The fold projection's arithmetic: `shown = others + intent`.
//
// A fold sink lags its source by the whole CDC loop, so the terminal resumes
// the fold over rows the sink has not counted. These pin the three branches
// othersFor chooses between, and that the column it answers about is the one
// the pipeline DECLARED — the interpreter is generic, and a literal column
// name here is right for one app and silently undefined for the next.
import { describe, expect, it } from "@test/harness"
import { othersFor, worthOf } from "../interpreter/data-sync.js"
import { types, carriers } from "../interpreter/vendor/mecha-client.js"
import { FIXTURE_TYPES, FIXTURE_CARRIERS } from "../interpreter/fixture-types.js"

// The watermark is a txid: an int64, and 9 is after 10 as text.
const TXID = { name: "txid", type: "int64" as const }
const bound = (types ?? carriers)(FIXTURE_TYPES ?? FIXTURE_CARRIERS)
const compareTxid = (a: unknown, b: unknown) => (bound.compareType ?? bound.compareCarrier)(TXID, a, b)

// realworld's favorite-recount, as emit.cue hands it to the client.
const FOLD = {
  from: "favorite",
  to: "article_stats",
  key: "article_id",
  projects: "favorite_count",
  watermark: "counted_txid",
  retracted: "deleted_at",
  pair: {
    table: "favorite_count",
    counted: "mine_counted",
    total: "total_at_read",
    asOf: "as_of_txid",
  },
}

// The four functions a pipeline's fold module ends in, as a count and as a sum.
const fold = (column: string, of: (row: Record<string, unknown>) => number) => ({
  empty: (article_id: unknown) => ({ article_id, [column]: 0 }),
  step: (acc: Record<string, unknown>, row: Record<string, unknown>) => ({ ...acc, [column]: (acc[column] as number) + of(row) }),
  combine: (a: Record<string, unknown>, b: Record<string, unknown>) => ({ ...a, [column]: (a[column] as number) + (b[column] as number) }),
  result: (acc: Record<string, unknown>) => acc,
})
const live = (row: Record<string, unknown>) => (row.deleted_at == null ? 1 : 0)
const COUNT = fold("favorite_count", live)
const worth = (row: Record<string, unknown>) => worthOf(COUNT, FOLD, row)

const sink = (favorite_count: number, counted_txid: string | null) =>
  ({ article_id: "a1", favorite_count, counted_txid }) as Record<string, unknown>

describe("the fold projection", () => {
  it("trusts the watermark when the sink's read is at or after the reader's version", () => {
    // Two server txids about versions that exist: the total already counts the
    // reader, so subtracting their state is exact and no pair is needed.
    const mine = { article_id: "a1", txid: "40", deleted_at: null, $hasPendingWrites: false }
    expect(othersFor(FOLD, sink(7, "42"), mine, undefined, compareTxid, worth)).toBe(6)
  })

  it("keeps a first favourite from spiking", () => {
    // The regression this branch exists for: the total starts including the
    // reader before their pair arrives, and without the watermark check the
    // reader is added twice and the count reads one too high.
    const mine = { article_id: "a1", txid: "42", deleted_at: null, $hasPendingWrites: false }
    const shown = othersFor(FOLD, sink(1, "42"), mine, undefined, compareTxid, worth) + worth(mine)
    expect(shown).toBe(1)
  })

  it("falls back to the pair when the sink's read predates the reader's change", () => {
    // Older, never wrong: the pair's own read is internally consistent whatever
    // has happened since.
    const mine = { article_id: "a1", txid: "99", deleted_at: null, $hasPendingWrites: false }
    const pair = { article_id: "a1", mine_counted: 1, total_at_read: 5, as_of_txid: 50 }
    expect(othersFor(FOLD, sink(9, "50"), mine, pair, compareTxid, worth)).toBe(4)
  })

  it("counts the whole total when no read has ever counted the reader", () => {
    expect(othersFor(FOLD, sink(3, "10"), undefined, undefined, compareTxid, worth)).toBe(3)
  })

  it("does not trust the watermark for a write the server has not acknowledged", () => {
    // An unsynced row has no server txid to compare, so the watermark branch
    // must not fire — offline, the pair (or the bare total) is the only honest
    // answer.
    const mine = { article_id: "a1", txid: null, deleted_at: null, $hasPendingWrites: true }
    expect(othersFor(FOLD, sink(4, "99"), mine, undefined, compareTxid, worth)).toBe(4)
  })

  it("reads the column the fold declares, not a column named favorite_count", () => {
    // The interpreter is generic: a fold whose column is not favorite_count
    // must project that column, not undefined.
    const other = { ...FOLD, projects: "done_count", pair: { ...FOLD.pair, table: "note_tally" } }
    const row = { article_id: "a1", done_count: 5, favorite_count: 999, counted_txid: 70 }
    const mine = { article_id: "a1", txid: "60", deleted_at: null, $hasPendingWrites: false }
    expect(othersFor(other, row, mine, undefined, compareTxid, (r: Record<string, unknown>) => worthOf(fold("done_count", live), other, r))).toBe(4)
  })

  it("treats a retracted row as no contribution", () => {
    const mine = { article_id: "a1", txid: "40", deleted_at: "2026-09-07T00:00:00.000000Z", $hasPendingWrites: false }
    expect(othersFor(FOLD, sink(7, "42"), mine, undefined, compareTxid, worth)).toBe(7)
  })

  // The projection once counted one per row whatever the fold said, so a
  // sink summing a column showed the reader's row as 1 beside a server total
  // that held its amount.
  it("takes a row's worth from the fold, so a sum projects the amount", () => {
    const sum = { ...FOLD, projects: "pledged", fold: "pipelines/pledge-total.js" }
    const SUM = fold("pledged", (row) => (row.deleted_at == null ? (row.amount as number) : 0))
    const worthSum = (row: Record<string, unknown>) => worthOf(SUM, sum, row)
    const mine = { article_id: "a1", amount: 40, txid: "40", deleted_at: null, $hasPendingWrites: false }
    const row = { article_id: "a1", pledged: 100, counted_txid: "42" }
    expect(othersFor(sum, row, mine, undefined, compareTxid, worthSum) + worthSum({ ...mine, amount: 25 })).toBe(85)
  })

  it("refuses a fold whose projected column is not a number", () => {
    const text = fold("favorite_count", live)
    const broken = { ...text, result: () => ({ favorite_count: "many" }) }
    expect(() => worthOf(broken, { ...FOLD, fold: "pipelines/f.js" }, { article_id: "a1" })).toThrow('fold pipelines/f.js: one favorite row\'s favorite_count is "many", not a number')
  })
})
