# Interaction sessions and familiar drivers

Status: parked research and branch-local integration; not approved for production adoption.

The boundary under test separates admitted application rows and semantic commits from transient interaction. Draft text, navigation and focus can stay tab-local. Focus leaving a region does not necessarily commit. Familiar existing drivers are useful only if their lifecycle and authority fit this boundary.

| Probe | Reuse | Evidence and remaining boundary |
| --- | --- | --- |
| [[bootstrap/README|Bootstrap]] | Native tab markup and pinned Bootstrap keyboard handling | Scoped tabs with row replay and route cleanup. Stock modal disposal leaves document scrolling locked after navigation. |
| [[four-library-probe/README|Cross-library integration]] | Four destination comboboxes, plus Basecoat and Vercel menus and date pickers on the packaged route | Compare live rows, repeatable commands, stored choices, screen cleanup and rendering-policy compatibility. |
| [[effect-boundaries/README|SDK effect boundaries]] | Observe the existing SDK compositions and classify effects | Executable document-mutation and focus probe with negative policy checks. Editor descendants, IVM option rows and named document services are distinct; this is bounded conformance evidence, not confinement. |
| [[date-range/README|SDK calendar range]] | Vendor calendar behavior and existing value binding | Complete-pair commits, transient incomplete selections, keyboard limits and disposal work in an isolated browser probe. SDK owns the calendar subtree; declared pair-valued bindings and presentation ownership remain unadopted. |
| [[authoring-comparison/README|AFTERHOURS fresh-author pilot]] | Same brief, three fresh authors, no coaching | All three apps pass 7/7 independent checks. The surfaced SDK was adopted without custom keyboard/focus code; no time advantage. Blind visual preference: React, SDK, current Omnishell, with all judged polished. |
| [[ariakit-host/README|Complete Ariakit host]] | Actual React combobox in a trusted leaf | Brings React/React DOM and owns widget DOM; candidate passes 9/10 browser cases with synthetic composition unresolved. Not adopted. |
| [[store-drivers/README|Vercel and Ariakit stores]] | Unchanged public model APIs inside SES | Ariakit navigation runs through the actual packaged chart/renderer: 1,280 model comparisons and 16 browser checks pass. No net simplification or full-widget reuse claim. |
| [[stately-machine/README|Stately session chart]] | Public selection/range model inside SES, chart-gated host lifecycle | Executable delegation probe; detached React lifecycle, admission/remount and callback authority remain explicit costs. Not production restricted-chart integration. |
| [[tabster-packaged/README|Tabster with packaged controls]] | Original machines plus alternative physical-focus host | Separates policy compatibility from navigation, selection and removal. A legitimate alternate focus model does not imply feature parity. |
| [[tabster/README|Tabster]] | Existing focus grammar and navigation engine with actual Omnishell renderer/store | Eleven Chromium cases pass, including store-driven panel removal and twelve disposal cycles. Trusted DOM host; no general cancellation or accessibility proof. |
| [[zag/README|Zag vanilla combobox]] | Original machine, collection, connector and prop spreading | Five positive interaction checks; a sixth assertion reproduces queued focus reclaim after disposal. Isolated driver, not actual renderer integration. Lifecycle blocker remains. |
| [[table/README|TanStack Table]] | Existing row-model and controlled-state API | Four core/SES tests and one browser SSR/adoption test pass. Stock SES binding requires queueMicrotask; the zero-endowment probe substitutes an explicit synchronous scheduler. |

## Philosophy and decision evidence

[[../../../pronto/PHILOSOPHY|Pronto philosophy]] favors maintained data, pure transformations, declared invariants and tests generated from those declarations. The packaged components already realize that structure with the normal store, machine interpreter and maintained projections. Familiar syntax should improve authoring without moving their semantics into an uninspectable per-app runtime.

The [[templates/README|template-driving comparison]] demonstrates build-time decoration of packaged controls with zero added runtime implementation and 32 passing generated mutation-interleaving executions. Runtime Lit class/title interpolation also works in an isolated Chromium leaf but exposes a LinkeDOM hydration incompatibility. The branch now implements an opt-in HTML option-slot declaration in the normal component generator; the contract lives in [[../../../pronto/docs/interaction-components|the component guide]]. Packaged behavior remains unchanged. Runtime Lit and Stately remain distinct options with additional ownership and verification costs.

## What this suggests

Use established libraries at the boundary they already expose. Tabster can replace focus traversal while native inputs own editing. It does not replace selection semantics. Zag preserves a familiar component driving interface but its DOM effects require trusted execution and stronger cancellation before region-lifetime qualification. TanStack Table exposes data transformations independently of a UI renderer; that is a different and potentially cleaner integration boundary.

Do not turn these into a new universal component DSL or a claim that vendor DOM code is confined. A subtree is not a security capability. A stopped machine does not necessarily revoke scheduled effects. An output gate can reject late application commands without stopping a late focus action.

Omnishell still owns declared writes, current-row validation, admissions and screen disposal. The integration owns translating the established driver's output into those contracts. Behavioral tests remain necessary; existing statechart-generated coverage does not automatically cover arbitrary vendor behavior.

## Discoverability is part of the boundary

Mirror booleans are an example of avoidable authoring work: existing `data-project` equality derives `aria-pressed` from a selection field. The Tabster probe checks literal and enclosing-row comparisons and verifies that derived flags are absent from stored rows. The root authoring guide now shows this operation. See [[../../REFERENCE|Binding vocabulary]], Derived columns.

A reusable driver must make both the familiar API and its admission/commit rules visible at the authoring entry point. Merely publishing a component catalog does not establish that authors will find or correctly customize it. The earlier [[../interaction-effect-boundary/README|effect-boundary experiments]] remain relevant to the safety boundary.

## Template and state-model reuse

The [[../lit-frontend/README|restricted Lit probe]] and [[../interaction-effect-boundary/stately/README|SES React Stately probe]] test complementary boundaries. Lit gives authored functions a familiar template value; Stately supplies existing selection/model semantics through public methods. Neither supplies the missing interaction host by itself.

The Lit probe reused actual Lit rendering inside Omnishell-owned leaves. Template code received an approved `html` helper and immutable data; a trusted adapter rendered opaque results. The initial probe admitted child text and restricted nested templates. The subsequent [[templates/README|template-driving probe]] adds opt-in class/title interpolation and compares it with build-time package decoration. Event handlers, refs, directives and template-authored controls remain refused. Chromium leaf hydration passes; LinkeDOM attribute hydration is a characterized failure. Copying the spelling while targeting the Omnishell renderer instead would introduce a different template backend; it is not the proven adapter.

The Stately probe reused an unchanged public combobox hook inside SES, with a narrow React facade and a trusted detached React root for lifecycle. It did not implement keyboard interpretation, focus or complete ARIA behavior. Passing that hook through SES proves a useful bounded state-logic seam, not that arbitrary React Aria or authored callbacks are confined.

A possible composition is familiar approved templates for presentation, an explicit state driver (existing Stately where qualified, or native machines), and a shared trusted focus/interaction host. Application reads and semantic writes stay declared. Dynamic properties should be derived from the driver or existing view projections, not stored mirror flags. This is a research direction, not an adopted combined API; the three pieces have not been qualified together. In particular, Tabster focus traversal does not fill every gap between Stately and React Aria.

## Fresh-author evidence

The [[../../../../experiments/ui-authoring-slots/RESULTS|fresh-author comparison]] preserves the failed Pronto attempt, its assisted recovery, the corrected actual-shadcn baseline and independent checks. The initial guide was insufficient to make this author choose packaged behavior. The guide now leads with complete binding and styling steps; that documentation change has not yet been validated by another fresh author. No expanded template grammar or combined vendor runtime follows from the comparison.

## Parked direction: familiar library adapters

The intended author experience is a familiar modern component library plus an
Omnishell declaration of admitted inputs, semantic outputs, ownership and
lifetime. Pay the adapter cost once per behavior engine, rather than requiring
every app author to reconstruct keyboard, focus and accessible composition.
Preserve upstream anatomy, names, variants and styled defaults where semantics
match. Familiar spelling without matching behavior is not compatibility.

Two layers are distinct. A framework adapter connects upstream state,
subscriptions, props and lifecycle to Omnishell. A capability adapter restricts
browser effects and revokes authority when the mount ends. The former does not
establish the latter: a native node exposes document authority, a shadow root is
not a sandbox, and cancelling output does not cancel deferred focus.

The next confinement experiment should move one complete upstream behavior
subsystem into SES with narrow, revocable endowments: scheduling, projected
events, numeric geometry, declared focus/scroll targets, announcements, resources
and owned DOM operations. No native node, event, document or window may cross.
Opaque stable part handles could preserve a small familiar method surface, but
a general DOM emulator would be a different and much larger project. Reuse
upstream effect/environment seams; small maintained patches are acceptable.
This is a proposed experiment, not evidence that arbitrary vendor code is safe.

Zag is the strongest second-engine candidate. Its
[framework adapter guide](https://zagjs.com/guides/framework-adapters) explicitly
supports extending the nearest existing adapter; the vanilla subscription
adapter is the initial candidate for Omnishell. Preserve its transition helpers
and effect ordering rather than building another interpreter. The existing Zag
probe still reproduces queued focus after disposal, so an adapter alone cannot
close qualification. Ark UI's framework surfaces suggest a familiar component
anatomy over that backend; no Ark compatibility is currently claimed.

Shadcn-style collections are a presentation and distribution layer above these
behavior engines. Cross-framework ports need not share one runtime:
[shadcn-svelte](https://www.shadcn-svelte.com/docs) uses Bits UI, while
[shadcn/ui's registry](https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/README.md)
contains separate Base UI and Radix sources. An Omnishell collection could retain
familiar compositions and styling over a qualified backend, but that would not
make arbitrary React/Svelte component source executable unchanged. Extending a
Solid or Svelte adapter is worth testing only where it reduces integration code
without importing conflicting DOM ownership or rebuilding its runtime.

Acceptance on resumption: preserve upstream behavior in a nontrivial component;
keep the host layer small; verify revocation at effect execution, not only
scheduling; use upstream examples as differential tests; and repeat fresh-author
comparisons for discovery, customization and visual ambition. Do not substitute
component counts or equivalent-looking ARIA attributes for those checks.

### Resume boundary

The compiler, SDK tag catalog, browser bundles and Margin foundations route
include autocomplete as profile 39. The [[../../../pronto/docs/interaction-components|component guide]]
describes its text binding and suggestion ownership. The three capability proofs
remain isolated experiments. The next adoption decision is whether to extend
the SDK integration or qualify a second behavior engine.

The parked machine-battery witness expansion also needs compatibility work:
`machine-battery-inputs.ts` rejects valid literal equality filters on UUID,
int64 and date fields. It was not included in the standalone fixes PR. Its
existing green tests do not establish compatibility with every existing field
domain; retain those cases as required regressions before adoption.
