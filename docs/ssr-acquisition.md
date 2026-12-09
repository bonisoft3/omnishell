# SSR and browser acquisition planning

Status: proposed placement model. Current execution and admission are specified in [[renderer-lifecycle]], query
recovery in [[data#Query recovery]], and DOM adoption in [[screen-updates]].
Neither Calcite nor backend materialized projections is required by the runtime.

## Planning unit and inputs

A placement decision concerns a region instance, its required reads and
declared derivation inputs/outputs, its template/style identity, and its
authorization context. A generated region site becomes several instances when
rows expand it; lexical parenthood alone does not prove data dependency.

The model needs two independent orders:

- **Data dependency:** upstream inputs must be available before a dependent
  read or derivation can execute. A hydration pass is the ready frontier of
  that graph. Compatible demands in that frontier may share acquisition.
- **Presentation:** document order constrains what can be emitted or revealed.
  A region without enough information to determine its height blocks the
  following visible prefix. A declared, valid reserved height can allow later
  content to paint when the adapter can fill that reserved region later. Data
  acquisition may proceed beyond that visual boundary. A byte stream alone
  cannot replace an already emitted placeholder; deferred filling is a distinct
  renderer capability, not something height metadata supplies automatically.

A region's eligibility is the intersection of dependency readiness, policy
eligibility and presentation readiness. Knowing its data does not prove that
the renderer has applied it; DOM application completion remains a renderer
event. No independent invalidation walker or second lifecycle is introduced.

Release-time inputs are route eligibility, read bounds, durability, declared
dependencies, layout reservations, code/style identities and target capabilities.
Online inputs are local query coverage, carried-read availability, freshness,
current identity, connectivity and the currently requested route. Future
branch probabilities, row cardinalities and byte estimates are cost inputs,
never substitutes for these correctness facts.

## Candidate execution choices

| Navigation situation | Initial presentation | Remaining work |
| --- | --- | --- |
| Cold direct visit | Eligible SSR content, or the declared loading document | Adopt DOM and matching carried reads; acquire missing bounded data and establish live subscriptions. |
| Cached document | Immediately paint the compatible cached release | Revalidate; do not treat stale carried data as fresh coverage. |
| Warm in-app navigation | Render from available local query results | Acquire uncovered predicates and revalidate according to the existing lifecycle. |
| Offline revisit | Use authorized retained assets and data | Defer network work; do not manufacture completeness for a partial local result. |

The conservative initial policy keeps current route-level SSR. A future partial
SSR candidate must include the transitive dependency closure of its selected
regions and a safe presentation cut. Regions deferred to the browser retain
the same query semantics. A cold-page SSR saving does not justify paying that
work again on every warm SPA navigation.

Within each pass, partition acquisition by authorized collection/source and
backend capability, then use the existing coalescer. Durability influences
availability, freshness and maintenance, but does not itself permit combining
different shapes or security contexts. One pass need not mean one request;
pagination bounds and dense responses can require several.

## Hard constraints before cost

1. Public cached SSR must not contain device-user or signed-in private data.
   A device user remains device-bound. Reuse across identity changes requires
   the existing authorization lifecycle; subject-scoped coverage is not public.
2. A cached unit must be internally coherent under its declared source
   contract. An accepted shape `up-to-date` marker can establish that shape's
   coherence; unrelated markers do not prove a shared database transaction.
   A repeatable-read snapshot is a stronger, separate target capability.
3. If dependency discovery changes a cacheable render's inputs, replay its
   complete affected query unit rather than merging results from different
   passes. Nonconvergence refuses cache publication. The planner must verify
   that the chosen adapter can enforce this, not infer it from an inventory.
4. A visible browser screen may temporarily mix revisions while revalidating.
   That permission does not authorize caching those revisions as one coherent
   unit. Stale display, query coverage and cache admission are separate facts.
5. Preserve each query's ordering, limit, pagination sentinel and error
   behavior. Do not remove bounds merely to lower request count.
6. Adoption requires compatible release/template and query identities. SSR
   rows do not by themselves prove live coverage, subscription readiness or
   completion of DOM updates.

## Physical-plan research

### Prepare offline, evaluate online

The intended home for structural screen planning is release preparation, not
generation or the fast development asset build. A target-independent plan can
contain query templates, declared dependency edges, compatibility constraints
and presentation barriers. Target-specific lowering selects supported SSR cuts,
transport operations and budgets. Development may execute the same declarations
directly without paying for release optimization.

The browser binds that prepared plan to route and row instances, authorized
shape instances, local coverage, freshness and cancellation. These facts cannot
all be known at release time. Evaluate their deltas through a prepared relational
graph rather than running a general optimizer on navigation. A static region
site is not a runtime row instance, and a transport batching turn is not a causal
hydration frontier.

The acquisition executor uses one completion promise per queued wave. New
acquisitions wait for that barrier and then recheck coverage; individual callers
still settle independently.

Browser view ownership uses the engine's existing subscriber lifecycle directly,
preserving views held by direct engine subscribers without a duplicate
reference count. Screen-level named-read holds still exist; replacing them
remains a separate integration, not a reason to retain two view-lifetime
authorities.

The experiments distinguish a proof about a remote relation from a merged local
view: a schema-excluded draft ID can avoid remote acquisition while a local or
optimistic matching row must remain visible. That optimization requires a
validated, current backend constraint certificate. They also require a settled
dependency manifest and matching applied-capture receipts for cache admission;
an incomplete set of discovered regions cannot certify itself. Replay records
batch boundaries as well as row changes to preserve effect decisions.

A screen may eventually consume maintained backend projections rather than
independently acquiring every source table. `pg_ivm` projections would be an
acquisition and latency/space optimization, not a correctness requirement for
`live` or `offline` durability. Ordinary views can serve request-only queries;
a synchronized projection needs a maintained, change-producing source. Partial
projections can feed several synchronized collections, with TanStack DB/db-ivm
joining and demultiplexing them into region inputs. Electric remains the
transport, not the renderer's query/lifecycle contract.

The proposed planner must account for both upstream dependencies and downstream
presentation boundaries. Scope, authorization and hydration moment must be
explicit plan inputs; shared upstream data alone does not prove a safe render
or cache boundary. Declared outputs, branch probabilities, cardinalities and
byte estimates could guide normalized-versus-projected storage choices across
offline planning and online scheduling. They are not implemented cost inputs.

Calcite belongs to candidate offline planning; exploring Feldera/DBSP's optimizer
or relational analysis through existing engines remains a research direction.
No backend projection deployment, automatic boundary derivation, executable
screen planner or code/CSS-as-relations model is adopted by this runtime.
Code-delivery and content-address optimization remain separate future work;
[[acquisition-release#Next boundaries]] identifies the unfinished dev/release split.

## Cost and measurement

Compare feasible candidates using a cost vector rather than one uncalibrated
score: time to useful content, time to interaction, layout shift, critical
network round trips, HTML/data/code bytes, server query/render work, browser
work, and retained storage. Product budgets such as Lighthouse performance
are constraints to measure, not properties implied by fewer requests.

For a dependency DAG, the completion estimate for node `v` is
`finish(v) = max(finish(inputs(v))) + acquire(v) + evaluate(v)`.
Acquisition includes queueing and transfer; a shared request is charged once
to its participants. Presentation completion also waits for the preceding
unresolved layout boundary and DOM application. Streaming adapters can expose an earlier safe prefix. A completed-document
cache hit has different costs from a fresh streaming render; measure them
separately, including queue time before the first prefix becomes available.

SSR can shorten the browser's critical path while increasing server work and
shipping both HTML and data. Warm local rendering can avoid that transfer.
Cache hit rates and navigation probabilities determine how often either wins;
do not assume them or optimize the sum of independent region latencies.

Record separately for each target and navigation mode:

- SSR response status, cache state, response timing, compressed transfer size,
  rendered HTML size, carried query keys and carried-data bytes.
- Browser requests by assets, identity, `/crud`, shape acquisition and long
  polling; distinguish carried/local reuse from missing-data acquisition.
- FCP, LCP, CLS, blocking time, region readiness and observable interaction.
  Lighthouse navigation scores characterize a page load, not warm SPA latency.
- Query/region output equality, errors, pagination boundaries, subscription
  updates and identity transitions alongside performance numbers.

Lighthouse runs need pinned tooling, declared mobile/desktop settings, repeated
fresh browser storage, recorded server-cache state and no concurrent build or
visual-test load from this experiment. Local Docker scores are lab evidence,
not production field measurements or proof of a performance improvement
without a comparable baseline. Serve the document, asset import map and CSP
from one matched build: an independently replaced renderer can otherwise
carry an import map rejected by the previous web image’s CSP hash. Include
browser console and policy errors in pageview validation, not only uncaught
exceptions and HTTP status codes.

The next implementation step is instrumentation of these existing events and
comparison of explicit policies. Automatic placement requires trustworthy
dependencies and target capability binding first.
