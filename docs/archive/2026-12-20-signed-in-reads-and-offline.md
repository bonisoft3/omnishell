# Signed-in reads and offline

Status: built. Part A's contract is in [[../data#A region's rows]], part B's in
[[../screen-updates#Reopening a route offline]].

A signed-in screen pays for reads a guest screen does not, and has no offline
promise. Both come from one boundary: the served-read path, which golaberto's
navigation work went into, applies only while the reader is a guest
(`canServeReads` in [[../../interpreter/data-sync.js|data-sync.js]]). This record
brings the browser's own read path up to what the served path gives a guest
(part A), then extends the [[../screen-updates#Proposed offline contract]] to a
signed-in account (part B). Part A comes first: part B stores the same
answers part A keeps.

## The evidence

Onfly's load test (20 laps, a company admin, no writes on the measured
screens) read the report list three times per navigation, with the same
`Content-Range` and bytes each time, no `409` and no `must-refetch`. Report
detail read three expense tables six or seven times each. Three client
mechanisms produced the repeats, each confirmed in the code:

| Wave | Mechanism |
| --- | --- |
| Catch-up | A server read subscribes one invalidation stream per dependency at offset `now`, and re-runs once every stream first reports up to date, whether or not anything changed while it read. |
| Teardown | [[../../../../libraries/mecha/packages/client/src/mecha-client.ts|mecha-client]] stops an invalidation stream when its last listener leaves, with none of the `SHAPE_IDLE_MS` grace a shape gets. Navigation drops and reopens every stream, so every read on the next screen pays the catch-up again: 1,818 live polls ended `499` against 625 completed. |
| Bound table | A table named in `data-read-*` or `data-reads` joins the server read's dependency set. A write to it, a tab table included, refetches `/crud`, though no tab row can change what the server answers. The list's own pager writes its window back to `report_view` after each read, which costs one more. |

A fourth wave was the app's own write to the parent row, removed in onfly
MR !160.

## A: the browser's read path

One rule replaces three patches: **a server read is requested again only when
something that can change the server's answer moved.** What can move it is
the read's table, its embeds, its access tables, its fold sources, and its
filter and order values. Anything else re-runs its handler and projection
over the rows already held.

* **Keep the answer.** Each server answer is held by URL and reader, as a
  served answer already is. A wake compares the rows it would show with the
  held body before repainting, the comparison `settleServed` makes today for
  a guest only.
* **No catch-up when nothing was missed.** When every dependency stream was
  already up to date before the read was issued, the read saw everything they
  carry. Re-read only for a stream that was not.
* **Streams outlive a screen.** An invalidation stream with no listener stays
  up for `SHAPE_IDLE_MS`, as a shape does, so the next screen's read finds
  it up to date.
* **A bound table is the handler's input.** A `data-read-*` or `data-reads`
  table wakes the handler. It wakes the server request only when it is also
  one of the inputs above.
* **A restate re-projects.** A nested region whose binding or projection
  parameter moved, its read unmoved, restates from the rows it holds.

The smoke assertions, each a count of `/crud` requests per region:

1. Two screens, no writes: one each.
2. A patch to a tab table bound by `data-read-*`: none, and the handler ran.
3. A patch to a parent field no child read uses: none.
4. A write to a table the read depends on: one.

## B: offline for a signed-in account

The contract already speaks of "the same account" and "storage by account".
What holds today, and what does not:

| Part | Today |
| --- | --- |
| Queued edits | The outbox keeps them per account and replays them on reconnect. |
| Eager `offline` private tables | An account-scoped IndexedDB snapshot. The [[../../playwright-tests/recovery.pw.ts|offline expense regression]] relaunches offline and checks replay and isolation. |
| The document | Signed-in responses are `private`; the worker keeps none. |
| Lazy acquisitions | Checkpointed for public collections, and only when `auth.required` is false. |
| Sign-out | Keeps the account's stored rows. Only account deletion runs `wipeAccountData`. |

The additions:

* **Boot from the skeleton.** A signed-in route reopens from the prerendered
  document `omnishell render documents` writes: the screen before its first
  read, holding no account's rows, which the worker may keep. The rows come
  from the account's store, not from HTML, so offline never needs a
  signed-in M-SSR document.
* **Checkpoint lazy acquisitions per account.** A completed `live` subset is
  stored beside the eager snapshots, under the same account and schema key,
  so a report the reader opened reopens offline.
* **Session offline.** Boot selects the account's store from the last known
  subject without reaching auth. Reads are local, writes queue, the token
  renews on reconnect. A revoked session, or another account signing in,
  never replays or shows the previous account's outbox or rows.
* **Revocation has a window.** Rows stay on the device until reconnect, when
  the gate refuses the shape and a move-out removes them. A whole shape is
  re-admitted at every poll, so the window ends at the first poll back
  online. The contract states the window instead of hiding it.
* **Sign-out wipes.** Signing out removes the account's stored rows and
  checkpoints, as deleting the account does.

The boundary is unchanged for every reader: only a `replicated` route
reopens offline. A `server` table, a server aggregate or an offset page stays
online. For an app like onfly an offline workflow therefore means `live` or
`offline` entities, totals kept in summary rows, and an acquisition group
sized by the interaction (this report and its expenses), not by the role (the
company). A whole shape narrowed to that group, by key or window, is the
server half.

## Alternatives

* **Fix each wave where it shows.** Three patches, each correct, and the
  fourth cause found the same way. Rejected for the rule in part A, which the
  smoke assertions hold.
* **Render signed-in documents.** The server terminal reads as the user, with
  a fresh store per request, and answers `private, no-store`, sharing and
  keeping nothing. A signed-in navigation would then arrive with its reads
  recorded, as a guest's does. It costs a render per navigation and puts
  credentials in the renderer. Part A removes the repeats without it; what it
  would still buy is a faster first paint. Its own record, if measurement
  after part A asks for it.
* **Keep private HTML in the worker.** The document would carry one account's
  rows into a cache the next account's boot reads. Rejected; the skeleton
  carries none.

## Open

* Whether sign-out wiping should keep a device opt-in ("keep this device's
  data") for a single-user device.
* Whether a session that has not been verified for a long time still boots
  offline, and after how long it refuses.
