# Ariakit as a complete interaction host

Status: experimental, not adopted; further expansion stopped after the user's objection to bringing React and a second DOM owner.

The [[../store-drivers/README|model-only experiment]] kept the native chart and renderer. This candidate instead mounts the actual Ariakit React combobox into a fixed leaf, retaining Omnishell for the surrounding screen, application data and a declared selection-write chart. It brings both React and React DOM and directly operates the widget DOM. SES does not confine that vendor host.

The host uses ordinary Ariakit ComboboxProvider, Combobox, ComboboxLabel, ComboboxDisclosure, ComboboxPopover and ComboboxItem. It removes the native combobox interaction chart and fourteen generated leaf modules from the candidate route. A small remaining chart validates the selection against current option rows and issues the declared write. The native multiselect is retained. The host's application-data bridge and its fixed JSX are trusted; this does not permit arbitrary authored React or prove a safe customizable authoring interface.

[[host.jsx|Host implementation]] receives maintained rows, maps selection labels back to stable IDs, gates commits by lifetime and current enabled membership, and forwards a value through the declared chart. It subscribes to data, owns one React root and unmounts it on screen disposal. The existing native combobox host is excluded for this widget. [[prepare.mjs|Build]] creates ignored fixture copies and adds a route for disposal/remount tests. Production code and original app are unchanged.

## Evidence and limitations

The normal Omnishell bundler succeeds. [[initial-results.json|Initial paired browser run]] passed 9/10 cases for each implementation. The candidate failed synthetic composition-with-active-option: Enter committed during composition. The native baseline failed re-selection after real screen disposal/remount. Neither failure was hidden or classified as an expected pass.

A small public onKeyDown guard was then tried in the host; [[ariakit-results.json|candidate rerun]] still passed 9/10 and failed the same synthetic composition case. This remains unresolved. It is not proof of a general upstream Ariakit bug or real-IME behavior. [[browser-results.json|Paired results]] preserve the initial comparison. Runtime evidence covers keyboard/pointer selection, disabled options, removal, reset, cursor preservation, outside dismissal, write boundaries and screen disposal/remount; no screen-reader, SSR, performance or full Pronto lint qualification was performed.

Reproduce with `npm ci` then `mise exec -- npm test`. The browser test exits nonzero while these failures remain. For the candidate alone use `node run.mjs ariakit` after preparation. [[size-results.json|Bundle measurements]] include React and React DOM: approximately 363 KB minified / 118 KB gzip, not an incremental optimized production cost. The source also adds a local filter and external-selection synchronization; not all interaction code disappears.

## Decision

This is materially broader behavioral reuse than isolated model functions, but it pays for another renderer and trusted DOM implementation. It introduces a virtual-DOM renderer, which does not meet the user's preferred direction. Keep it as comparative evidence rather than extending it or making it the default.

Vercel UI SDK's core does not require React and is a better next candidate for preserving Omnishell. Its model functions have already worked inside SES. Full behaviors still use DOM references, focus and listeners, and its renderer entry explicitly declares itself non-public/unstable. The next investigation should distinguish public primitive/controller APIs from those adapter internals before building an Omnishell adapter. Framework independence does not itself imply a sans-I/O or confined implementation.

Sources: [Ariakit ComboboxProvider](https://ariakit.com/reference/combobox-provider), [Vercel renderer entry](https://github.com/vercel-labs/ui/blob/main/packages/core/src/renderer.ts).

## Rendering criterion

The requirement is to preserve IVM-derived structural deltas and avoid introducing a virtual-DOM reconciliation pass; exclusive Omnishell ownership of every DOM operation is not itself required. A different direct-DOM strategy is acceptable if it preserves those benefits. Vendor focus, selection and transient ARIA updates may be an inner interaction loop, provided ownership does not overlap and application commits still cross the declared boundary.

Vercel core's `live` and `direct` paths write selected attributes to bound elements without a framework render. Its Web Components adapter is a promising non-React integration path, not yet qualified here. Direct DOM operations alone do not establish incremental complexity: check whether one changed row preserves other nodes and avoids broad scans, duplicate filtering and subscription fan-out. Also check SSR adoption and disposal. [Source for direct attribute updates](https://github.com/vercel-labs/ui/blob/main/packages/core/src/foundation/kernel/live.ts).
