# Isolated vendor focus lifecycle candidates

Status: rejected as a complete rapid-navigation fix; two narrower lifecycle corrections remain experimental. Nothing here is adopted by the default fixture, installed packages or Omnishell adapter.

Run from the parent spike directory:

```sh
node vendor-focus-patch/run.mjs
```

[[run.mjs|The runner]] bundles [[browser.js|an isolated official-API fixture]] four ways in memory. [[patch.mjs|The checked patch artifact]] verifies the exact SHA-256 of each pinned 1.49.0 source and requires each replacement to match once. The esbuild loader asserts the expected number of transformed modules. It returns transformed source only to the candidate bundle; it writes no vendor source or bundle to disk. [[results.json|Recorded observations]] contain all samples and environment details. The installed original hashes were rechecked after execution.

## Changes assessed

The **focus candidate** adds an `AnimationFrame` ref for initial focus, cancels it on open-state exit and machine exit, skips requesting focus if input already has focus, and avoids moving focus if it changed after the request. It changes only `combobox.machine.mjs`.

The **lifecycle candidate** changes only `@zag-js/vanilla/dist/machine.mjs`: the queued callback inside `send` checks `this.status !== MachineStatus.Started` again before processing the event. The original checks status before queueing, allowing an already-queued transition to run after `stop()`.

The **combined** variant includes both changes. The **baseline** includes neither. These names refer only to these explicit patches, not to production recommendations.

## Results

Each variant ran twenty real fast Tab attempts and twenty Shift+Tab attempts, on fresh pages. Input text `At` opens the popup; the runner waits for `aria-expanded="true"` and immediately presses the key. There is no timed sleep or frame delay before the key. Results are sampled immediately and after two animation frames.

| Variant | Tab: closed and focus outside | Shift+Tab: closed and focus outside | Remaining failed key outcomes |
| --- | ---: | ---: | --- |
| Baseline | 10/20 | 12/20 | Popup open; input reclaimed focus |
| Focus candidate | 4/20 | 9/20 | Popup open; focus stayed on expected adjacent button |
| Lifecycle candidate | 13/20 | 7/20 | Popup open; input reclaimed focus |
| Combined | 9/20 | 11/20 | Popup open; focus stayed on expected adjacent button |

Counts vary across runs and are not stable failure-rate estimates. The important distinction is that avoiding focus reclaim does not reliably dismiss the popup: deferred outside-focus tracking can miss the departure. Replacing a focus error with a stale open listbox is not a complete fix.

The same-task input→focus-before probe failed in all four variants. By the time the queued `INPUT.CHANGE` transition runs, focus is already on the other button; the focus action captures that newer element and later focuses input. Fixing this requires preserving the intent/timing of the original event or correctly reconciling outside focus, beyond the tested cancellable-frame correction.

### Disposal distinguishes queued transitions from pending frames

The exact first sequence in every variant is:

```js
document.querySelector('#before').focus();
probe.open();
probe.stop();
```

`probe.open()` calls official `api.setOpen(true)`. Two animation frames later, baseline and focus-only variants report `machineOpen:true`, two live announcer nodes, and focus on the input—even though `stop()` has completed. The stale DOM `aria-expanded` is still false because subscribers were removed. Lifecycle-only and combined variants report a closed machine, zero live announcers, and focus remaining on `before`.

A second sequence allows the queued OPEN to enter before stopping, but stops before its animation frame:

```js
document.querySelector('#before').focus();
probe.open();
await Promise.resolve();
probe.stop();
```

The recorded pre-stop state confirms the machine is open with two live regions. After two frames all variants have removed the live regions. Baseline and lifecycle-only still move focus to input; focus-only and combined preserve focus on `before`. This separates an uncancelled focus frame from an event executed after stop.

| Variant | Stop before queued OPEN executes | Stop after OPEN, before focus frame |
| --- | --- | --- |
| Baseline | Fails | Fails |
| Focus candidate | Fails | Passes observed check |
| Lifecycle candidate | Passes observed check | Fails |
| Combined | Passes observed check | Passes observed check |

A terminal-owned emitter can refuse late domain writes while vendor code still regains DOM authority through these paths. Event revocation does not cancel vendor focus, listeners or live-region creation. The isolated harness has no domain emitter and makes that distinction visible.

### Stop followed by restart defeats the status-only guard

[[restart-results.json|The targeted restart observations]] were captured with:

```sh
node vendor-focus-patch/run.mjs --restart-only
```

The runner invokes public `start()` on the same machine immediately after stop, before the old queued OPEN callback executes. All four variants then report `machineOpen:true`, two live announcers and input focus. The Started-only check cannot distinguish a new running lifetime from the lifetime that queued the old event. The vanilla public method is callable in this sequence; this probe does not assert that complete stop/start reuse is a documented supported lifecycle (stop also clears subscriptions). A general fence would require an existing lifetime identity, an explicit no-restart contract, or additional generation tracking. No such new state was added to this bounded candidate, which is classified only as a stopped-instance guard. The default runner now includes the restart scenario as well.

### Other sampled behavior

All four variants passed the recorded checks for opening by input, trigger click and programmatic `setOpen(true)` with intended input focus; ArrowDown highlight; Escape dismissal without selection; and pointer selection of Atlas exactly once. The harness verifies `role="combobox"`, listbox content role, an active-descendant referencing an option, two live announcers while open and their removal on Escape. These are bounded DOM/interaction checks, not a screen-reader audit or proof that every accessibility semantic survives the patch. Programmatic open retains its focus behavior in the tested candidate; no workaround silently disables it.

Frames in the disposal tests are observation boundaries. Opening/selection checks also observe the resulting frames. Only the disposal comparison intentionally drains a microtask before stop; it does not wait for focus. The runner records failed behavioral checks as `passes:false`, so exit zero means the harness completed without page errors, not that any patch qualifies. Existing default tests and isolated evidence are unchanged.

## Why investigation stopped here

Pinned `dom-query/when-node.mjs` explicitly defers node resolution for framework commit/reparenting. Turning off deferral merely because the vanilla fixture has static nodes would violate that documented purpose. `interact-outside/index.mjs` then defers installation/handling of focus listeners. A general correction must preserve newly mounted/replaced nodes, nested-layer exclusions, cancelable `onFocusOutside`/`onInteractOutside`, and programmatic opening intent. Adding a combobox-specific blur handler or synthetic focus event would bypass or duplicate that contract; none was added.

The vanilla status recheck is narrow and independently fixes the observed queued-OPEN-after-stop case. It is not a lifecycle-generation fence: the stop→restart sequence above still replays the stale event. Other framework adapters and pending tasks outside `send` are untested. The focus-frame correction independently fixes the observed post-entry disposal case, but neither alone nor together solves rapid dismissal. The evidence does not support adopting these patches as a general focus solution. No vendor package was silently modified, no upstream issue or PR was posted, and no new timer or keyboard handler was added.

## Source contracts

The artifact pins the source hashes in [[patch.mjs]]. Inspected installed 1.49.0 files:

- `@zag-js/combobox/dist/combobox.machine.mjs`: open-state entry/exit, `setInitialFocus`, `setFinalFocus`, `trackDismissableLayer` and machine exit actions.
- `@zag-js/vanilla/dist/machine.mjs`: `send` queues a microtask; `stop` cleans registered effects, runs machine exit, clears subscriptions and changes status.
- `@zag-js/core/dist/scope.mjs`: `getActiveElement()` and `isActiveElement()` used by the candidate.
- `@zag-js/dom-query/dist/raf.mjs`: `AnimationFrame.request/cancel` and cleanup behavior.
- `@zag-js/dom-query/dist/when-node.mjs`: deferred framework-commit contract and cancellation.
- `@zag-js/dismissable/dist/dismissable-layer.mjs`: nested/excluded layer handling and cancelable outside callbacks.
- `@zag-js/interact-outside/dist/index.mjs`: delayed focus tracker setup/handling and listener cleanup.

These are installed dependency artifacts; the parent spike's unchanged package and lockfile are the reproduction authority. Recorded environment: Node v26.10.0, Darwin arm64, Chromium 149.0.7827.55.
