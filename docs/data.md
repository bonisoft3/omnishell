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
refreshes it whole. Refreshes are coalesced; there is no polling. Initial stream catch-up
and a reset request another read, closing the gap before observation began.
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

## A table read lazily

`shell.yaml`'s `read` names the tables pronto derived as lazy
([screens](../../pronto/docs/screens.md#the-reads-decide-how-a-table-is-read)).
The store passes the mode to mecha's client, which opens the shape from now and
loads each maintained view's rows, and its embeds' by key, as subset
snapshots. These rules follow from a collection that holds only what its views
asked for:

- **A view is read only once it is settled**: ready, and loading no subset.
  `toArrayWhenReady` answers on the first row, which renders half a list as the
  list. A read holds the view while it waits, so a region released mid-load
  (a Back press) still gets its answer and its refresh ends.
- **Until then a read answers from elsewhere, whole.** A load is a chain of
  trips, so a first read asks the server once, racing the view, and the view
  takes over when it settles. Its last answer or a carried read serves the same
  way. A table the tab has written waits for the view, whose rows include what
  the server may not have yet.
- **A failed subset is charged to the views that were loading it, and only
  those.** mecha's client tells each failure as it happens and keeps none,
  since a failure kept on the collection would fail every later view of the
  table. A refusal of the subset itself, a 400 whose `errors.subset` names
  the parameter as Electric, the stack's gate and the page's cluster answer
  one, is a `ProgramError` naming the table, because no retry repairs a predicate that
  cannot be stated. Any other failure is said on the console and the view is
  rebuilt after a pause that doubles from 100ms to 5s, while the reads waiting
  on it go on waiting. Failing the read at once instead sends the screen to
  network-error and re-reads on the region's backoff, seconds per miss, and a
  screen loading forty subsets misses more than once. Electric's own fetch
  already waits out a 5xx and a dropped connection, so what reaches a view is
  a 4xx a retry answers: a token to re-mint, a token minted for a where the
  stream has moved off, a 409 loop the client gave up on. A failure still
  there after six rebuilds, about six seconds, is not one of those: an auth
  service that mints nothing, a gate that refuses what it minted. It fails the
  reads waiting on the view, so the screen says network-error and the region's
  backoff takes over, and the next read starts the rebuilds over.
- **A held bearer is what mints the shape token.** A live read's `/auth/shape`
  mint carries the bearer the app handed over
  ([GUIDE.md](../GUIDE.md#a-bearer-the-app-hands-over)) in place of the guest's
  token, at the `base` it was given, and a refused mint drops the bearer
  rather than renewing it.
- **The subsets asked for together are one snapshot.** A region per row asks
  the same shape for one subset per row, all at once, and each snapshot pauses
  the shape's stream until its rows arrive: golaberto's chances page asked for
  forty, and under load the last held the stream past 30 s. mecha's client
  loads the subsets one turn of the event loop asks for, each without a limit,
  as one snapshot of their union.
- **A view holds its wakes while it loads a subset**, so no region binds a row
  whose embed has not arrived yet.
- **Whole and snapshot queries demand completeness explicitly.** A snapshot
  query acquires one view over the clauses a view can state (eq, neq, null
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
- **Incidental whole reads outside queries are refused.** A validation,
  visibility rule or fold's projection raises a `ProgramError` naming the
  site (`whole` in `data-sync.js`) when it meets a lazy table. Pronto's
  rule keeps such a table eager, so one raised is a drift between the two.
- **Opaque mutations demand completeness before writing.** A reducer's keyed
  put, natural-key upsert or filtered delete loads all visible rows before
  classifying inserts, resolving uniqueness or selecting deletion targets.
  That demand stays subscribed for the store's lifetime, including across
  view rebuilds, so later operations include remote rows and optimistic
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

## The fold seat

After every refresh of a region, first paint included, its `data-on-mutation`
reduce is called with `{type: "mutation", visit: boolean}` and, as `context.items`, the rows the
terminal just applied (a slot's is `[row]`). The fact is published at the patch
site, not recovered from the DOM, and named for the store's event: no DOM change
fires it. Handlers also receive the current route's decoded parameters as a
copy in `context.params`, so exact route identities can be resolved against
the declared rows without turning a route value into a query pattern. `visit` is true for the first ready fold after a screen mounts or resumes, and false for later refreshes in that visit.

**What wakes a fold is its region's own read.** A table named only in
`data-reads` reaches the reduce as `context.rows` and is never listened to. A fold
that must hear several tables is mounted on a region per table with the same
`data-reads`, as `apps/chess`'s board mounts `referee` on `tick`, `game`,
`square`, `piece` and `move`.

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
- A refusal inside the window ends the batch and the chain, whose later steps
  concluded from a withdrawn premise; a late one arrives after both finished.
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
