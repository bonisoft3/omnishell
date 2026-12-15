# Remote React authoring and a local interaction host

Status: bounded confinement experiment, not production adoption or an Omnishell SSR/SES integration. The supported Remote DOM React receiver renders approved host components from React code running in a dedicated worker. The inner interaction stays on the main thread. See [[../zag-interaction/interaction-island/README|the tab-local ownership contract]].

## What runs where

[[worker.js]] uses ordinary React, `createRemoteComponent`, and the official core and React DOM polyfills. There is no expression compiler or restricted React dialect. It describes one `ui-field` component, receives a semantic commit, and can admit a new label/committed value. This is familiar component authoring over a finite host vocabulary, not arbitrary React DOM libraries running unchanged against the real document.

[[host.jsx]] uses `RemoteReceiver`, `RemoteRootRenderer`, and `createRemoteComponentRenderer`. Its component map admits only `ui-field`. A trusted native text input owns draft, caret, composition guard and ordinary browser focus locally. The host validates component properties and semantic outputs, fixes the row identity itself, and never spreads remote props onto native DOM. Native typing produces no measured worker-to-host mutation calls or semantic writes. Source ownership is host-local; this fixture does not measure every RPC message or test typing while the worker is stalled. The fixture emits a commit on Enter on an admitted code. The worker could also call its exposed commit capability directly; validation does not prove a user gesture caused an output. Host policy remains the authority for accepting a write. This field is a transport fixture, not a combobox implementation or proposed replacement for Zag/React Aria.

The worker uses the existing `@quilted/threads` RPC implementation. Its remote listener uses `event.respondWith` and the host observes the callback Promise: successful delivery increments an acknowledgement, while rejection stops the island and reports an error. An async DOM listener alone would not propagate that response; the rejection test guards this boundary. Stop aborts the connection, terminates the worker and unmounts the host React root. A scheduled worker mutation/output cannot reach the removed field in the sampled disposal case. These are separate responsibilities: worker termination alone does not dispose trusted host effects. The disposal probe stops before a queued timer fires; it does not qualify an already-running host commit or in-flight RPC. Empty DOM is not proof that all receiver-held references or callbacks were released.

## Reproduce

```sh
npm ci --ignore-scripts
npm test
npm run test:upstream-batching
```

Exact pins: React/React DOM **18.3.1**, Remote DOM core **1.12.1**, Remote DOM React **1.2.3**, Quilted Threads **4.1.0**, esbuild **0.28.2**, Playwright **1.61.1**. The lockfile pins transitives. Remote DOM React's declared peer range supports React 17/18; installing the comparison's React 19.3.1 was refused by npm. No peer override was used. This version difference prevents attributing cross-spike behavior purely to architecture.

`npm test` passes ten Chromium cases; [[results.json]] contains the observations and bundle sizes. `test:upstream-batching` intentionally fails on an independently reproduced upstream return-value defect, described below. The passing browser suite uses an explicit compatibility composition; it is not an unmodified full-stack qualification pass.

| Probe | Observed result |
| --- | --- |
| Worker reads host-only marker | Not found in its polyfilled document |
| Draft/caret across label admission | `cirrus`, selection `[1,3]`, same focused input; zero writes |
| Enter, then external committed value | One host-identified `cirrus` write; external `boreal` changes input without another write |
| Rejected async semantic commit | `respondWith` carries the rejection to the host; no acknowledgement/write; island stops and error surfaces |
| Native Tab | Moves to the following host button |
| Stop with a worker timer pending | No later mutation/write; outside focus retained; host root empty after 180 ms |
| Remote iframe insertion | Component map rejects it before a host iframe exists |
| `dangerouslySetInnerHTML` property | Library filters the reserved prop; input remains; no injected image |
| Unadmitted property / non-string label | Trusted component rejects it and the test error boundary removes the island |
| Undeclared `focus` method | Receiver rejects the call; rejection returns to the worker caller |
| Forged row identity in output | Host rejects payload; zero writes |
| Worker fetch | Worker response CSP denies it; zero `/forbidden` requests reach the test server |

The test error boundary reports expected invalid inputs visibly; it does not render a fallback interactive component. Expected rejected method/output promises are explicitly inspected by the harness. Unexpected page errors fail the suite.

## Existing machinery and the exposed defect

The official React-specific polyfill is necessary; the core-only polyfill lacks browser features React DOM probes. The official `BatchingRemoteConnection` is also necessary in this fixture to deliver element creation and layout-effect properties together: sending each mutation separately exposed an intermediate field with no semantic callback, which the host correctly refused.

Core 1.12.1's batching wrapper calls its underlying `call()` but does not return the result. [[probe-batching.mjs]] demonstrates an underlying Promise becoming `undefined`; its assertion fails with exit 1. This also hides rejection propagation from callers. The worker therefore uses the library batching implementation for `mutate` and passes `call` directly to the existing Threads proxy. This two-channel composition is explicit in the source, changes no installed dependency, and introduces no RPC implementation or new scheduler. It remains compatibility code that an upstream return-value fix could remove. No upstream issue or PR was posted.

The deprecated `DOMRemoteReceiver` was inspected but is not used. The supported React receiver filters reserved props and requires a component map; component-specific value validation remains host code. A component map is only a useful authority boundary if its implementations do not expose arbitrary setters, methods, HTML or URLs.

## Limits and cost

The combined minified bundles are approximately 364 kB, 118 kB gzip (host 159,436/51,651 bytes; worker 204,535/66,160 bytes). They include React on both sides and the small fixture. They do not include Omnishell or a real combobox library, so they are not directly comparable with the Zag/React Aria component measurements.

This worker has no real host DOM reference, but it is **not a complete hostile-code sandbox**. It remains same-origin: `indexedDB` is present. The network restriction comes from the worker response's CSP, not Remote DOM. Storage isolation, nested workers, resource quotas, message floods, oversized trees, arbitrary child content, hostile getters and full RPC lifetime accounting are not qualified. The host schema is deliberately tiny, and test success does not establish a general security proof.

No Omnishell SSR adoption, SES execution, remote React hydration, native IME, screen reader behavior, portals, shared announcers or multi-widget focus coordination is tested here. The host input intentionally uses native editing and is client-created. Transporting a library's focus/measurement operations through RPC is not demonstrated. The real interaction library should stay in the trusted host if it needs those synchronous browser operations.

The promising direction is a familiar remote authoring surface composing trusted local components, with Omnishell retaining admitted data and semantic-output authority. This can avoid building a custom expression compiler, but it adds a worker/receiver boundary and still requires lifecycle-correct host components. It does not repair the Zag or React Aria failures discovered in their separate real-screen experiments.

Sources: [Remote DOM](https://github.com/Shopify/remote-dom), [official React worker example](https://github.com/Shopify/remote-dom/blob/main/examples/kitchen-sink/app/remote/worker/sandbox.ts), [Threads](https://github.com/lemonmade/quilt/tree/main/packages/threads). Package README and installed source for the exact pins take precedence over moving main-branch examples.
