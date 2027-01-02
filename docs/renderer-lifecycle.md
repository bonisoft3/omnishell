# Renderer lifecycle and cache admission

This is the implemented container-renderer and browser-cache contract. Route
policy belongs to [[../../pronto/docs/screens#How a route's first document is rendered]];
query recovery belongs to [[data#Query recovery]]. [[ssr-acquisition]] describes
future placement optimization and [[acquisition-release]] the release inventory.

## Contract ownership

This is the current lifecycle contract. [[data]] owns acquisition and visibility;
[[acquisition-release]] owns release inventory. Experimental placement ideas in
[[ssr-acquisition]] are not additional runtime guarantees.

## Evidence and proof boundary

[[../test/engine-confidence/README|Cross-app journeys]] are declared as Pronto
`build.checks.renderer` in Golaberto, Snapcards and Truco. The existing integration
graph provisions their services and resolves Omnishell with `mise where`; native
integration supplies simulator ports and its CA. The checks are ordinary failing
gates, not release-time optimizer work. Golaberto asserts bounded nested goal
fanout; Truco requires both visible presentation and a contentful-paint event.
Polyrepo adoption requires pinning an Omnishell release containing these test
entrypoints, like other `#ScreenBattery` consumers.
This branch's monorepo override supplies them; no tool release is published here.

Data settlement, visible presentation and document cache admission are separate
claims. The first screen remains at zero opacity until release of its initial barrier,
then becomes visible without a whole-screen opacity transition. Data readiness alone
does not establish that the browser painted it. SSR prefixes and subsequent row
animations keep their own presentation contracts.

Browser race tests exercise the CacheStorage assumptions, and generated
histories execute the actual acquisition reducer and `stepWave` driver,
providing implementation-level coverage without claiming exhaustive correctness
for every input or schedule.

## Lifecycle state ownership

| Fact | Owner | Boundary |
| --- | --- | --- |
| Query coverage and accepted subset receipts | TanStack collection | A wave receipt does not certify a second coverage cache. |
| Wave membership, cancellation and terminal recipient effects | Acquisition chart and Jessie reducer | The adapter performs effects and supplies transport results and generation. |
| Pending region notification | Store notification set | Explicit flushing and scheduled delivery remove the same entry before invoking the callback. |
| Subscription disposal | Subscription closure | A callback already copied into a flush snapshot still checks disposal before delivery. |
| DOM animation completion | Renderer and browser animation handles | Query settlement does not release an animation's presentation contract. |
| HTML cache admission and purge | Renderer admission policy and service worker | Successful painting does not certify a cache entry. |

The notification set is the only pending-wake marker; there is no parallel
scheduled flag. Disposal is a separate fact, since a flush can already hold a
copy of a removed callback. Generated notification histories exercise writes,
explicit flushes, scheduled delivery and disposal against the shipped store.
The shared [[../test/data-sync-parity.test.ts|store conformance suite]] drives
the real store and app-test fake through auxiliary changes, bounded membership
changes, mixed batches, pending disposal, resubscription and disposal during
delivery. It checks visible rows and required notifications; the fake may still
wake conservatively on a whole table. These local-table cases do not certify
remote transport, authorization or reconnect behavior.

The generated cases in [[../interpreter/ondemand-smoke.js]] exercise conservative
server-read invalidation through the real store: exact scope beside residual
predicates, old/new values, nulls and missing columns. None of these finite
tests claims complete SQL, carrier or authorization coverage.

Acquisition histories take their event types from the wave driver and require
adversarial input cases for every declared running event; they remain finite
examples, not a proof over arbitrary payloads or all histories.

## Target ownership

| Target | Source boundary | Rendering and retention |
| --- | --- | --- |
| Container renderer | Guest-authorized Mecha collections and request reads; no database-wide snapshot | Stream safe prefixes; retain only admitted documents under subscriptions. |
| Container renderer, for a signed-in reader | One reader's `/crud` reads, with their token; no shape, no shared store | Stream after the release's frame; retain nothing. |
| Native Worker renderer | Public read-only repeatable-read database snapshot | Its separate snapshot, streaming and edge-cache contract is [[native-worker-ssr]]. |
| Browser | Carried, local and synchronized query results | May display stale/mixed revisions while refreshing; DOM completion is not a cache-admission proof. |

A shape's accepted up-to-date marker establishes progress for that shape. Separate
shape markers do not establish a shared PostgreSQL transaction. Guest rendering
must not be confused with permission to cache device-user or signed-in data.

## What executes today

Route declarations select SSR eligibility. Docker's server terminal renders
publicly eligible routes using a guest Mecha store, streams the interpreter's
safe prefixes, and carries recorded `/crud` responses in `#pronto-reads`. A retained document
is invalidated by changes to its subscribed reads; a render changed while
being drawn is not retained. Reads with `server` durability prevent retention.
Fresh Docker responses stream without a whole-document ETag; completed retained
responses use one. Recorded read bodies precede `</body>`, before the parser's
deferred boot module executes. Emission and cache publication remain separate:
an early safe prefix may be displayed, but an incomplete or unsettled render
must never become a retained document. A late failure errors the response body.
Canceling its reader detaches that stream without canceling shared render work.
Concurrent requests for the same in-flight document currently await its completed
result; abandoned queued renders are not removed. Independent documents run
concurrently within a bounded scheduler. Streaming does not make expensive
backend queries cheaper. As with
completed responses, there is no separate document-byte or slow-client budget;
streaming is not a new memory-bound guarantee.

A document behind required sign-in asks for the runtime's modules as soon as its
loader runs, and runs them only once the session check has answered. An open
document asks after its first contentful paint. In both, the head announces the
loader's own static imports, which the release takes from its module graph.

Early paint is not early hydration. The deferred boot module waits for document
parsing, so this adapter can display an early region while later HTML is still
arriving, but does not activate that region's browser runtime independently.
Earlier region-level activation would need its own compatible data/code handoff
boundary and must be evaluated separately from response streaming.

The interpreter currently uses a conservative whole-screen barrier for screens
with `data-on-mutation`: their derivations must settle before headers and body
are emitted. Merely connecting HTTP streaming cannot improve that prefix.
Trustworthy derivation input/output dependencies could justify smaller barriers;
lexical region nesting alone cannot. This is a placement/planning opportunity,
not permission to stream a cacheable derivation before its inputs settle.

[[native-worker-ssr]] uses a different acquisition capability: a public,
read-only repeatable-read database snapshot and streaming HTTP output. Its
snapshot and cache rules must not be attributed to the Docker adapter.

Both feed [[screen-updates#A pre-rendered page]]: served DOM is adopted,
carried reads can answer initial browser queries, and the browser maintains
subsequent data. Acquiring a live subscription can still require transport
requests after adopting HTML. Carried query keys are neither a count of SQL
statements nor a complete record of shape traffic.

## Finite render settlement

The document interpreter waits for current reads, derived writes and resulting
region refreshes before closing the response. On screens without
`data-on-mutation`, it can emit the head and regions in document order as their
reads settle. Screens with that derivation barrier hold their prefix until it
settles. Declared auxiliary reads are revisited when another initial derivation
writes their tables. Long-poll streams and future machine timers are not part of
this finite work. A failed read or derivation, or nonconvergent derivation,
fails the render rather than admitting an incomplete document.
The 256-pass settlement bound also covers initial document hydration, before a
screen handle exists. Queued refreshes yield to timers so cancellation can run.
Live browser views do not opt into this initial convergence requirement.

Browser setup phases, row work and sibling subscription setup share a
cooperative rendering budget. A spent budget yields between phases; it does
not preempt localization or a synchronous store transaction. Startup checks
cancellation after each awaited boundary before continuing. Localization's
public operation stays synchronous. Child reads start concurrently, and their
shared first-paint barrier remains pending until every child is ready; yielding
setup does not report a partially populated screen as complete.

## A signed-in reader's render

Behind required sign-in the container renderer draws only screens with
`ssr: "ppr"` ([[../../pronto/docs/screens#How a route's first document is rendered]]),
in `server/person.ts`. It keeps the guest store closed, since no guest reads
there, and at startup takes each screen's frame from the door, in every locale.

A response is the frame with its regions replaced. Both come from one template,
checked by `pronto-cas`, and are cut at the same places: the edges of each
outermost `data-live` region and the end of the body (`documentPieces`, and
`onMark` in `renderDocument`). A piece is sent whole or not at all, so whatever
ends a render early, the frame's own pieces complete the document. A failed
read ends the render, because a region drawn without it would say there is
nothing where there is.

The frame's screen says `data-state="loading"`, in a tag sent before the rows.
The last piece of a whole render starts with `reveal-screen.js`, inline, which
sets the state the render settled in; a page the frame completes has no such
piece and stays loading. It and `early-gestures.js` are minified into
`inline-scripts.json` (`pnpm run bundle:inline-scripts`), which the document
writer and the policy's hashes (`terminal.cue`) both read.

Each render has its own session, store and read capture, passed as arguments.
`createPersonStore` reads as the session it was given and never asks the device
(`localStorage`), which is one per process; two readers' renders run at once.
No render is joined to another, kept, or answered from one before it. The
renders share one bounded queue. A place in it covers the session exchange, the
entry check and the drawing, so a page past a full queue is the frame and asks
nothing of the auth service or the database.

Where the app names an `auth.entry`, the renderer asks that function as the
person, beside the reads and within the same time limit. Regions drawn meanwhile
wait for its answer, and anyone it does not admit gets the frame alone, for the
browser to redirect.

The gate that hides an `ssg` page is left out of a page sent to a reader with a
session. `prepareDocument` still checks the session before the app's code runs
and removes the drawn screen, the strip and the carried answers when it fails.

A page belongs to the account it was drawn for. The renderer names it in
`data-drawn-for` on the first region, so a response that ends early is named
once it holds a row, and one without rows names nobody. `prepareDocument` takes
the name off and treats another account than the one the check settled on as a
failed check. An account changed after that and before the shell listens for it
is found where the shell takes the decision over (`requiredSession` compares the
stored session), and the page is dropped there too; from then on the change
reloads the page. Only a page that passed hands its answers to the store.

The service worker keeps no such page: the response is `private`, and whatever
the worker fetches itself, a navigation included, is not marked as a document
being opened, so it gets the frame.

## Addressing and process ownership

The cache key is the path plus the query keys the screen reads, learned during
rendering. Unread query keys do not create another held document. Absolute links
use the validated deployment `ORIGIN`, never an arbitrary request Host. A missing slot, or empty results for all parameter-selected top-level server
regions, produces 404 and is not retained. The held-document cache is bounded LRU;
`pronto-cas` identifies a template, not the rendered document's bytes.

`terminal.cue` publishes the server image, pinned runtime, locked dependency
fetch, command and health endpoint. The process loads configuration, catalogues
and its entry at startup and restarts when those assets change. Its guest is
reminted at half the token lifetime; mint failure or an authorization-triggered
reload ends the process rather than leaving a healthy server with frozen data.
Queue overflow returns 503. Container routes do not fall back to a SPA shell on
renderer failure; Native Worker refusal behavior belongs to its target contract.

## Streaming and cache admission

Foreground navigation can stream provisional HTML with `Cache-Control:
no-store`. When a cold worker-controlled navigation receives a `200` `no-store`
response, it waits for that body to finish, then runs the same buffered
revalidation used behind a warm cached page. If a cold `200` navigation already
carries a keepable `Cache-Control` (not `no-store` or `private`), the worker
caches that response directly without issuing a second request; non-200,
redirected, and `private` cold responses are neither cached nor revalidated. On
an uncontrolled first visit, the shell waits for load and worker readiness and
requests that revalidation through the worker. Custom application boots share
this handoff through `createShell`.

A boot names its worker to `createShell` (`worker`), and the shell registers it
once the first screen is up, so the registration's answer never lands on the
boot. A browser that refuses the worker (`SecurityError`: an untrusted
certificate, storage blocked) runs the app as one without workers; any other
failure to register is a stray rejection like any after boot.

Revalidation uses the same URL with `Pronto-Render: buffered` and fetch's
`cache: no-cache`. The header selects delivery timing, not a different
representation or cache key. The backend shares in-flight renders and serves
an admitted held document when available. Otherwise it completes a render
before sending headers: admitted documents get `public, no-cache` and an ETag;
refused documents get `no-store` without a validator. Stream completion is not
cache admission. There is no terminal receipt or snapshot publication endpoint.

The browser HTTP cache owns wire-response validators. Cache Storage retains a
separate copy with request-only reads removed and a kept-page marker; it must
not use that transformed body's ETag to synthesize HTTP conditional requests.
A successful admitted revalidation replaces this copy. Refused admission and
transient errors preserve the previous copy; private responses and
401/403/404/410 and redirects remove it. Existing identity transitions purge entries. `no-store` alone is an admission
refusal, not an access-revocation signal: the prior admitted copy can remain.
Access changes require the explicit private/refusal/purge paths.

Cold streaming costs two HTML requests, normally one render and one acquisition
when the backend retains the first result. Invalidation, refusal or eviction
between requests can require another render. Warm navigation costs one
background request. Both follow ordinary current-page revalidation; the second
response need not equal the first. The background transfer can populate normal
HTTP caches, but explicit Cache Storage remains responsible for offline/SWR
selection. No new shared-cache permission is granted to authenticated pages.

Prior art: [Workbox SWR](https://developer.chrome.com/docs/workbox/modules/workbox-strategies)
provides cache-first display with network revalidation;
[cache warming](https://developer.chrome.com/docs/workbox/modules/workbox-recipes)
invokes a strategy independently of navigation;
[header-based admission](https://developer.chrome.com/docs/workbox/modules/workbox-cacheable-response)
keeps eligibility on the server. The additional policy here is a cold
provisional stream followed by ordinary buffered revalidation. A general
Workbox migration is not required for this policy.
[Next.js ISR with Cache Components](https://nextjs.org/docs/app/guides/incremental-static-regeneration-cache-components)
also separates cold shell/stream delivery from a background upgrade that stores
completed output for later visits. This is architectural precedent, not evidence
that Next.js enforces this renderer's source-coherence predicate or uses the same
service-worker request path.

## Browser cache ownership

Each navigation or revalidation captures its entry-cache handle and the worker's
current generation. Purging increments the generation, detaches pending refreshes
from deduplication, and serializes deletion before new handles open. Work from an
older generation cannot publish into the new named cache. Cleanup of an old job
cannot remove a newer job's deduplication slot. Concurrent tabs sharing a worker
share one refresh per URL within that generation.

Release restart and missing-asset recovery ask the worker to purge entries and
wait for its `pronto:entries-purged` acknowledgement before reloading. The worker
owns the cache name, generation and deletion; the shell no longer duplicates a
versioned cache name. A stale entry must not boot between the saved recovery
record and its intended release: that intermediate boot would reject the record's
release identity and lose unvisited drafts. Existing field ownership and recovery
admission remain unchanged.

The acknowledgement uses a transferred message port, sent only after deletion.
A missing or invalid acknowledgement fails the restart without reloading, leaving
the saved recovery record intact. Controlled pages require a worker supporting
this handshake; an older worker must update before automatic restart can proceed.
An uncontrolled page with no active registration has no worker cache to purge.

Activation disables any inherited navigation preload before claiming clients,
so an unconsumed speculative request cannot replay a bypassed OAuth callback.

A deleted CacheStorage handle remains detached even if its worker finishes later.
Cold streams retain their original handle through their deferred buffered request;
they never reopen the replacement cache at EOF. This also covers eviction outside
the worker. Replacement does not require a persistent epoch or another coordinator.
Browser activation can wait for old event lifetimes; tests must not assume two
active worker versions overlap.

A failed fetch or interrupted response body preserves an existing admitted entry.
Private, redirected and authorization/not-found responses still evict it. Purge
protects this explicit HTML cache; it does not revoke bytes already displayed,
clear the HTTP cache, or substitute for authorization and identity partitioning.

Cross-engine tests exercise purge, simultaneous tabs, worker replacement and
origin unavailability. Firefox serializes the fixture’s identical-URL network
requests, so its purge case releases the obsolete response before the new one;
Chromium, WebKit and unit tests also cover the obsolete response finishing last.
Chromium and Firefox validate with HTTP 304 in the pinned
fixture; WebKit can receive HTTP 200 with the same backend render count. WebKit's
Playwright offline-emulation reload failed; shutting down the actual origin
verifies cached navigation without relying on that emulation.

## Render ownership

Streaming and buffered requests share one render job and completion promise
per canonical address. Followers receive the completed document; the first
foreground reader may receive an early prefix. Delivery does not own acquisition
or admission: cancelling its body detaches that reader. Another reader keeps the
shared job alive. When the last reader leaves, the job is cancelled: waiting work
is removed from the queue and active work unwinds its interpreter and query leases.
An aborted job cannot acquire new readers or admit a cache entry. Its finalizer
cannot remove a replacement job for the same address.

Admission transfers the job's subscriptions to the retained document. Every
other exit releases them in one `finally` block. Completion or failure removes
the job from the in-flight map, and failure releases its scheduler slot for other
addresses only after the render has unwound. A late failure errors an attached
stream and rejects completed-result waiters; an already cancelled stream needs
no further notification. There is no
multicast stream, per-reader renderer or separate buffered admission policy.


### Request isolation and deployment parallelism

Each document owns its DOM through the mount's `ownerDocument`; rendering does
not replace `globalThis.document`. Styles, Jessie-generated nodes and release
asset resolution use that document. Immutable asset promises are shared by their
resolved content address, not by a canonical filename across different releases.
Each job also owns its dependency ticket, invalidation subscriptions and read
recorder. Each render wraps the shared store via `scopeStoreReads`, attaching its
capture callback explicitly to every `store.query` call (including queries
triggered by subscription wakes originating outside the request) rather than
using ambient async context or mutating `globalThis.fetch`.
The guest store remains shared within one worker. This is request isolation,
not a database-wide snapshot or a change to cache admission.

`RENDER_CONCURRENCY` defaults to 4 active documents per Docker renderer instance;
`RENDER_QUEUE` defaults to 64 total active and waiting distinct addresses. Both
must be positive integers. Cold admissions are classified into three priority
tiers: `interactive` (browser navigations), `prefetch` (`Sec-Purpose` / `Purpose`
speculative prefetches), and `crawler` (search and AI bot `User-Agent`s). Retained
cache hits bypass classification and queuing entirely. Same-address followers
share a job rather than using another slot, and a higher-priority follower
promotes an active or waiting background job in place.

A flat FIFO starves interactive readers and saturates PostgREST during multi-locale
crawler bursts, whereas a fixed single crawler slot wastes idle I/O capacity when
no human is waiting. Instead, `interactive` work always dequeues first across the
full `RENDER_CONCURRENCY` and `RENDER_QUEUE`, while background (`prefetch` and
`crawler`) concurrency adapts between `1` and `max(1, RENDER_CONCURRENCY - 1)` via
latency-driven AIMD:
- When `RENDER_CONCURRENCY > 1`, at least one slot stays reserved so an arriving
  interactive render starts immediately; active `interactive` renders pause new
  `crawler` dispatches until interactive settlement finishes.
- Background concurrency grows only when background demand exceeds the current
  window and renders complete fast without slow store reads; slow or failed reads
  (including contention from direct browser `/crud` traffic) halve the window,
  and severe read latency adds a short crawler dispatch cooldown. After an idle
  period (`30s`), the background window resets to `1` to re-probe capacity.
- Combined background traffic (`prefetch` plus `crawler`) is capped below
  `RENDER_QUEUE - ceil(RENDER_QUEUE / 4)` while crawlers have a tighter sub-budget
  (`min(16, floor(RENDER_QUEUE / 2))`) and queue-wait bound
  (`RENDER_CRAWLER_QUEUE_MS`, defaulting to `8,000` ms clamped to
  `RENDER_TIMEOUT_MS`), shedding excess or stale crawler backlog with `503` and
  `Retry-After: 5` so mixed background floods cannot exhaust interactive queue
  capacity.

`RENDER_TIMEOUT_MS` defaults to 40,000 milliseconds from admission, including
queue time. It must be a positive integer within the platform timer range. Expired jobs are checked again before
starting. A deadline before headers answers 504 with `no-store`, except for a
`crawler` still waiting in queue, which sheds with `503` and `Retry-After: 5`;
after headers, the body errors instead of completing a partial document. Same-address
followers share the original deadline. Subscription teardown, hydration, settlement
and captured-body waits all participate in cancellation.

Cancellation detaches consumers from shared asset and store acquisition; it does
not abort a producer another document needs. Query readiness listeners and leases
are released, while shared transport remains governed by its own network timeout.
The deadline is cooperative: it cannot preempt synchronous JavaScript or promise
a hard wall-clock limit while the event loop is blocked. Absolute-time checks
before streaming output and after rendering prevent late output or cache admission
even when the timeout callback has not yet run.

`RENDER_TRACE=1` emits JSON lifecycle events (`queued`, `started`, then exactly one
of `completed`, `failed`, `cancelled`, `timed-out`). Each has a worker identity,
worker-local job ID, screen name, `priority`, current `bgWindow`, elapsed and
queue milliseconds, reader count, and pending query counts by table. An interrupted
job preserves its pending-query snapshot. Traces omit request URLs, parameters,
rows and credentials. They expose queueing and unfinished reads, not query-level
CPU or database execution time. `timeout-requested` and `cancel-requested` precede
unwinding; their terminal events confirm cleanup finished. `read-completed` and
`read-failed` include the table and `readMs`, measuring acquisition wall time
rather than database execution time.

The Native Worker adapter retains its separate serial scheduler and snapshot
contract. On timeout its watchdog closes the queue and restores the ambient
`document` property before admitting another render. If restoration fails,
the queue stays closed.

Docker and Compose run one `deno serve --parallel` instance behind one endpoint.
Deno sizes its native worker pool from the available CPUs; release configuration
neither sets nor exposes `DENO_JOBS`. Host development retains `server/render.ts`
and its configurable port. Caddy routes requests to the instance; it does not
schedule individual workers.

Each worker initializes its own guest store, subscriptions and cache. The
appliance supervisor owns restarts, with a three-second termination bound because
live-store timers can outlive listener shutdown. This is forced termination,
not a guarantee that active streams drain. Total active capacity is workers times
`RENDER_CONCURRENCY`; queue and cache bounds remain per worker. CPU-based sizing
is the baseline, not proof that memory and backend capacity suffice on every host.
Broad production SSR remains unaccepted until admission and real-traffic saturation
behavior are qualified.

## Streaming dependency planning experiment

Mutation output declarations
([[data]]) are enforced before writes, including refusal callbacks; effects and
continuations are rejected for declared folds.

The screen opt-in `streamMutationPrefix: true` is emitted into the route and
exercises a restricted case in the real renderer. All mutation outputs must be
browser-local. The serializer waits for full settlement at every local reader
or mutation producer, while an earlier server-data prefix may stream. Holding
all local readers avoids transitive invalidation analysis for this case.

Embedded selects use the existing schema-aware `embedDeps` relation: an embed
that reads a local table retains the whole-screen barrier. Local statecharts
are admitted when they have no automatic transitions, timers, invoked actors,
entry/exit actions or completion transitions. Their refusal and acknowledgement
arrows cannot emit effects or raise events. Gesture effects remain browser-only.
Pure formatters already have a confined output vocabulary and no DOM handle;
they cannot write data or install machinery. A pending or locally affected
subtree before or containing the first heading retains the whole-screen barrier,
since it could change the title, including by formatting an earlier heading.

Top-level local regions, unknown mutation outputs, adapters, external template
references and modules endowed with more than `Intl` retain the whole-screen
barrier; the cage's `Intl` answers only from what it is handed. Retained item
templates participate in the dependency check. These rules are runtime checks,
not a general compiler certificate; the relational planner remains a spike.

Golaberto opts its team and player pages into this path. Their chart and CSV
folds declare `archive_page` outputs. Tests render the generated markup with
its real handlers, formatters and configuration, delay the chart or statistics
query, and require the heading before releasing it. The final DOM and read
handoff must match an independent buffered render, including a populated CSV
export. SVG empty-element serialization and read-map insertion order are
normalized; content is not. Cache admission and final settlement are unchanged.
