// The fold projection's arithmetic: `shown = others + intent`.
//
// A fold sink lags its source by the whole CDC loop, so the terminal resumes
// the fold over rows the sink has not counted. These pin which read othersFor
// takes `others` from, and that the column it answers about is the one the
// pipeline DECLARED — the interpreter is generic, and a literal column name
// here is right for one app and silently undefined for the next.
import { describe, expect, it } from "@test/harness"
import { othersFor, worthOf } from "../interpreter/data-sync.js"
import { types, carriers } from "../interpreter/vendor/mecha-client.js"
import { FIXTURE_TYPES, FIXTURE_CARRIERS } from "../interpreter/fixture-types.js"

// Txids are int64: "9" and 9 are the same version, and 9 is after 10 as text.
const TXID = { name: "txid", type: "int64" as const }
const bound = (types ?? carriers)(FIXTURE_TYPES ?? FIXTURE_CARRIERS)
const compareTxid = (a: unknown, b: unknown) => (bound.compareType ?? bound.compareCarrier)(TXID, a, b)

// realworld's favorite-recount, as emit.cue hands it to the client.
const FOLD = {
  fold: "pipelines/favorite-recount.js",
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
  evidence: { column: "others_at_write", worth: "(deleted_at IS NULL)::int" },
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
const acked = (txid: string, others_at_write: number | null, deleted_at: string | null = null) =>
  ({ article_id: "a1", txid, deleted_at, others_at_write, $hasPendingWrites: false })

describe("the fold projection", () => {
  it("takes others from the write's own read, never from the public total", () => {
    // The sink says 7 as of txid 42; the row's write saw 5 others. Which read
    // counted the reader is not decidable from 7, 42 and 40, so the row's
    // receipt stands until a pair describes this version.
    expect(othersFor(FOLD, sink(7, "42"), acked("40", 5), undefined, compareTxid)).toBe(5)
  })

  it("keeps a first favourite from spiking", () => {
    // The total starts including the reader before any pair arrives. The
    // write's read saw nobody, so shown is 0 + 1 whatever the total says.
    const shown = othersFor(FOLD, sink(1, "42"), acked("42", 0), undefined, compareTxid) + worth(acked("42", 0))
    expect(shown).toBe(1)
  })

  it("is exact under reversed commit order", () => {
    // hunt:favorite's capture: a second reader's higher txid committed and was
    // counted first, so the sink's mark covers the reader's lower txid while
    // its read never saw them. A comparator on the mark subtracted the reader
    // from a total that never held them and showed one of two.
    const mine = acked("101", 0)
    const stale = sink(1, "102"), fresh = sink(2, "102")
    expect(othersFor(FOLD, stale, mine, undefined, compareTxid) + worth(mine)).toBe(1)
    expect(othersFor(FOLD, fresh, mine, undefined, compareTxid) + worth(mine)).toBe(1)
    const pair = { article_id: "a1", mine_counted: 1, total_at_read: 2, as_of_txid: "101" }
    expect(othersFor(FOLD, fresh, mine, pair, compareTxid) + worth(mine)).toBe(2)
  })

  it("prefers the pair once its read has seen this version of the row", () => {
    // The pair's read saw txid 99, so it is later than the write that stamped
    // the row, and carries what others did since.
    const pair = { article_id: "a1", mine_counted: 1, total_at_read: 5, as_of_txid: 99 }
    expect(othersFor(FOLD, sink(9, "99"), acked("99", 2), pair, compareTxid)).toBe(4)
  })

  it("ignores a pair about an older version of the row", () => {
    // The pair describes txid 50; the row is at 99 and its own read is newer.
    const pair = { article_id: "a1", mine_counted: 1, total_at_read: 5, as_of_txid: 50 }
    expect(othersFor(FOLD, sink(9, "99"), acked("99", 6), pair, compareTxid)).toBe(6)
  })

  it("counts the whole total when the reader has no row", () => {
    expect(othersFor(FOLD, sink(3, "10"), undefined, undefined, compareTxid)).toBe(3)
  })

  it("holds the last acknowledged receipt through a pending write", () => {
    // Offline toggle: the optimistic row keeps the acknowledged version's
    // evidence, and no uncommitted write can have been counted by anyone.
    const pending = { ...acked("40", 3), deleted_at: "2026-09-07T00:00:00.000000Z", $hasPendingWrites: true }
    expect(othersFor(FOLD, sink(9, "99"), pending, undefined, compareTxid)).toBe(3)
  })

  it("holds the total a first write saw, not the one the sink reaches meanwhile", () => {
    // The store stamps a first row with the sink total it held (firstWriteEvidence).
    // The sink can come to count the committed write before its acknowledgement
    // arrives; reading that total would add the reader to themselves.
    const mine = { article_id: "a1", txid: null, deleted_at: null, others_at_write: 0, $hasPendingWrites: true }
    expect(othersFor(FOLD, sink(1, "99"), mine, undefined, compareTxid) + worth(mine)).toBe(1)
    const pair = { article_id: "a1", mine_counted: 1, total_at_read: 1, as_of_txid: "99" }
    expect(othersFor(FOLD, sink(1, "99"), mine, pair, compareTxid) + worth(mine)).toBe(1)
  })

  it("counts the whole total while a first write without a stamp is in flight", () => {
    // No sink row was there to read when the row was written.
    const mine = { article_id: "a1", txid: null, deleted_at: null, others_at_write: null, $hasPendingWrites: true }
    expect(othersFor(FOLD, sink(4, "99"), mine, undefined, compareTxid)).toBe(4)
  })

  it("refuses an acknowledged row without its evidence", () => {
    // A source whose migration never ran the evidence trigger is a broken
    // deployment, not a reader with no contribution.
    expect(() => othersFor(FOLD, sink(4, "99"), acked("40", null), undefined, compareTxid))
      .toThrow("fold pipelines/favorite-recount.js: favorite row a1 was acknowledged without others_at_write")
  })

  it("reads the columns the fold declares, not columns named for favorites", () => {
    // The interpreter is generic: a fold whose columns are not favorite's
    // must project those, not undefined.
    const other = { ...FOLD, projects: "done_count", evidence: { ...FOLD.evidence, column: "peers_at_write" }, pair: { ...FOLD.pair, table: "note_tally", asOf: "seen_txid" } }
    const row = { article_id: "a1", done_count: 5, favorite_count: 999, counted_txid: 70 }
    const mine = { article_id: "a1", txid: "60", deleted_at: null, peers_at_write: 4, others_at_write: 999, $hasPendingWrites: false }
    expect(othersFor(other, row, mine, undefined, compareTxid)).toBe(4)
    const pair = { article_id: "a1", mine_counted: 1, total_at_read: 3, seen_txid: "60", as_of_txid: "1" }
    expect(othersFor(other, row, mine, pair, compareTxid)).toBe(2)
  })

  // The projection once counted one per row whatever the fold said, so a
  // sink summing a column showed the reader's row as 1 beside a server total
  // that held its amount.
  it("takes a row's worth from the fold, so a sum projects the amount", () => {
    const sum = { ...FOLD, projects: "pledged", fold: "pipelines/pledge-total.js" }
    const SUM = fold("pledged", (row) => (row.deleted_at == null ? (row.amount as number) : 0))
    const worthSum = (row: Record<string, unknown>) => worthOf(SUM, sum, row)
    const mine = { ...acked("40", 60), amount: 40 }
    const row = { article_id: "a1", pledged: 100, counted_txid: "42" }
    expect(othersFor(sum, row, mine, undefined, compareTxid) + worthSum({ ...mine, amount: 25 })).toBe(85)
  })

  it("refuses a fold whose projected column is not a number", () => {
    const text = fold("favorite_count", live)
    const broken = { ...text, result: () => ({ favorite_count: "many" }) }
    expect(() => worthOf(broken, { ...FOLD, fold: "pipelines/f.js" }, { article_id: "a1" })).toThrow('fold pipelines/f.js: one favorite row\'s favorite_count is "many", not a number')
  })
})
