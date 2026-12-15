# Collection keyboard decisions across an effect boundary

Status: bounded source-factoring experiment, not an adopted adapter. Run `npm run test:keyboard` from [[../README|the parent spike]] after installing its pinned dependencies. The gallery and its preview are unchanged.

The previous [[../delegate/README|layout-delegate experiment]] reused navigation algorithms without DOM. This experiment also reuses the actual upstream key-to-shortcut dispatch and selection decisions. Hand-calling a directional callback would miss modifier normalization, repeats, composition guards and event cancellation.

## Proposed seam

[[patch.mjs|The source-hash-pinned patch]] appends `createCollectionKeyboard` to the published `useSelectableCollection` module. It extracts existing navigation callbacks and both shortcut maps unchanged. It supplies their formerly captured configuration explicitly. Tab callbacks throw because they require browser focus traversal. Link collections are refused by the candidate before dispatch. This source extraction is evidence for a possible upstream refactoring; it is not a shipping compiler or supported public API.

The second small change adds an optional `isEventWithin(event)` observation to `useKeyboard`. Without it, the original DOM containment test remains. The confined invocation receives a boolean observation instead of native targets. Original `useKeyboard`, `createKeyboardShortcutHandler`, `createEventHandler`, and Stately `SelectionManager` perform dispatch, cancellation and selection. There is no replacement keyboard reducer or hook runtime. The extracted factory is hook-free; the browser oracle uses the real React lifecycle.

[[candidate.js|The candidate]] accepts single-selection, non-link, vertical-list snapshots and JSON-like key fields. Its collection state is a small state holder consumed by the original Stately manager, not a replacement selection implementation. DOM, window, timers and React roots are not endowed to SES. It returns selected/focused keys, cancellation decisions and bounded focus/scroll intents.

## Evidence

[[browser.jsx|The reference]] uses original public `useListBox`, `useOption`, `useListState` and React DOM. Native dispatched keyboard events produce the reference focused key, selection, `preventDefault`, propagation, active element and scroll position. These are programmatically dispatched native events, not trusted physical keyboard input.

[[results.json|The recorded run]] passes fourteen cases: arrows, repeated arrow, Home/End, PageUp/PageDown, Control/Shift arrow, Escape, composing arrow, repeated End, unknown key, a matching-label letter with typeahead disabled, and wrapping. The disabled second item is skipped. The patched ordinary browser path, with no containment observation supplied, matches all fourteen original outcomes. Candidate outside-region observations preserve state and permit default/propagation. This outside-observation assertion is not a full React portal integration test.

The browser explicitly emulates `navigator.platform = Linux x86_64` and removes `userAgentData` so its platform override cannot select Mac shortcuts. The candidate refuses another platform. Missing browser globals make the confined upstream platform helpers choose non-Apple conventions, matching this deliberately narrow fixture. Mac/iOS/Android parity is unqualified; a general boundary must inject platform observations rather than rely on that default. An initial run preserved the host's userAgentData platform and exposed a Control-arrow mismatch, which motivated the explicit fixture configuration.

Focus/scroll application is tested on a passive DOM clone **after unmounting the original React root**, so reference focus handlers cannot repair candidate effects. Five consecutive navigation events additionally reuse candidate state and refresh layout observations from that passive DOM between steps. The candidate matches original activeElement and scrollTop throughout.

The host validates effect types/keys, rejects disabled or missing targets, and rejects a stale generation lease after teardown/remount. The run also loads SES in the browser after cloning the passive host and unmounting React. Each native keydown copies only explicit scalar key fields, current collection state and layout observations into plain data, hardens it, and invokes the extracted model in an empty compartment. The same listener applies default/propagation cancellation and leased focus/scroll effects before returning. No native event, element, browser global or React hook is endowed. Fourteen individual events and the five-event sequence match the original browser outcomes; a dispatch-in-progress assertion checks the decision was computed before native dispatch returned. An explicit teardown revokes the captured owner lease and removes listeners, and subsequent dispatch through that driver is refused.

This closes the synchronous event-turn question for this fixed model and passive fixture. The earlier precomputed-cancellation check remains a smaller protocol regression. A production dispatcher still cannot defer cancellation to hydration or an asynchronous worker. The copied observation shape and effect validation remain fixture-scoped, not a general hostile-input schema.

## What this does not establish

The focus/scroll intents are a new, bounded host policy derived from a changed focused key. They are **not** extracted upstream focus effects. Matching this static fixture does not preserve upstream modality, RAF ordering, virtual focus, virtualization, delayed element insertion, focus entry/restoration or nested scrolling. Snapshot freshness and atomic collection/layout updates remain a host obligation. The replay driver is test instrumentation, not a production widget adapter.

Composition guards are checked, but no IME input session is qualified. Typeahead, multi-selection, links, Tab traversal, combobox open/commit/revert, ARIA relationships, announcements, pointer input, portals, mobile/assistive technology, hostile alternate model modules and CPU availability remain outside this result. The candidate refuses Tab/link inputs; it does not silently claim their behavior. The fixture's allowlisted effects are not a general hostile-data protocol audit.

The useful next boundary is an upstream-supported collection-keyboard factory plus explicit focus/scroll policy integration. Full `useSelectableCollection` and `useComboBox` still mix browser observations, lifecycle effects and decisions; this experiment does not confine those complete hooks. It shows a concrete portion can be factored without rewriting keyboard logic while keeping the default browser path intact.
