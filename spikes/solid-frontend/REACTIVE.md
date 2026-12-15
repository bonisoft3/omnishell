# Unchanged Solid compilation with admitted snapshots

Status: positive host-level expression spike; **not** an integrated replacement
for Omnishell's renderer. [[SLOT|The interpreter-owned leaf follow-up]] tests a
narrow real lifecycle integration and its safety limits. [[README]] records the independent generation-only
frontend, which already executes through the full interpreter. This round changes
no shipped renderer or compiler code.

## Result

Ordinary field, computed and conditional JSX expressions work with the unchanged
Solid 2 compiler and universal runtime. A small host can publish immutable region
snapshots explicitly, flush Solid synchronously, reject host mutations outside
that turn, and hide actual DOM nodes behind opaque handles. No symbolic evaluator,
expression rewrite, custom parser or inferred data dependency graph is needed.

That does **not** give the existing renderer's complete contract for free. Solid
owns reconciliation for ordinary `<For>`; the current Omnishell body-renderer API
cannot host interactive regions, and does not adopt arbitrary SSR element trees.
Those are demonstrated boundaries, not a claim that further integration is
impossible.

## Reproduction

After the [[README#What ran|pinned installation]]:

```sh
npm run test:reactive
```

Ten passing tests include explicit negative controls. The rejected autonomous
signal test intentionally reports Solid's `REACTIVITY_HALTED` diagnostic. It runs
in its own test process so the halted scheduler cannot invalidate later evidence.

`compile-reactive.mjs` applies the pinned Solid plugin directly to `reactive.jsx`.
There is no authoring AST validator or expression transform in this path. Esbuild
0.28.2 bundles the unchanged compiler output and runtime for the SES experiment.
The ordinary host tests use Node's `--conditions=browser`: Solid's default Node
export is its SSR implementation and did not react to published snapshots.
Testing that default would give misleading scheduler results.

This round required a 104-line custom host, including opaque-handle mapping, snapshot copying,
turn guarding, property/event handling, disposal and conversion to descriptions.
The compiler/bundler invocation and SES entry added 26 lines; [[SLOT]] records
the subsequent integration additions. This is a bounded
fixture, not an estimate of a production adapter. Generated files are ignored.

## What the tests establish

| Case | Observed result and scope |
| --- | --- |
| Ordinary `{props.snapshot().title}` | Updates when the host publishes a snapshot. No string binding syntax is needed. |
| Computation and conditional | A sum over player goals and `show && <strong>` update through compiler-created reactive expressions. |
| Held/unpublished inputs | Changing the caller's candidate data and yielding does not publish it. Copying/freezing prevents aliases mutating the admitted snapshot. |
| Keyed `<For>` | Solid 2's `keyed={player => player.id}` preserves host row nodes through immutable row updates and reorder. |
| Nested declaration | A goal slot's `data-live`/bounded filter and node survive the parent update. No actual nested store subscription runs in this host. |
| Command | A click dispatches once into the real `Statechart` helper and changes its state. This is not the interpreter's store/outbox path. |
| Disposal | Old button callbacks stop dispatching; publishing a query result after disposal throws before host mutation. |
| Out-of-turn local signal | An ordinary callback that sets its own Solid signal and flushes is rejected by the host; Solid halts reactivity. This is fail-fast, not scheduler recovery. |
| Opaque handles | A callback trying to assign directly to its JSX node fails because that value is a frozen handle, not a DOM node. |
| Existing renderer seam | `renderInto` rejects interactive/nested-region descriptions; even permitted prose replaces SSR elements and subsequent changed subtrees. |

The host document is detached. “Admitted” here means the host's explicit
`admit(snapshot)` call, not a hook wired into Omnishell acquisition charts. No
claim about full interpreter scheduling follows from these host tests. Admission
is local to one host/region; no new whole-browser coherence constraint is implied.
The generation-only suite still provides separate full interpreter evidence.

## Actual SES boundary

The tests call the repository's real `evaluateCaged`, which installs its vendored
SES and performs lockdown. Bundled Solid and generated component code evaluate in
that compartment; the same keyed updates and dispatch work there.

With no additional endowments, mounting fails because the adapter calls
`structuredClone`. Endowing only that reaches Solid's required `queueMicrotask`
and fails there. Explicitly supplying both permits execution. `document`, `fetch`
and `process` remain absent from the compartment's ambient globals.

The trusted entry receives a document and a dispatch capability from the test.
Component code receives only immutable snapshots, dispatch and frozen
presentation handles. The private WeakMap maps those handles to nodes; compiler
host operations unwrap them. A direct DOM-mutation attempt is tested inside SES
as well as outside it. A raw-node host would grant DOM authority through JSX
results; SES does not revoke capabilities that a host gives away.

This is **not** a proof that arbitrary generated JS is Jessie-safe. It uses the
platform-code `evaluateCaged` seam, not successful validation through the existing
renderer role/fuel batteries. There is no proof of purity, termination, bounded
allocation, arbitrary callback safety or complete capability confinement.
`queueMicrotask` is explicit scheduling authority. Local signal writes remain
possible in source and are rejected only when they try to mutate outside a host
turn. Restricting source/import capabilities or designing a deliberate event
protocol is still required; the compiler supplies neither policy.

## Ownership, without ambiguous claims

| Concern | Owner in this spike | What an integrated design must decide |
| --- | --- | --- |
| Remote/local data, query plans, declared reads/writes | Outside this host; supplied snapshots | Keep current Omnishell/TanStack ownership and connect actual admitted region passes. |
| Derived field/computed/conditional evaluation | Solid reactive graph | A useful reuse opportunity; must not subscribe directly to unrestricted live collections. |
| Keyed player list | Solid `For` and universal reconciliation | To keep IVM as list owner, delegate declared list slots to Omnishell instead of also running `For` over the same rows. |
| Host-node mutations | Universal runtime, gated by adapter | Keeping final DOM authority in Omnishell needs a richer existing-operation/handle boundary. |
| SSR element adoption | Not implemented | The existing body-renderer seam does not supply it. |
| Goal-region lifetime | Metadata only | The real interpreter must own attachment, acquisition, disposal and nested hydration. |
| Application command | Explicit callback into `Statechart` in test | Connect the existing declared event/write path; do not grow a second outbox. |

The attempted description bridge reuses actual `renderInto`, not a mock. Its
allowlist intentionally refuses `data-*`, buttons and other interactive authority:
a prose renderer must not forge a region. Relaxing that guard to make the spike
pass would change a security contract. Its implementation also deliberately
replaces changed bodies. Feeding a Solid-maintained tree through it adds Solid's
reconciliation before body replacement, losing the benefit and SSR identity.
No new differ or second keyed reconciler was built to hide that mismatch.

## Recommendation

Expression lowering is feasible without building a compiler. The remaining work
is an explicit renderer ownership contract, not expression analysis. If pursued,
try **one per-row presentation slot**: Omnishell owns keyed rows and nested region
slots; unchanged Solid output operates on opaque presentation handles inside a
row; command capabilities enter the existing statechart/outbox. That would require
an actual interpreter hook for creation, admission, SSR adoption and disposal,
and a deliberate rule excluding ordinary `For` from those IVM-owned lists.

Do not adopt this host as a production renderer or claim unrestricted Solid
compatibility. It removes no existing implementation and proves no performance
win. It shows that familiar reactive expressions can be reused, while identifying
exactly why a tiny custom DOM renderer alone does not preserve all the renderer
work already done.
