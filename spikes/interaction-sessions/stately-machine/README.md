# React Stately selection session machine

Status: isolated integration experiment; behavior checks pass, but the final local run fails Chromium teardown. No production adoption.

```sh
npm ci --ignore-scripts
npm test
```

The pinned browser test records [[results.json|its evidence]]. It runs React 19.3.1 and React Stately 3.51.0 in Chromium, rather than treating a hook unit test as a substitute for the React lifecycle.

## Boundary

[[machine.js|The session chart]] is an XState JSON-shaped lifecycle chart: `unadmitted`, `active`, `disposed`, `failed`. It accepts only `ADMIT`, `COMMAND`, `OUTPUT`, and `DISPOSE`; `FAIL` is internal. Named chart actions invoke the host admission, command, output, and disposal callbacks only from an allowed state; all other combinations reach named reject actions. Application admission is validated before its event is sent. An unexpected host callback failure enters `failed`, which rejects every later public call. A disposal callback failure therefore leaves the session `failed`, not falsely `disposed`.

There is deliberately no selected-key, anchor, range, disabled-key, or focus state in the chart. [[model.js|The fixed model]] imports the unchanged public `useListState` hook; its `SelectionManager` owns those semantics and receives the fixed `toggle`, `replace`, `focus`, and `extend` diagnostic commands.

The admitted input is a finite value:

```js
{id, items: [{id, label, disabled?}], selection: [key]}
```

The semantic model output is `{id, selection: [key]}`. Its separate fixed publication protocol is a JSON snapshot `{items, selected, focused}` plus exactly four cage callbacks: `toggle`, `replace`, `focus`, and `extend`. [[controller.js|The trusted adapter]] validates every admitted value, snapshot, and callback shape before changing host state or DOM, and sends every admitted row, command, semantic output, and disposal through the chart. It never passes a native event, DOM node, ref, browser global, or author callback into the compartment. The `Compartment` sees `document`, `window`, `fetch`, timers, and animation scheduling as `undefined`.

React, the fixed compiled model, and the detached-root adapter are trusted here. A detached React root executes the hook and effect lifecycle, while React Stately’s elements describe a collection rather than visible React DOM. This is not an authority or resource-isolation guarantee for arbitrary guest modules, hook code, CPU, memory, scheduling, or hook-order misuse.

Admissions intentionally remount the detached hook owner with `defaultSelectedKeys`: an admitted row is a fresh application snapshot, while interactions between admissions remain Stately-owned. An Owner captures its admission generation in both publication and semantic-output callbacks; a retained callback from a replaced or disposed owner is rejected even when the keys overlap. This lets the test preserve Stately’s range anchor internally without serializing or reconstructing its private `Selection` representation. Therefore an application must decide when to admit an output; this spike is not a controlled-selection API or a store integration.

Public `admit`, `command`, and `dispose` calls are non-reentrant. A record callback that calls one is rejected, while the synchronous Stately output triggered inside a permitted command remains allowed. An admitted selection may retain a disabled key because Stately permits it. An output may retain only disabled keys already admitted, and may remove them; it may never add a disabled key. This makes a disabled item removable by a later replacement without granting it a new selection path.

## Evidence

The real-browser checks establish the following:

- Multi-selection emits an allowed semantic output and the Stately snapshot changes.
- `replace(atlas)` followed by `extend(ember)` selects the real range, skipping disabled `boreal`; no range reducer is present in the session chart or adapter.
- A disabled toggle does not publish output. An admitted disabled retained selection can be removed, but cannot be added by output.
- Invalid admitted values fail before they reach the chart. Invalid snapshots and command maps do not mutate the host. A later admission removes `cirrus`, selects `drift`, remounts the Stately owner, and emits no output echo.
- Retained publication and output callbacks fail after both a replacement admission with overlapping keys and disposal. A record callback cannot reenter public session methods; the original internal Stately output still completes.
- Disposal stops the React root. An unexpected adapter callback error sends the chart to `failed`; a stale command cannot run or publish another snapshot.
- The chart reaches `active` then `disposed`, while its serialized definition contains lifecycle states only.

[[machine.test.mjs|The machine test]] generates one public dispatch for every declared public event in every chart state. It proves each event invokes exactly its declared named host action, rejection states invoke no host callback, and failures from every permitted callback become `failed` and escape the synchronous boundary. XState action implementations record callback failures rather than throwing inside XState, then `send` transitions to `failed` and rethrows; this avoids deferred uncaught action errors while still failing loudly. The browser adds protocol, generation, retained-callback, reentry, disabled-retention, pre-admission-command, and post-disposal-command checks. It force-closes sockets and bounds each cleanup operation to five seconds so a passed result cannot leave the test runner hanging.

The test exercises declared commands, not keyboard gestures. React Stately does not provide a complete listbox interaction host: keyboard interpretation, virtual focus, pointer policy, scrolling, ARIA relationships, announcements, focus restoration, and DOM event cancellation remain outside this probe. The existing statechart walker can cover the JSON lifecycle arrows, but cannot synthesize or certify React Stately’s vendor internals, its hook scheduler, or browser accessibility behavior. Chromium is necessary for this lifecycle test; generated chart tests are complementary rather than equivalent.

## Statechart integration limit

The chart uses the repository’s pinned XState 5.32.6 vendor build at [[../../../interpreter/vendor/xstate.js|the interpreter vendor entry]], so it remains JSON-shaped and has no new state-machine dependency. It is **not** registered with `interpretScreen` or the production restricted chart grammar: that grammar has no declared capability for mounting a detached React root or carrying this trusted lifecycle adapter. Treat that missing invocation boundary as an unsupported extension, not as production compatibility.

This experiment adds five direct dependencies, all exact-pinned in [[package.json|the local package]] and [[package-lock.json|its lockfile]]: Playwright, esbuild, React, React DOM, and React Stately. [[.gitignore|Generated browser artifacts]] and local `node_modules` are ignored. Its code burden is the SES React facade, strict value gates, generation/reentry/failure discipline, snapshot projection, remount/disposal discipline, and a real browser oracle. A reusable feature would need an explicit host contract and additional lifecycle/interaction coverage rather than copying this adapter.

The final runner records browser behavior separately from teardown, and only marks the whole run passed after cleanup. Browser close timed out at both five and 30 seconds in the final local reruns. The runner now uses a 30-second bound and preserves `behaviorPassed: true`, `passed: false` and the cleanup error instead of reporting the whole run green. This is test-process cleanup, not the component disposal guarantee.

A separate Chromium `about:blank` launch/page-close/browser-close control completed within the same 30-second bound. The timeout is therefore associated with this fixture/run, not established as a general host or Chromium failure. Its cause remains unresolved.
