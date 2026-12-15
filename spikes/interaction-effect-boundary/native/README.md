# Native Pronto combobox: a maintained view and a chart

Status: executable standalone feasibility prototype, not production adoption. Run `npm run test:native` from [[../README|the parent spike]]. `CUE_BIN` may select the CUE executable; the recorded build used CUE 0.16.1 in a temporary isolated module because the enclosing repository declares a newer language version. This is not the full Pronto generate/check gate.

The [[../../../../pronto/PHILOSOPHY|Pronto philosophy]] suggests a different decomposition from adapting React behavior: move facts through IVM, transform plain data with pure code, and declare lifecycle invariants as a chart. The candidate now has no React hook owner, React Stately state or source-extracted React Aria handlers. React Aria remains an independent browser oracle.

## Actual engine boundaries

[[contract.cue|CUE is the source]] of the component input/output/lifetime contract, shared runtime admission bounds, and the chart. The build exports [[program.json|that data]]; the runtime does not maintain a second handwritten chart. Options have stable keys, labels, disabled flags and explicit order; the bound value is nullable; `commit` is the only semantic output; interaction state lives only for the mounted tab view.

[[engine.js|The engine]] uses the repository-pinned TanStack DB 1.0.0-rc.1.4 and its db-ivm 1.0.0-rc.1.2 dependency. This isolated npm fixture uses the published package, not Mecha's transport patches. It uses public local-only collections, public live queries, indexes and mutation methods. There is no private scheduler call.

There are two base collections: options and one canonical interaction row. The row contains phase, draft, bound/optimistic value, highlighted key, focus, show-all intent, revision and current serialized effects. Candidate visibility, enabled candidates and deterministic order are maintained projections. No second mutable React/XState snapshot owns interaction truth. The existing Omnishell `Statechart` wrapper reconstructs a pure XState transition from this row on every turn using the repository's XState 5.32.6 bundle.

Literal filtering uses public `QueryBuilder.fn.where`, calling a pure `toLowerCase().includes()` predicate. `%` and `_` are literal input and tested. The predicate executes inside the engine-maintained graph, rather than a handwritten invalidation/subscription walker. Functional predicates are not expression-optimized; this is acceptable for the declared maximum of 100 local options. This filtering is not locale/diacritic-equivalent to React Aria's internationalized filtering.

[[transforms.js|The predicate, guards and reducers]] are plain pure JavaScript and run in SES in the browser. Their browser authority probe reports no document, window, fetch or timer globals. They were not Jessie-linted, so they are not described as Jessie-verified programs. TanStack DB, XState and the host adapter remain trusted code. Their data crossing into transforms is copied; predicate arguments are scalars. SES does not bound CPU consumption.

## One synchronous turn

The trusted host copies an input observation and supplies its captured owner lease. The engine validates the event, reads published candidates, runs the chart, and writes the single next interaction row through the public local-only mutation path. Views publish before the call returns in the tested pinned engine. Each nonempty projected row carries the canonical revision; runtime assertions reject an observed revision mismatch. Empty-result synchronous behavior is covered by tests, not a universal future-version timing theorem.

A turn returns a frozen serialized effect receipt with owner, projection epoch and revision. The host applies cancellation in the native event turn. Before any effect is applied, the engine checks receipt freshness, exact agreement with the canonical row's effects, monotonically applied revision, and current eligibility of committed keys. Replaced and in-place modified receipt attempts are rejected. No typing/query event makes a backend request.

Owner leases, projection epochs and last-applied revisions are custom coordination metadata, not additional copies of essential interaction state. This remains coordination code; neither IVM nor XState removes the need to admit browser observations or apply browser effects.

## Explicit policies and evidence

[[test.mjs|Engine tests]] and [[results.json|results]] establish the bounded policies:

- Highlight identity survives reordering. Removal or disabling clears the highlight; a later Enter cannot commit that stale option.
- Removing a selected option preserves the admitted value and emits no user clear. Input validity and eligibility for a new commit are different.
- External admission updates displayed text without echoing a commit.
- Clearing a selected input emits nullable commit, except while composition is active; composition end resolves the clear. Enter during composition does not commit.
- An option mutation invalidates an earlier effect receipt. Missing/stale owners, unknown events, malformed input, unknown initial/admitted values and injected option fields are refused.
- Disposal revokes the owner and cleans up its collections/subscriptions.

[[browser-test.mjs|Browser comparison]] runs shipping country, reviewer and time-zone cases against the original React Aria authors. [[browser-results.json|Results]] cover filtering, active-descendant highlight, Enter commit, Escape revert, external admission, nullable clearing, disabled pointer activation and keyboard skipping, enabled pointer selection, focus and teardown. Additional native browser checks cover reorder, disable and composition. These are six bounded reference/candidate cases, not complete compatibility.

The generated chart walker uses the emitted chart and actual Omnishell/XState transition interpreter. It visits 53 distinct sampled contexts, traverses all 27 declared edges and exercises a commit guard refusal. It found an impossible closed-state commit edge, which was removed from the source chart. Its candidate data is a supplied finite fixture; it is structural bounded transition coverage, not exhaustive DB/DOM product-state reachability, a formal proof, or Pronto's full Chinese Postman test battery.

## What became simpler, and what remains

The native candidate removes the React hook-lifecycle bridge, public-hook facade, three source-extraction patches and dependency-private behavior coupling. It replaces those with an explicit CUE chart, maintained relations and a small behavior reducer. That is a structural simplification and gives generated transition coverage. It is not a demonstrated performance win or a claim that all custom code disappeared.

Current source sizes, counting compact physical lines rather than complexity:

| Piece | Lines | Responsibility |
|---|---:|---|
| CUE contract/chart | 51 | Inputs, bounds, lifecycle and transition inventory |
| Engine | 50 | Collections, views, admission, turns, receipts and cleanup |
| Pure transforms | 31 | Filtering and reconstructed interaction behavior |
| Browser harness | 33 | Reference setup plus trusted DOM/event/effect adapter |

Several lines contain multiple statements. The native candidate now owns its reconstructed keyboard semantics; React Aria no longer supplies them. The oracle and chart tests make that responsibility visible rather than eliminating it.

The host currently writes DOM with ordinary APIs and `replaceChildren`. It is not integrated with Omnishell's metadata renderer, app-wide replay or component distribution. The three native data fixtures are normalized test inputs, not proof that the whole React Aria authoring grammar has been adopted natively. No performance comparison is claimed.

Popup positioning/outside dismissal, blur/Tab commit, full ARIA/announcements, focus restoration, locale matching, true IME sessions, dynamic label-renaming policy, paging/incomplete sources, multi-widget identity and broader accessibility/browser conformance remain unqualified. The browser reference can leave global announcer nodes after teardown; candidate announcements are absent. The next useful adoption step is to connect this bounded model to native renderer bindings and the existing app machine-test machinery, preserving the independent oracle.
