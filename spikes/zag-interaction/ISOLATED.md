# Isolated Zag behavior

Status: bounded reproduction using unchanged `@zag-js/combobox` and `@zag-js/vanilla` 1.49.0. This identifies behavior and API options; it does not qualify production adoption.

[[probe-isolated-zag.mjs|The runner]] bundles [[isolated-zag-browser.js|the isolated browser fixture]] in memory and serves it through a local HTTP server. Run from this directory:

```sh
node probe-isolated-zag.mjs
```

[[isolated-zag-results.json|The recorded output]] contains the complete final observation set, including environment and grouped individual outcomes. It was produced with Node v26.10.0 on Darwin arm64 and Playwright's Chromium 149.0.7827.55. The existing package and lockfile supply all dependencies. The fixture imports only the two Zag packages: no Omnishell interpreter, SSR, SES, early replay, existing interaction adapter, custom key handlers, application events or persistence. The only glue renders official connected props, updates collections explicitly and disposes the machine. Selection is controlled to `['boreal']` throughout; there are no selection commands in these probes.

## Rapid focus transfer reproduces without Omnishell

The same-task case focuses the input, dispatches input text `At`, then focuses the preceding button before the task ends. Immediately the input reports `aria-expanded="false"` and focus is on `before`. After two animation frames it reports `aria-expanded="true"` and focus is back on `combobox:isolated:input`. This matches the prior integrated probe without involving its filtering or hydration path.

The runner also performs twenty fresh-page attempts each using real Playwright `input.press('Tab')` and `input.press('Shift+Tab')`. It types `At`, waits only for the observable expanded attribute, and immediately presses the key. It captures state immediately and after two animation frames. There is no sleep or frame wait before these key presses.

| Key | Attempts | Closed with focus on expected adjacent button after frames | Open with focus reclaimed by input after frames |
| --- | ---: | ---: | ---: |
| Tab | 20 | 11 | 9 |
| Shift+Tab | 20 | 11 | 9 |

For Tab, five failures first showed focus on `after`, then returned to input; four already showed input focus at the immediate sample. For Shift+Tab, seven first showed focus on `before`, then returned to input; two already showed input focus. Successful outcomes restored the selected label `Boreal`; failures retained draft `At`. An earlier run observed different counts (six Tab and eleven Shift+Tab failures), so these are reproduction counts, not stable failure-rate estimates.

The public expanded state is therefore insufficient to establish that rapid navigation will remain outside. The two-frame observation bounds capture the failure; they do not establish how long the resulting state persists or every possible timing outcome.

Pinned source supports a vendor-level timing attribution: `combobox.machine.js` enters the open state with `setInitialFocus`; that implementation schedules input focus through `raf`. The same machine creates its dismissable layer with `defer: true`; `@zag-js/interact-outside` also defers installation/handling through animation frames. `autoFocus` controls initial machine-entry focus, not that open-state focus action. I found no documented public property that cancels just this scheduled open focus while retaining the expected outside-dismissal behavior. `disableLayer` removes the dismissal layer and would sacrifice required behavior. No workaround or vendor patch was added.

The evidence demonstrates that the observed rapid-navigation problem does not require Omnishell. It does not isolate the exact ordering inside Zag's machine scheduler versus its deferred DOM utilities, nor establish that every framework adapter has the same timing.

## Selected label depends on collection restoration order

All scenarios start with selected code `boreal` and label `Boreal`, then type draft `Cir`. The filtered variants explicitly replace the collection with only Cirrus. The updated full collection contains label `Boreal updated`. The fixture does not automatically filter on input or restore options on close; the runner controls those changes, exposing the role of integration ordering.

| Collection sequence | Focused draft | Input after blur | Input after final restoration | Final `api.selectedItems` label |
| --- | --- | --- | --- | --- |
| Keep all options; update Boreal label while focused | Cir | Boreal updated | Boreal updated | Boreal updated |
| Exclude selected item; blur; restore updated full list | Cir | Boreal | Boreal | Boreal updated |
| Exclude selected item; restore updated full list before blur | Cir | Boreal updated | Boreal updated | Boreal updated |
| Exclude selected item; blur; restore list; call `syncSelectedItems()` | Cir | Boreal | Boreal updated | Boreal updated |

This is more precise than describing the whole result as a permanently stale selected-item cache. While the selected item is absent, the library retains the known label. Restoring the full collection makes `api.selectedItems` resolve the updated item, but collection replacement alone does not rewrite the already-restored input text. The ordinary collection watcher sends `CHILDREN_CHANGE` and announces results; it does not invoke the selected-input synchronization action.

The official `api.syncSelectedItems()` is sufficient in the isolated case after the updated full collection is restored. Restoring that collection before blur also lets ordinary library dismissal use the updated label. These are API/order options established by this isolated probe. The integrated adapter now uses a guarded post-refresh `syncSelectedItems()` call; [[README|the spike README]] records that correction and its regressions. The isolated fixture and recorded observations remain unchanged. Synchronizing while a reader is still editing would replace their draft under the default `selectionBehavior: 'replace'`; the integration must choose a dismissal boundary deliberately. The isolated reproduction does not prove a safe ordering across asynchronous admission, Escape, removal, outside clicks and every reopening case.

The label scenarios wait two animation frames after input/collection changes and after blur to separate this question from the independently reproduced focus race. Those explicit frame observations are confined to this diagnostic, not added to the existing navigation tests. There are no arbitrary timed sleeps. DOM event installation has no public readiness flag asserted by the probe, so the frame boundary is an observation choice, not a claimed readiness contract.

## Source and scope

Exact pinned source inspected under this spike's `node_modules`:

- `@zag-js/combobox/dist/combobox.machine.js`: selected-item resolution at lines 151–157, collection watcher around line 176, dismissable-layer implementation around line 611, scheduled initial focus around line 806, input reversion around line 838 and `syncSelectedItems` around line 974.
- `@zag-js/combobox/dist/combobox.types.d.ts`: the public `syncSelectedItems` contract around line 407, `autoFocus` and `disableLayer` properties.
- `@zag-js/interact-outside/dist/index.js`: deferred focus handling around lines 108–111 and deferred tracker installation around lines 144–145.

These files are installation artifacts; package pins and the lockfile identify the reproducible source. No existing adapter, test, interpreter, dependency, producer checker or keyboard logic changed in this investigation. The runner asserts only absence of page errors and records behavioral outcomes, so exit zero is not a claim that rapid navigation or every label transition passes. The existing browser suite was not rerun because it was not modified. No external report was posted.
