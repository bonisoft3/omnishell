---
type: concept
title: Machines
description: A chart over one browser-owned row whose transitions assign columns and emit typed effects the terminal performs, times and answers.
---

# Machines

A machine is the XState-JSON data subset the terminal executes itself, closed
over one row: `data-machine` on a region, `#Machine` in
[`machine.cue`](../machine.cue), key by key in
[REFERENCE](../REFERENCE.md#machines).

A region can reference a chart declared by its Cortex row attachment family:

```html
<div data-live="play_session" data-filter="id=eq.session"
     data-cortex="cardRows" data-machine-ref="study"></div>
```

This resolves `cortex.actors.cardRows.charts.study` from shell configuration.
The family must declare `via: rows`, `lifetime: attachment`, and the current
screen. A reference and inline `data-machine` cannot share a region. The same
resolution runs in the browser, document renderer, and markup checks, including
inside item templates. HTML contains only the name; changing a chart declaration
requires generation, while editing its presentation does not.

## Machine or reduce

A form mints keys where randomness exists, a reduce derives writes from rows,
and a machine states screen state as it changes: from TEA and Harel, a
transition emits a mutation as a pure descriptor and the store's answer returns
as an event. Machine or reduce is the author's choice: a chart is strongest
component-generated or with many states (an inventory a reviewer reads by
set-difference), weakest at two states around real arithmetic. A fold that
reads other tables and a chart share a row by owning different columns: writes
state only their own, and a gesture the fold must answer is an intent the chart
writes and the fold, seated with `data-on-mutation`, applies. A fold hearing the
same click as the chart would race it, since neither knows which landed first.
A fact only a fold can see crosses the other way, as a write observed through a
read: the fold writes a column, and an `always` arrow of the state waiting on it
reads it. The terminal evaluates `always` on every refresh for this, so no fold
writes a chart's field and the chart draws every state it can be in.

A native form owns its `.store-error` visibility in the DOM. A machine refresh
of an enclosing region can rebind the form and hide that error. Keep such a
form beside the machine region, or give its submission and error states to the
machine too.

## The chart

- **Data, not code.** Sync-and-pure goes to Jessie, async-and-effectful to the
  terminal, anything addressed elsewhere through the store. Durable state is
  rows; the transient state of an interaction is a machine's, and no app chart
  carries code.
- **Closed over the row.** Leaves see `{items: [row]}` and the event, and every
  transition lands as one stated row through the store, so replay, `?tempo=`,
  `?clock=manual`, `?seed=` and refusals apply with the machine knowing
  nothing. A foreign fact is derived into a column first. The row belongs to a
  `tab` or `device` entity — nothing keeps a server row's transitions — and
  other entities are reached only by effect. A chart on a region the tab
  cannot answer itself (a table read only from the server, a read the server
  computes) is refused at mount: render that list without a chart, and nest in
  each item a region of the row itself (`data-filter="id=eq.{id}"`) holding
  it. Over a `live` table, which the tab answers from its synced collection,
  nothing checks the durability: `writeLint` returns early for every other one
  and no other rule asks, so the chart mounts and writes its state there. A
  `check markup` rule would make it a build failure.
- **State names are the ARIA attribute's values** where one speaks the state,
  so one column is both the semantics and the styling hook.
- **Generated grammar is not vocabulary.** A spelling only a component writes
  (`<type>@<dom-id>`) may be ugly and change at will; one a human writes must
  survive the third case.

## The initial row

The entity owns the row's shape and the defaults of its other columns; a
chart declaring `context` is refused. `shell.yaml` carries literal defaults
under `schema.<table>.fields[]`, on each field's `default`: decoded SQL
quoted strings, numbers, booleans and null. Numeric defaults for `int64` and
`decimal` use exact canonical strings, as their row values do. SQL expressions
supply no terminal default.

With no `data-empty-row`, a singleton machine region requires a filter
pinning `id`. It binds those defaults, overlays the filter's equalities,
then its `field: initial`. An explicit
`data-empty-row` is the whole row, resolved against the enclosing row;
the terminal does not merge defaults into it. The machine's assignments
then write through the same row path as a reduce.

## How a chart runs

As an XState actor does: one event at a time from its mailbox, each run to
completion before the next, nothing awaited inside one. Gestures, timers,
observations, acknowledgements, refusals and the store's next rows are all
events in that mailbox.

- **The row is the store's.** A turn reads the chart's row as the store holds
  it now, its own writes included before the server has accepted them, and as
  the region's read selects it. After stating a write the chart takes no turn
  until the store holds it, which is local and quick.
- **Effects follow their own write** once the store accepts it, and hold up no
  later write. A write the store withdraws, however late, takes its effects not
  yet sent; its `sync_ack` and `refused` come back to the chart that wrote it.
- **Entry owns the state's resources.** Entering a state, by an arrow or by
  finding the row moved there, arms its `after` waits and starts its
  observations; leaving cancels and stops them.
- **A lifetime ends** with a closed attachment, a detached region or another
  row: what was begun in it and comes back later moves nothing.

## Effects

A callback cannot be verified, rolled back or replayed, so an effect is a
descriptor whose level says what can be claimed of it
([table](../REFERENCE.md#effects)).

- **`sync_ack` is the store settling, not the server agreeing.** A write
  settles when confirmed or when the 2.5 s acceptance window closes with it
  still queued (`settle`, `interpreter/data-sync.js`), so `refused` can follow
  `sync_ack`, carrying no `token`. A chart that must hear the no in every state
  draws `refused` at the root `on:`.
- **Store failures return through the chart.** An immediate error sends
  `refused`; a `NonRetriableError` carries `kind: "refused"`, and other failures
  carry `kind: "failed"`. Keep the draft in a browser-owned row and draw a
  retry arrow from the error state. Unknown effect operations and missing
  store methods remain program errors.
- **A compensable effect draws `refused`**
  ([the lint](../REFERENCE.md#effects)), since a chart deaf to the no has a
  zombie state by construction. The level is read off the effect's entity,
  whose durability `shell.yaml` carries, so the rule is total: an upsert onto
  an `offline` or `live` row owes the arrow whatever the chart says of
  itself, and a chart can say nothing — `effect.level` is not in the grammar.
- **A field's behaviour binds every write a chart states.** A field
  `shell.yaml` marks `outputOnly` (Google AIP-203's word, pronto's
  `#Field.outputOnly`) is the server's to set, so no assign, transition,
  empty row or effect writes it; one marked `immutable` is set when its row is
  created, so no assign, transition or `update` effect changes it.
  `check markup` refuses both (`behaviorLint`, `interpreter/lint.ts`), and the
  store drops an output-only value and refuses an immutable change before the
  optimistic row stands, which for a `tab` or `device` row is the whole of it.

## Gestures and cancels

The event vocabulary is the DOM's and the effect vocabulary ours; before
calling a wall a missing event, check which of the two it is.

- **Every cancel belongs to a gesture the markup declared** — a submit, a drag,
  a `data-key` keydown, an arrow answering a displacing type. The displacing
  set is closed ([the set](../REFERENCE.md#behaviour)) so growing it is a
  reviewed edit, and it holds only defaults incoherent to keep: an app menu and
  the UA's cannot both be what the reader asked for.
- **The cancel is the arrow's.** The default goes only where the standing state
  draws an arrow for the event, narrowed to this affordance or not, decided
  before any await, which `preventDefault` cannot survive. A keydown displaces
  only a roving key: a page scrolling while a tabstop moves is incoherent, a
  printable key is a reader typing.
- **Geometry is framed on the affordance.** Raw `clientX` loses the rendered
  position, where the menu clipped off the edge lives. The affordance's box is
  a frame the replay also renders: the surface anchors to it, `position-try`
  re-derives the clipping, and the app sees the quotient, never the divisor.
  Integer, because a replayed column should not be a float; measured only when
  a chart reads it, since it costs a synchronous layout.
- **A surface has one owner.** Standard HTML5 `popover` and `<dialog>` elements
  manage their top-layer presence and light dismiss natively, while invokers use
  `popovertarget` and `commandfor` to trigger them ([Native capabilities](native-capabilities.md)).
  An `auto` popover makes WCAG 1.4.13's dismissible clause the element's, so the
  terminal listens for no key ([the rules](../REFERENCE.md#behaviour)).

Keys and focus are [Focus and ARIA](accessibility.md).

## Time

A compartment with nothing endowed has no clock, so time arrives as an event
the terminal delivers — which is what makes confinement possible at all.
Every event carries `at`, the instant it happened on the terminal's clock, so
a leaf reads the time off the event it was handed and a replay reads the same.
An event raised during a turn carries that turn's. `{now}` enters only where
the terminal performs the write. A reduce's
[`then`](data.md#the-step-after) re-wakes it after a delay; a machine's `after`
is the relocated `invoke`, being in the state *is* the pending timer. Every
wait is the terminal's, so `?tempo=` scales it and `?clock=manual` holds it for
`__prontoClock.advance(ms)`, or `next()` to jump to whatever fires first.

A bundled page's cluster (mecha's
[browser platform](../../../libraries/mecha/docs/browser.md#drains-and-the-clock))
runs on the same clock. Under `?clock=manual` the screen exports it as
`heldTime`: the cluster's sweep of the app's schedules and its computations'
retries are waits `due()` lists with the label `{kind: "cluster"}`, `waits`
counts them, and `advance` fires the one that comes due; `next()` jumps to the
soonest and returns the entries that fired. A label with `periodic: true` is a
metronome, so a driver can tell one from a wait that ends. Its instant starts at
`?epoch`, or where the page loaded without one. The page's database reads the
same instant through `machine_clock()`, so a server row machine's `after:`
arms and fires on the time `advance` passes.

- **A reduce re-arming its own `then:` can double**: two chains find the armed
  phase and both re-arm. Carry a generation mark on the row, or use `after`,
  whose mark is the cancellation.
- **The mark cancels waits, not answers.** A `sync_ack` or `refused` from an
  attempt the chart has left lands in whatever state it stands in now, dropped
  only where that state draws no arrow for it or a guard compares the `token`.

## Bounded statecharts

SCXML runs to quiescence, which admits livelocks; TEA has no hierarchy and no
lifecycle cancellation. The terminal takes the middle:

- **No run-to-quiescence.** `raise` shares the reduce's
  [step cap](data.md#the-step-after). `always` and `onDone` hops within one
  transition throw past 10, the way a `raise` chain does past its cap.
- **A local timer never ends an inflight write**, nor does anything else a
  chart does: only the store's refusal withdraws one. So `after` moves into a
  nested pending state (`favoriting.delayed`, a degraded badge) while the parent
  keeps listening for `sync_ack`; a reader's `cancel` leaves the wait, not the
  write.
- **Parallel regions own disjoint columns** (`parallelLint`), so a write-write
  race is unrepresentable rather than arbitrated.
- **Final states chain lifecycles**: a hand's end starts the next phase through
  `onDone`.

## What stays provable

State is relational, modules run under SES with no ambient IO, guards are data
with literal params, and the entity supplies the row, which keeps an SMT
reading of a chart open: an invariant (`count >= 0`) under any order of clicks and refusals,
each guard's satisfiability (`UNSAT` is a dead arrow), a candidate list's
disjointness and coverage. No checker reads a chart this way, so an
unsatisfiable guard surfaces only as an arrow the walk reports never fired.

## Machine harnesses

Every check reads the chart and nothing else, from the emitted HTML: CUE tested
against CUE proves only that the parser read what the generator wrote, while
the HTML is the contract the reader touches, run the same however it was made.

- **The walk** (`test/walker.ts`, `omnishell check machines`) fires every arrow
  through the real interpreter on a Chinese Postman tour, one mount per region
  so a sibling's timer never comes due under another's walk, and replays the
  trace through XState's own `transition()`, which must land on the same field
  value. A never-fired arrow is an error. A guard param named after an event
  field says which event satisfies the arrow, so the walk synthesizes it; a
  chart reached only through an unseeded route param is advisory. If every
  chart is advisory, the app check fails its coverage floor because nothing
  was walked. A browser test can exercise the route-scoped chart against a
  real event.
  A passing run states its coverage on stderr: a line per chart with the
  arrows fired out of those it declares and those left unchecked with the
  reason, then the run's total.
  An `always` arrow's guard names the row that selects it in its literal params,
  and the walk writes them, as a fold would. A guarded event arrow is fired on
  the row as it stands first; one that row does not select is fired again after
  writing the guard's literal params that name columns of the row, along the
  route to its state too, and the columns are then put back, so a later
  candidate is not left shadowed. `"click@x": [{guard: {type: "row-is", params:
  {period: "ok"}}, target: "sent"}, {target: "open"}]` walks both candidates
  with no waiting state. A guard whose params name no column is not the walk's
  to satisfy, and its arrow is an error unless the seeded row selects it.
  Its `refused` stimulus enters through the same region delivery hook as a
  store rejection; dispatching a DOM event would miss that arrow.
- **Posing** (`test/storybook-battery.ts`, over every app from
  `test/universal-storybook.test.ts`) reaches a state without a transition,
  since state is a column: overlay the fixture seed on the entity's defaults,
  set `[field]: state`, mount under
  `handlers: false`, assert no store write — a story that mutated would drift
  every sibling baseline. Independent regions cost Σ|Sᵢ| frames, not Π|Sᵢ|;
  `includePairwise`, off in that run, pairs only a chart's first two regions,
  so interacting parallel regions are posed one at a time. It spends
  [fuel](automated-tests-battery.md#fuel), not wall-clock time.
- **The late acknowledgment** is driven through the interpreter by
  `interpreter/machine-v2-smoke.js` against a slow store.
  `test/outbox-simulator.ts` models the lifecycle as a queue no interpreter
  consults; only `apps/truco`'s tests drive it, and its `delayed` behaves as
  `offline`. A store adapter over it, handed to `mountScreen`, would let each
  app's `refused` and late-`sync_ack` arrows be walked the way the walk drives
  clicks.
- **Synthetic seeds** (`plugins/pronto/synthetic-seed.ts`): hand fixtures drift
  and random ones crash hydration on orphaned keys, so a seeded DuckDB query
  builds rows from `.pronto/facts.json` whose `_id`s name parent rows, reading
  only a CEL's enums and closed ranges, and keeps one member per `cur_`, `chk_`
  or `exp_` group reading true, so no posed row trips a set's one-current-member
  refusal. Run by hand; posing reads its committed `.pronto/seeds.json`.

## Rejected

- **Forms as the only mutation path** — two implicit states, no timeout, no
  coordinated rollback, nothing a checker reads; realworld's favourite fakes a
  lifecycle with a probe, two forms and sibling CSS.
- **`invoke`** — `after` is its relocation; the effect roster is the only `src`.
- **`sendTo`, `emit`, app actors** — addressed to someone else is a write
  observed through a read: recorded and lintable, never a message.
- **Actions naming JavaScript** — a chart is declarative only while its action
  vocabulary is closed and terminal-owned.
- **A per-app interpreter, `customElements.define`, shadow DOM** — every walker
  the interpreter has assumes one light tree.
- **`*` as a wildcard** — it would swallow `refused` and `sync_ack`.
- **Cancelling by event type** — one narrowed arrow would make a region inert.
- **Viewport pixels or fractions** — a resize makes any pinned viewport a lie.
- **A clock of CSS animations** — a `prefers-reduced-motion` sweep to `1ms`
  runs the table at infinite speed for readers who asked for calm, background
  tabs throttle it, `display: none` fires nothing, and `?clock=manual` cannot
  hold it. Motion is [Screen updates](screen-updates.md).
- **Inline DOM handlers** — the value stops being a declaration (what it hears,
  writes or names is unreadable) and stops being a reduce (it takes an `Event`).
- **The name `interestfor`** — it dresses our behaviour as a spec no engine
  ships.

## Keyboard observations

A keyboard event supplies `key`, the compatibility flag `modified`, and explicit boolean `shiftKey`, `altKey`, `ctrlKey` and `metaKey` fields to machine leaves and `data-on-keydown` handlers. `modified` is the OR of those four flags. These are copied scalar observations; the native event, DOM target and cancellation methods are not endowed. A component can distinguish Shift range selection from platform shortcuts while the terminal keeps synchronous cancellation ownership.

## Scroll observations

A `scroll` or `scrollend` event supplies `scrollY` and `scrollX` (integer parts per thousand of the scrollable range, `0` when there is no range) plus `atEnd` and `atStart` (booleans comparing the remaining block-axis distance against the element's computed `--scroll-reach` custom property plus `1px` to absorb fractional `scrollTop`). The terminal registers `--scroll-reach` as a non-inherited `<length>` defaulting to `0px`, so `rem` and `calc()` resolve to pixels before reading. `scroll` is coalesced to one delivery per animation frame on the terminal's mount lifetime; `scrollend` is native only (no quiet-interval fallback timer). Both are passive and gated on declaration: nothing is measured unless `data-on-scroll`, `data-on-scrollend`, or a machine arrow declares it. Because scroll events do not bubble, machine regions attach capture-phase listeners and set `from` strictly to the scrolling target's own `id` (never an ancestor's). `scrollLint` rejects `data-on-scroll` and `data-on-scrollend` without an `id`, and an un-narrowed machine arrow fails loudly on an unnamed scroller; narrowed arrows (`scrollend@listbox`) ignore unrelated unnamed scrollers.


## Component walk inputs

The machine gate mounts declared interaction components with the production
store over local fixture rows. Maintained projections therefore read the option
and output sources; empty derived seed arrays are not duplicated state. A bounded
component exploration sends real option and keyboard events, then removes and
restores a highlighted source row. Composition events originate on the input so
the interpreter receives the control value. The ordinary walker still checks
arrow coverage and replays the captured transitions through XState. This checks
those exercised paths, not all reachable component states. Other screen fixtures
retain their existing fake store unless they explicitly request a production
store mount.
