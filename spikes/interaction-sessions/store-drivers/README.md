# Existing store drivers

Status: experimental; no production adoption.

This probe compares public model APIs from pinned Vercel UI SDK and Ariakit packages, bundled unchanged inside SES. Run `npm ci` then `mise exec -- npm test` here (the integration build needs the repository Deno toolchain). [[results.json|Recorded output]] reports the executable observations. These are model smoke tests, not browser accessibility tests or a complete capability audit.

## Findings

| Candidate | Reused unchanged | Boundary still owned by Omnishell |
| --- | --- | --- |
| Vercel UI SDK `createSelection` | Selection, range anchor, disabled-item exclusion, external selection resetting the anchor | Admission, semantic commit validation, keyboard interpretation, rendering, focus, session revocation |
| Ariakit `createComboboxStore` | Store initialization/disposal, value setters, open state and next-item calculation skipping disabled rows | Input/event interpretation, DOM and ARIA bindings, admission, semantic commits, capability restriction and session revocation |

Vercel's selection probe works without additional endowments. Its bundle including the fixture is 2,879 minified bytes. Ariakit's probe needs `queueMicrotask` and an explicit component ID; otherwise its generated ID uses `Math.random`, which default SES disables. The fixture supplies an ID rather than inventing randomness. Its bundle including the fixture is 25,519 minified bytes. These figures are not complete-widget production costs and are not performance comparisons.

Ariakit's current replacement for deprecated `@ariakit/core` exposes the store through `@ariakit/components/combobox/combobox-store`, with lifecycle from `@ariakit/store`. No React root or hook interpreter is involved. The fixture provides value-only item records and explicitly supplies rendered item order through public state. This is an integration responsibility, not evidence that the package infers Omnishell DOM order automatically. Selection is set explicitly; the probe does not establish keyboard-to-selection or ARIA parity.

Both models retain usable commands after cleanup. Cleanup removes subscriptions/lifecycle work; it is not capability revocation. The fixture deliberately verifies that retained commands can still change state. A production session must prevent those changes from reaching application state after disposal. The scheduler is drained after the synchronous scenario; this does not establish live browser scheduling or all batch-derived state semantics.

## Endowments are allowed

Zero endowments are not the acceptance criterion. An endowment is appropriate when its authority and observable effects fit Pronto's contract. Existing patterns such as Intl make this distinction important. A vetted scheduler, explicit IDs, immutable admitted rows and validated output functions may be legitimate capabilities.

For a scheduler, qualify ordering, disposal, pending callbacks and replay requirements. A raw callback queue in this test is only a controllable experimental clock. It is not a production cancellation implementation. Bound execution and denial of service remain separate concerns; SES does not provide CPU isolation.

Raw DOM nodes are materially different: ownerDocument, parent traversal, event targets and methods can expose authority outside the component. Ariakit's full store includes eleven element setters in this fixture. Vercel listbox source attaches focus listeners, reads ownerDocument and calls focus. Passing those objects through unchanged would enlarge authority. A vetted host may own those operations while model code receives values; this still requires testing the resulting behavioral division.

## What familiarity survives

Ariakit gives us familiar setters and navigation methods, with a simpler lifecycle than the tested React Stately hook adapter. It does not make existing Ariakit React JSX copy-and-paste compatible with Omnishell. Its DOM-facing components implement behavior absent from the bare store. A familiar store vocabulary is useful but narrower than a familiar complete component library.

Vercel gives us an especially small selection seam and a broader primitive/slot architecture. The latter is an interesting driving interface, but its full behaviors already cross into DOM authority. Its beta status and agent-oriented documentation are not proof of model training familiarity. We should reuse a public seam rather than reproduce the SDK under its names.

Fluent Web Components offers the opposite tradeoff: standard custom-element attributes/properties/events and theme tokens with more complete vendor behavior. Its FAST implementation would own internal rendering and DOM effects. That can be a trusted component boundary, but does not automatically preserve internal Omnishell replay, generated interaction coverage or SSR ownership. No Fluent executable probe was performed in this round.

## Actual Omnishell integration

The follow-up connects Ariakit navigation to the existing combobox through its normal SES leaf evaluation, restricted chart, maintained collections, renderer and packaged focus host. `prepare.mjs` copies the established app into ignored fixtures and replaces only `interaction_destination_move.js` in the candidate. Both copies add a minimal empty route and a navigation link for actual screen-disposal testing. Their packaged host code is unchanged. It does not change the original app or production runtime.

The adapter constructs a short-lived model from the current admitted snapshot for each navigation decision. It does not initialize subscriptions or retain a second state owner. An explicit ID and value-only items suffice on this path; no scheduler is needed. This preserves replayable inputs/outputs and avoids lifecycle synchronization, at the cost of constructing the model on each navigation. No speed improvement is claimed.

`mise exec -- npm run prepare:site`, `npm run test:navigation` and `npm run test:browser` all pass. The normal app bundler is used, but the full app Sayt/Jessie lint battery was not run: a compiled vendor expression being accepted by the SES runtime does not establish that it is an approved authored Jessie module.

- [[navigation-results.json|1,280 generated comparisons]] enumerate zero to four items, every disabled mask, valid/missing/empty active IDs, both `all` and `enabled` input projections, and first/last/forward/backward navigation. All match the original leaf.
- [[browser-results.json|16 Chromium cases]] cover eight flows on both implementations: keyboard and pointer commits, disabled navigation, active-item removal, external reset, composition/Escape, input/cursor preservation and real screen disposal without focus reclaim or detached input/subscription effects.
- [[ariakit.png|Candidate]] and [[baseline.png|baseline]] screenshots show the same real packaged control.

The differential cases initially found 46 differences when the active item had become disabled. Ariakit treats that item as a navigation origin; the native policy treats it as absent. Neither policy alone is an accessibility failure. The adapter normalizes disabled active IDs to absent to preserve the current chart contract. Boundary navigation also preserves the current item when the non-looping vendor method returns no destination.

This is a bounded integration success, not a simplification success. The adapter is 815 source bytes and its compiled vendor expression is 25,475 bytes (see [[size-results.json|size evidence]]). It removes only the small handwritten movement algorithm. Focus handling, IME policy, chart transitions, commit validation and ARIA rendering still come from the native package. Removing those would require qualifying the broader vendor host rather than pretending the store supplies them. No full Ariakit combobox behavior or familiar JSX surface has been adopted.

Keep this as an executable alternative, not the default. The next useful decision is whether to permit a vetted vendor interaction host with more of Ariakit's existing public component interface. Replacing additional tiny pure functions one at a time would not resolve the author's discoverability problem. No further hybrid dependency stack is justified by this result.

## Sources

- [Vercel UI SDK](https://ui-sdk.dev/docs): beta behavior composition and framework adapters.
- [Ariakit stores](https://ariakit.com/guide/component-stores): documented driving vocabulary; the executable probe uses the framework-independent package exports.
- [Fluent development guide](https://fluent2.microsoft.design/get-started/develop/): FAST-based custom elements and theme tokens.
- Installed source, pinned by [[package-lock.json|lockfile]]: Vercel `dist/foundation/selection/selection-model.js`, `dist/foundation/lists/listbox-engine.js`; Ariakit `dist/combobox/combobox-store.js`, `dist/collection/collection-store.js`; store scheduling in `@ariakit/store/dist/index.js`.

The Pronto-turn engineer/QA review prompted removal of the initial test-only host wrapper, coverage of both navigation projections, stronger disposal checks and a single full `npm test` entry point. The lead performed implementation and the review used the skill-prescribed Terra medium route. This remains an isolated spike, not a completed Pronto application release gate.
