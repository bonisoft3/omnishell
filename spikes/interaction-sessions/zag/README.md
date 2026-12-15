# Zag session driver

Status: bounded isolated driver probe, not a production integration or a SansIO compatibility layer.

This probe asks whether an interaction session can retain the familiar Zag combobox API and behavior while Omnishell admits snapshots and receives only semantic commits. It uses the unchanged public APIs from `@zag-js/combobox` and `@zag-js/vanilla` 1.49.0 under a small explicitly trusted DOM host. It does not add a keyboard reducer, event translation layer, or ARIA implementation. It does perform a small custom DOM projection: it replaces admitted option nodes, then applies Zag's original connector props. It is not a full component renderer. It does not use the actual Omnishell renderer or store.

Run from this directory:

```sh
npm ci --ignore-scripts --workspaces=false
npx playwright install chromium
npm test
```

The test is an isolated Playwright probe, accurately not an Omnishell `interpretScreen` qualification. The pre-existing [[../../zag-interaction/README|Zag interaction spike]] is the relevant actual-interpreter experiment; its known queued-effect problem is deliberately reproduced here without its application adapter.

## Result

`npm test` reports six green harness assertions: five positive interaction qualifications and one expected observation of a candidate blocker. That is not six green candidate-lifecycle qualifications.

The five qualified interaction properties are:

- `admit({ id, options, value })` is the only input. The trusted host validates and bounds it to 100 choices, then updates the upstream collection and controlled value.
- `emit({ type: "combobox.commit", value })` is the only output. A selection already admitted by Omnishell is suppressed, so admission does not echo a new command.
- Zag owns input draft, popup state, highlighted option, keyboard behavior and connector-provided ARIA/data attributes for the session.
- Familiar connector-derived properties stay derived: the host applies Zag's current `get*Props` result (including ARIA and `data-*` state) to its owned nodes rather than admitting or storing mirror booleans such as `pressed`.
- The test drives real Chromium keyboard events through the original connector: draft stays local until Enter, Arrow navigation commits `cirrus`, an admitted `cirrus` value updates the field without a second command, composition keys do not commit, and removing a highlighted item does not commit it.

The candidate is not qualified for region lifetime. One harness test passes by observing the failure: after an input event starts Zag's open transition, the host focuses `#before` and disposes in the same task; after two animation frames the disposed input has regained focus. Revoking output and cleaning the connector props prevents late commits, but does not cancel the queued vendor focus effect. Every browser case also asserts that its baseline uncaught-page-error list is empty; the focus reclaim is a behavioral lifetime failure, not an uncaught-error artifact.

[[results.json|Recorded evidence]] is from `npm test` with Node v26.10.0, Chromium supplied by Playwright 1.61.1, on Darwin arm64.

## What transfers unchanged

The host uses the public vanilla-example shape unchanged:

| Upstream facility | Transfer in this probe |
| --- | --- |
| `combobox.machine`, `combobox.collection` | Original transition graph and collection representation |
| `VanillaMachine` | Original service lifetime |
| `combobox.connect` and `normalizeProps` | Original connector and prop normalization |
| `spreadProps` | Original attributes and native listeners on the static anatomy |
| `get*Props` and `getItemProps` | Original anatomy/data attributes and connector props |

`driver.js` is 104 lines including admission validation, static-node lookup, option-node replacement, lifecycle cleanup, and a seven-line semantic output gate. Its DOM projection is limited to constructing `<li>` nodes from admitted options and calling the original `getItemProps`; it contains zero keyboard transition branches, `keydown` listeners, focus calls, ARIA attributes, or synthetic event replay. `fixture.html` is 18 lines of static anatomy; it is a test fixture, not an Omnishell renderer.

The unavoidable rewrite relative to the upstream vanilla example is the trusted host boundary: it accepts snapshots, replaces option nodes before giving them original item props, maps Zag's selection callback to a semantic command, and owns disposal. That is small enough to evaluate, but it is still DOM-owning JavaScript. It cannot be represented as a generic `send(event) -> effects` driver without replacing connector behavior and every DOM-dependent action.

## Boundary and blockers

The session host is trusted with its root and with whatever ambient browser authority Zag reaches through native nodes. Omnishell may own region lifetime and application admission, but it cannot make the pinned library untrusted merely by passing `getRootNode`, `normalizeProps`, or a restricted static subtree. A native element exposes its document/window; these options select a root and normalize connector properties, not an attenuated DOM capability.

The reproduced queued-focus result is concrete evidence that `machine.stop()` plus listener cleanup is not a complete region-lifetime boundary. It also means replay is intentionally out of scope: replaying a semantic admission after a stopped region says nothing about queued focus, deferred dismissal/listener work, timing order, or native composition state. No full keyboard/a11y equivalence, SSR/hydration, cross-region focus isolation, screen-reader qualification, or deterministic time travel is claimed.

This is consistent with the earlier [[../../interaction-effect-boundary/README|effect-boundary inspection]] and [[../../zag-interaction/ISOLATED|isolated lifecycle evidence]]. A complete SansIO version would need upstream support for a revocable scheduler plus focus, event, query, scroll, live-region and outside-interaction drivers. Recreating those locally would be a new behavior implementation, not Zag compatibility.

## Files

- [[driver.js|Trusted host]]: bounded admission, original machine/connector, semantic output gate, disposal.
- [[browser.js|Browser fixture entry]]: supplies the initial admitted snapshot and test-visible boundary.
- [[driver.test.mjs|Playwright assertions]]: keyboard, controlled admission, draft/commit, IME, option removal, late events, and the expected queued-focus failure.
- [[results.json|Recorded result]]: pinned versions and asserted observations.
