---
type: concept
title: Rows, reduces and writes
description: How a region's rows reach a reduce, what it writes back, why a refusal returns as an event, and how stored rows meet a newer program.
---

# Rows, reduces and writes

A region is a standing read; a reduce is a pure function from its rows to keyed
writes; the store performs them and the region redraws. What a reduce receives
and returns is [the reduce contract](../GUIDE.md#the-reduce-contract); this is
why the contract has that shape, and where it bites.

## A region's rows

`data-live` names a rendered query; the entity's durability decides its
freshness. A `server` entity reads through PostgREST on entry, changed query
parameters, explicit refresh or a completed local command. It opens no remote
subscription and retains no query snapshot. A `live` entity updates while its
region is active: a maintainable query uses its demanded local view, while a
server-computed query refetches on dependency invalidation. `offline`, `tab`
and `device` keep their collection behavior.

Server-computed live reads observe authorized changes independently of retained
rows. A deletion of a row never loaded locally still invalidates the query.
The base table, schema-resolved embeds, access dependencies and fold sources
supply its dependency set. A change to the base table refreshes the result only
when a row it names could pass the query's filter, the test a query decided
locally applies; any other dependency's change, and one whose rows are unknown,
refreshes it whole. For a parsed conjunction, exact typed predicates remain
necessary conditions even when Postgres must decide a pattern, range or cast:
`team_id=eq.X&search_key=like.*name*` can ignore another team's changes. Missing
columns and unparsed expressions remain conservative. Both old and new row
values participate, so leaving the scope still refreshes the result.
Refreshes are coalesced; there is no polling. A wake asks the server again
only when something that can move its answer was reported since the answer
was taken: each held answer records where its inputs' invalidation streams
stood when it was asked, and a stream moves that position whenever it reports
rows, an unknown change or a reset, or stops. An answer taken before a stream
caught up, or from a served document, is asked again once; one taken from a
stream already caught up answers a later wake as held. A stream with no
listener stays up for the client's idle grace (`shapeIdleMs`, 5 s), so the
next screen's reads find their streams caught up. A `server` entity read
alone has no stream: a region mounting on it asks again once, and this tab's
writes to it drop the answer. A table named in `data-reads` or `data-read-*`
that is not browser-local (`tab` or `device`) is an input of the server read:
its invalidation stream counts in the held answer's stamp, its changes
invalidate served copies, and this tab's writes to it drop the held answer —
including when the base table is `server`. Binding a `server` or `synced`
table is the supported way to declare that dependency (views, computed
columns, or commands whose effects land in another table). A browser-local
(`tab` or `device`) bound table can never move what the server returns and
keeps re-running the region over the answer held with no request.
Grant families retain their authorized collection union, since their visibility
already requires that state. Each wake re-reads and [[screen-updates#When data changes|patches by key]].

An `update` form patches its enclosing row. A hidden `name="id"` field can
name a different target, such as a seeded Filter edited from a derived choice
row. That id selects the row and is omitted from the PATCH payload; other
fields are changes. The form never creates a missing row.

The store has many writers — forms, reduces, machine effects, sync, other tabs —
so no writer knows a region changed; the renderer does, having just applied the
rows. Elm's one funnel knows what it changed and needs no hook; here the
transition has to be published and its cycles bounded.

SSR carries completed remote query answers under the same query addresses the
browser reads, including answers computed by maintained views without a REST
request. Capture belongs to the render that started the query; late query or HTTP
completion cannot seed a later render. Capture precedes the reader-specific fold
projection; the adopting browser applies that projection for its own session. Collection metadata and
browser-local rows are not carried. The render's existing dependency-settlement
and cache-admission rules still decide whether its document may be retained.

Changes to a query whose base, embeds, declared reads and fold sources are all
browser-local do not invalidate remote SSR answers. Changing a local pager can
select a different query address, but does not change a server answer at the
original address. Any remote dependency preserves the existing conservative
invalidation behavior.

Pending document and prefetch seeds belong to the adopting guest's token. The
first transition from no token to a freshly minted guest preserves them; a later
token change retires them and disables further seed adoption for that store.
This includes seeds not yet read into the reader-keyed answer cache. A new
document/store establishes its own adoption boundary.

A page drawn for a signed-in reader
([[renderer-lifecycle#A signed-in reader's render]]) carries its answers too, and
the store starts from them under the same rules: each answers once, at the
address it was read for, until a write. Its adoption belongs to one token, the
session the sign-in check found the page drawn for (`servedReader`), and any
other retires it. Whose page it is stays that check's question; the store is
told only which session may read.

Seed maps, pending-session callbacks and requests waiting for reload belong to
each store. One nullable adoption record holds its guest token and initial
document/page; there is no module-wide "current store" or separate initial-token
tracker. Navigation cannot relabel an unread initial packet. Remote invalidation
also discards that packet before its first read. Seed-consumption cleanup retains
the page it read, even when navigation occurs before its microtask runs.

`store.http` applies that store's seeds and session preparation before its
transport. The exported `http` helper is network-only and inherits no store's
session callback or seed cache. Closing a store retires its seed ownership and
releases only its requests waiting for reload. Later transport responses cannot
clear the shared session or reload the page on behalf of the closed store.
The injected `request` adapter supplies transport, not seed ownership.

Stores in one realm still share the host's current location and session; this is
not isolation between different users or browser contexts. A store opened by
`createPersonStore` is the exception: its session is an argument, and it shares
nothing with another. An HTML seed packet
is consumed once from its document. Independent stores needing the same answers
can each receive them explicitly through `seedReads`.

A retained answer carries a serving-page marker until handoff or invalidation
retires it; there is no independent served flag. The unconsumed document/prefetch
map and the retained answer cache remain separate: one offers page-scoped input,
the other supports stale-while-revalidate after that input has been consumed.

The standard `served-reads.test.ts` suite connects maintained-query capture,
HTML serialization, browser adoption, local controls and remote updates through
the real store. It also checks late completion isolation, navigation, guest
identity changes and prefetch. The store's on-demand suite separately exercises
Electric subset settlement and remote dependency invalidation.
Generated handoff histories
exercise event orderings against the real store and recorder in the ordinary
test battery. The same browser histories also run with a second store interleaved.
`store-ownership.test.ts` covers construction, documents, writes, independent
session preparation, disposal, late responses and the explicit HTTP boundary.

## A table read lazily

`shell.yaml`'s `read` names the tables pronto derived as lazy
([screens](../../pronto/docs/screens.md#the-reads-decide-how-a-table-is-read)).
The store passes the mode to mecha's client, which opens the shape from now and
loads each maintained view's rows, and its embeds' by key, as subset
snapshots. These rules follow from a collection that holds only what its views
asked for:

- **A current local answer waits for a settled view**: ready, loading no subset,
  not reloading, and carrying no observed failure. `toArrayWhenReady` covers
  initial readiness; it does not prove that later joined demand has settled. A read holds the view while it waits, so a region released mid-load
  (a Back press) still gets its answer and its refresh ends.
- **An uncached supported read waits for its subset.** It does not race the
  same demand through REST. A retained or carried answer can remain on screen
  while the view loads; a progressive child can show its placeholder. Current
  reads wait for the view. Server-computed queries and explicitly confirmed
  reads keep their server path.
- **Live/offline read-ahead uses the same acquisition as an active read.**
  It loads the maintained view (or its required snapshot dependencies), keeps
  the resulting local answer, and never waits for its own navigation seed.
  An adopted SSR answer remains available while sync catches up; subsequent
  reads use the collection rather than refreshing that snapshot through REST.
  Server-durability and untranslatable queries retain request-based read-ahead.
- **Membership filters are maintained.** `column=in.(a,b)` and quoted members
  compile through TanStack's membership operator. Each member uses the column's
  carrier, just like equality; malformed lists remain untranslatable rather
  than widening a query. Snapshot dependencies retain any supported membership
  predicate when another part of the read needs local evaluation.
- **Qualified inner joins can be maintained.** A flat `!inner` projection with
  typed equality filters can start from an embedded table's declared unique key
  and acquire base rows through the emitted foreign key. When several qualify,
  the last equality in filter order supplies the anchor; this is not a cost-based
  plan. Other embeds load by
  key. Every participating table must have public read access; ordering, limits,
  offsets, patterns, nested/reverse relationships and unsupported carriers stay
  server-computed. Server-durability embeds can participate in a live parent's
  scoped acquisition, as with ordinary maintained embeds; direct server reads
  retain their own lifecycle. The unique anchor bounds the starting relation,
  not the number of memberships: there is no implied row cap.
  The query is expressed as left joins with joined-namespace presence tests,
  retaining inner semantics while fixing acquisition direction. Native inner
  joins choose an active side from collection sizes, which can otherwise make an
  empty, unconstrained base collection the root. TanStack DB owns key demand,
  differential results, shared subscriptions, reload and retirement. A partial
  join cannot produce a current answer. This does not certify a transactionally
  atomic snapshot across independent streams.
- **A synced row is not judged in the tab.** Its shape's predicate is the
  table's whole reach, so a restricted table is kept by a view and loaded by
  subsets as a public one is, and pronto's read rules plan it so. A page of
  one the server computes (a filter through a join, an alternative, an
  offset) holds none of its rows and reads again on its changes. The mirror
  of the row policies judges only tables of the tab's own.
- **A failed subset is charged to the views that were loading it, and only
  those.** mecha's client tells each failure as it happens and keeps none,
  since a failure kept on the collection would fail every later view of the
  table. A refusal of the subset itself, a 400 whose `errors.subset` names
  the parameter as Electric, the stack's gate and the page's cluster answer
  one, is a `ProgramError` naming the table, because no retry repairs a predicate that
  cannot be stated. Any other failure is said on the console and the view is
  reloaded through public `Collection.reload()` after a pause that doubles from 100ms to 5s, while the reads waiting
  on it go on waiting. Failing the read at once instead sends the screen to
  network-error and re-reads on the region's backoff, seconds per miss, and a
  screen loading forty subsets misses more than once. Electric's own fetch
  already waits out a 5xx and a dropped connection, so what reaches a view is
  a 4xx a retry answers: a token to re-mint, a token minted for a where the
  stream has moved off, a 409 loop the client gave up on. A failure still
  there after six retries, about six seconds, is not one of those: an auth
  service that mints nothing, a gate that refuses what it minted. It fails the
  reads waiting on the view, so the screen says network-error and the region's
  backoff takes over, and the next read starts the retry budget over.
- **Compatible subset demands share a bounded acquisition wave.** Concurrent
  predicates within one authorized collection instance can use one union
  snapshot. Each local query retains its ordering and limit. A receipt below
  the row budget proves exhaustion; a full or missing receipt requires the
  original bounded acquisitions. This is not an uncapped query or a claim of
  transactional consistency across shapes. [[../../../libraries/mecha/docs/proxy#Bounded acquisition waves]]
  specifies the transport contract.
- **Canonical dates and UUIDs use lexical ordering in both the query and its
  B-tree index.** Carrier metadata, including aliases, selects these normalized
  representations; natural text retains locale collation. Matching cursor and
  index order lets limited live views acquire the boundary's ties and refill
  after deletion instead of acquiring the entire filtered source. Null ordering
  is unchanged; a null boundary does not establish a bounded cursor.
- **A view holds its wakes while it loads a subset**, so no region binds a row
  whose embed has not arrived yet.
- **Whole and snapshot queries demand completeness explicitly.** A snapshot
  query acquires one view over the clauses a view can state (eq, neq, in, null
  tests) with its embeds joined, which loads every row its filter could admit
  and the rows they join; a whole query, or a snapshot query stating no such
  clause or a join no view keeps, acquires full-table subset views for its base
  and local embeds. Each waits for all of them, then evaluates with the local
  carrier comparisons and optimistic state, so a boolean, a cursor, a pattern
  or an unkept cap filters the bounded set locally.
  Predicate, cap, ordering and join eligibility are checked per query against
  carrier metadata. An unsupported query elsewhere does not widen this query.
  Subscriptions retain these demands while mounted; named reads use temporary
  leases with real listeners until settlement, surviving navigation and view
  garbage collection. Releasing a view need not evict cached source rows.
  TanStack's subscriber count and `subscribers:change` event own the view's
  lifetime: the last reader retires its adapter entry and retry timer. The
  adapter keeps no parallel reference count; direct engine subscribers retain
  the same view as region subscriptions and temporary read/write leases.
  Store shutdown awaits view cleanup before cleaning up source collections.
- **Incidental whole reads outside queries are refused.** A validation,
  visibility rule or fold's projection raises a `ProgramError` naming the
  site (`whole` in `data-sync.js`) when it meets a lazy table. Pronto's
  rule keeps such a table eager, so one raised is a drift between the two.
- **Opaque mutations demand completeness before writing.** A reducer's keyed
  put, natural-key upsert or filtered delete loads all visible rows before
  classifying inserts, resolving uniqueness or selecting deletion targets.
  That demand stays subscribed for the store's lifetime, including across
  query reloads, so later operations include remote rows and optimistic
  changes. An initial mutation requires connectivity if those rows have not
  loaded; read-only visits pay only for their views.
- **An update or a delete by key loads its row first.** A row the collection
  lacks is loaded as a view of its key and held until the write has gone out;
  Electric keeps a loaded row current from then on. A key no row has stays
  missing, and the write is the collection's refusal of it.

A clause on a typed column sends one literal of its type, read against the
column's own field and in the spelling its rows carry (`1.50` against a decimal
is the row holding `1.5`), which is also what the subset asks Electric to cast.
A literal the column cannot hold equals no row. Only an untyped column, or one
declared by a physical label such as `timestamptz`, whose rows keep the
transport's spelling, hedges between the text and the number a value could be.

### Query recovery

The store's `query(table, order, opts, signal)` accepts an optional consumer
`AbortSignal`. Cancelling a query removes its readiness listeners and releases
its leases without aborting shared Electric acquisition or a shared HTTP read.
The Docker renderer uses this to unwind expired documents; ordinary browser
queries omit the signal. [[renderer-lifecycle]] owns job and delivery deadlines.


Maintained queries retain their identity through transport retries. The adapter
calls public `Collection.reload()` instead of replacing the query and reattaching
its observers. TanStack owns sync restart, query graph recovery and subscription
continuity. The adapter still owns retry timing/budget, predicate-refusal policy,
and the screen's completion predicate.

A resolved reload promise is not proof of a successful acquisition: a ready query
can retain its status and a failed joined request in its health state. Recovery
therefore checks the observed subset failure before releasing reads or observers.
A reloading query is not complete even if its public status remains ready.
Completion wakes the existing readers and subscriptions only after this gate;
work released by its last observer cannot schedule another retry.

The frozen `1.0.0-rc.1.4` engine still carries the joined-demand loading patch.
Unpatched `1.0.0-rc.1.4` and `1.0.0-rc.1.5` both recover in the isolated reload
probe but fail to report pending joined demand as subset loading. The patched
browser engine passes both checks. [Upstream PR 2384](https://github.com/TanStack/db/pull/2384)
is still open as checked on 2026-11-15. Remove the patch and its build-local
installation only after the joined-demand conformance probe
and the real-store retry/SSR tests pass with an unpatched pinned release.

Remaining custom pieces are deliberate boundaries, not substitutes for the query
engine: bounded shape acquisition/coalescing, failure classification and retry
policy, coherence admission and SWR, and renderer presentation/DOM application.
Subset failure attribution is still conservative across simultaneously loading
views of the same source. Optimistic-write and developer-pose access to private
collection state is outside this renderer-lifecycle cleanup.

## The fold seat

A mutation region may declare `data-mutation-writes="archive_page,export_row"`.
The declaration bounds every update returned by its mutation fold, including refusal callbacks and
updates that omit `entity` and therefore target the region's own table. An empty
attribute declares no writes; an absent attribute leaves outputs unknown. The
runtime validates the complete result before applying updates. Declared folds
currently return updates only: effects and continuations are rejected. The
markup projection includes these output tables among its writes.
`omnishell check battery` holds such a fold to being a view of its region's
rows ([[automated-tests-battery]]).

This is an output contract, not permission to stream the region early. It does
not prove complete read dependencies, indirect derived-view dependencies or
response-metadata stability. The default SSR settlement barrier and the restricted
internal prefix experiment are described in [[renderer-lifecycle]].

After every refresh of a region, first paint included, its `data-on-mutation`
reduce is called with `{type: "mutation", visit: boolean}` and, as `context.items`, the rows the
terminal just applied (a slot's is `[row]`). The fact is published at the patch
site, not recovered from the DOM, and named for the store's event: no DOM change
fires it. Handlers also receive the current route's decoded parameters as a
copy in `context.params`, so exact route identities can be resolved against
the declared rows without turning a route value into a query pattern. `visit` is true for the first ready fold after a screen mounts or resumes, and false for later refreshes in that visit.

**The region's own read and its declared auxiliary reads wake its fold.**
`data-reads` supplies whole tables as `context.rows`; `data-read-*` supplies
named, bound queries. Their source tables participate in the region's
subscription. An auxiliary change widens the notification: its keys belong to
another collection and cannot be applied as row deltas to this region. A
`server` source retains its request/settlement contract; this does not establish
a subscription to external server writes.

One fold region can therefore react to several declared sources. Do not add a
hidden region per source solely to wake the same fold. Keep distinct regions
when they provide different `context.items`, fallback seeds, bound read scopes,
acquisition needs or presentation. A fold's reads are current at each step;
subscription coverage does not make separate query results transactionally atomic.

**One seat per handler and declared world**, screen-wide: regions naming the
same handler, `data-reads` and `data-read-*` never run it concurrently, because
two runs would each conclude from a world missing the other's writes. A mutation
arriving mid-run is remembered and re-runs the fold once; dropped, a fold that
writes its own collection would sleep with its last write unanswered. It ends
because a fold that writes nothing makes no mutation, which is why a fold
[recomputes absolutely and writes differentially](../GUIDE.md#recompute-absolutely-write-differentially).
The re-run carries the rows of whichever region started the seat, so a fold on
several regions reads its world from `context.rows`, not `context.items`.

## The step after

The command goes in the return. `then` is not an effect but the next event,
delivered to the same reduce after the writes land: after `delay` on the
terminal's clock, so `?clock=manual` holds it; with a draw when it says
`seed: true`, or a whole version-4 key when it says `uuid: true`, since the
compartment has no randomness and `?seed=` replays the draw; with `with` carried
across. A value can be recorded and a promise
cannot, so a reduce returning one throws.

Under `?seed=` each reduce draws from a stream of its own, seeded from the
seed and the reduce's name, so what one draws does not depend on when another
ran: two reduces whose first steps wait on different syncs would otherwise
swap draws from run to run, and the seed would replay only the scheduling it
happened to get. The keys the terminal mints for a form's create draw from the
terminal's own stream, ordered by the gestures that mint them.

A hook makes runaway cascades cheap too, so the terminal owns the depth: 8
steps, then `handler chain did not settle`. An app cannot bound a cycle it
cannot see.

## UUID keys on create

For a single UUID primary key, a form or machine create mints a version-4
UUID when the key is absent or null. A supplied key must have the standard
hyphenated UUID format. The terminal normalizes it to lowercase and keeps
it through retries. A database default still applies to direct SQL inserts
that omit the column. An explicit SQL NULL remains subject to the primary
key constraint.

## A refused write is an event

A replicated write settles twice: accepted optimistically and already on screen, then
confirmed or withdrawn, possibly after a reload from the IndexedDB outbox.
The withdrawal cannot be a return value, so it arrives in the region's fold as
`{type: "refused", entity, id?, kind, validation?}`, from every write the region
makes — its forms, its reduces, a drag, a machine effect — and the same way
inside the 2.5 s acceptance window (`ACCEPT_MS`) or after it.

Server-durability commands wait for the server's answer. A natural-key upsert
uses a confirmed, uncached lookup before choosing insert or update; neither a
stale display snapshot nor unrelated screen prefetch can decide that choice.
The lookup and command are separate requests, so database constraints and RLS
still arbitrate concurrent writes.

- `kind: "refused"` is `NonRetriableError`: mecha's answer to a 4xx other than
  408 or 429, the optimistic row already rolled back, or a validation the store
  seat judged before the write ([`validate.js`](../interpreter/validate.js)).
  That judge runs whatever the durability, so a `tab` or `device` write can be
  refused.
  `validation` names it; anything else is `"failed"`.
- A machine on the region drawing a `refused` arrow hears it first and the fold
  does not. With no fold, a form reveals its `.store-error` and the screen goes
  `validation-error` or `network-error`.
- A refusal inside the window ends the batch's shared writes and the chain,
  whose later steps concluded from a withdrawn premise; a late one arrives after
  both finished. The batch's `tab` and `device` writes went first and stay.
  `id` names the first row of the refused run.

It is an event because clicks, draws, delays and mutations are events the
terminal owns, which is what `?seed=` and `?clock=manual` replay; a callback
could not be replayed. Elm and redux-offline agree.

## Declaration follows durability

`#Durability` in [`schema.cue`](../../pronto/schema.cue) is a ladder monotonic
in expense, and the emitter derives everything from it: a `tab` or `device`
entity emits no table, trigger, publication, policy or SQL check and takes no
`access`. `device` refuses `seed` — seeding a collection that outlives the page
resurrects what the reader deleted, and a row the program states belongs at
`tab`, where the program is its durable copy.

Ceremony scales with what is at stake: a flat cost per declaration prices the
cheapest thing like the most expensive and makes escaping upward rational —
nothing at `tab`, a line at `device`, the full entity where a reviewer signs
DDL and policy. The entity itself is declared in full whatever its durability:
pronto's `objects.ts` pairs every entity with an ir section, so a collection
that emits nothing and dies with the tab costs an entity and an ir object the
markup already implies. The rule is about state, not code: a Jessie module
keeps its `surface.handlers` entry and its ir section whatever the durability.

## Derived, not restated

A screen's `reads` (every read `data-live`, `data-reads` and `data-read-*`
make, routed by `fragment.js`'s `routeOf` as the store routes them), `writes`
and `files.handlers` (every name `data-handler` and `data-on-*` bind) are
projected out of its markup by [`read-markup.ts`](../read-markup.ts) for
[`derive.ts`](../../pronto/derive.ts), into `program_derived.cue`. Check against published data, never a copy: a rule
comparing a restatement with the markup would grade a copy, so none exists
([screens](../../pronto/docs/screens.md#derived-from-the-markup)).

## Stored rows and a newer program

The browser holds two copies of the schema and neither is the database's: the
served bundle, and the rows in `localStorage` written by whichever program last
ran. `device` rows persist under `mecha:<table>`: no version, and the table's
name rather than the entity's type id.

Before its first read or write in a boot, a local collection is prepared
(`prepare`, `data-sync.js`): seeded, then `fill()` gives each stored row
every optional column the program added (`""` for text, else `null`), since
binding a column a row lacks throws, then `reconcile()` re-judges the declared
uniques, partial ones included. The newest row per key wins (`created_at`, else
load order) and the rest are dropped with one warning: the terminal cannot mint
values to move a loser out of a unique's domain.

Nothing else is judged at load. A field's `cel:` reaches the browser only as the
`enum` and `bounds` the checkers read; validations judge writes, never stored
rows; the shape is unversioned, so a removed field stays and a renamed entity's
rows are orphaned. Keys compare as strings, sound only because the mecha client
makes every value [canonical](../../pronto/docs/types-and-identity.md#portable-types);
order goes through the type's comparator, never a JavaScript type.

## Skew

A bundle and its database move separately: a migration applies under an open
page, a rolling deploy moves one first. A read against a skewed database is
dressed `network-error` and retried from 2 s, doubling to 15 s, forever, and a
write refused for an unknown column blames the reader's input. No retry repairs
a missing column, which is what [`ProgramError`](../interpreter/fragment.js)
means — a broken invariant, rethrown past the outage guard — and nothing raises
skew as one ([the compiler's half](../../pronto/docs/schema-change-admission.md),
[the cluster's](../../../libraries/mecha/docs/schema.md)).

Deciding it would need two numbers the cluster does not expose — the migration
version the database was brought to (`applied`) and the floor below which a
client is no longer served — against the version the bundle was compiled with
(`built`); `floor ≤ built ≤ applied` is the whole test. An additive migration
moves `applied` and leaves the floor, so every open page keeps working. The
test belongs at boot and on a 4xx, never on a timer: no retry repairs a missing
column, and every skew with a symptom produces a 4xx.

## Rejected

- **Observing the DOM for a transition.** An observer fires once the DOM
  settled and rebuilds rows from attributes the renderer wrote.
- **A CSS animation as the event.** Control flow in a stylesheet, where a
  `@keyframes` nested in a style rule is silently dropped and the program stops.
- **A callback, a promise or an `Either` for a refusal.** A promise settles once
  and this settles twice; an `Either` assumes the answer exists at the call
  site; a callback sits outside the recording.
- **New markup for computed writes.** `data-row="tint/the"` respelled
  `data-live` + `data-filter`; a cycle grammar held two states in a fixed order
  and died on a conditional one. The reduce is the general answer.
- **A versioned storage key** (`mecha:<table>@<version>`). Orphans every saved
  row on every schema change.
- **Dropping persistence**, every local entity `tab`. Removes the feature with
  the problem: closing a tab is not resigning a game.
- **Per-app migration code.** One chance per app to get it wrong and none for a
  check to read it.
- **Reloading on skew.** Discards what the reader typed; the terminal says, the
  reader decides.

On-demand acquisition uses Mecha's pure wave reducer and `stepWave` driver.
Native receipts own in-memory coverage; persisted loads delegate retention and
restoration to TanStack. See
[[../../../libraries/mecha/docs/acquisition|the acquisition contract]].
