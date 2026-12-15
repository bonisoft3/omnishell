# Official Zag React adapter comparison

Status: bounded research fixture; not adopted. Official `@zag-js/react` 1.49.0 handles the tested actual-unmount cases cleanly, unlike the earlier vanilla adapter. The shared combobox focus/dismissal race still reproduces. `npm test` is a qualification gate and currently fails; its assertions are not weakened.

## Reproduce

```sh
npm ci --ignore-scripts --workspaces=false
npm test
```

The pinned Playwright Chromium distribution must be installed. `npm run probe` builds and records all observations without asserting that every behavioral outcome passes. To preserve JSON separately, run `node build.mjs`, then `node run.mjs --assert > results.json`; a nonzero exit is expected for the recorded focus failure. [[results.json|Recorded evidence]] includes every fast-key sample and any page errors.

Exact direct pins are Zag combobox/react 1.49.0, React/react-dom 19.3.1, esbuild 0.28.2, Playwright 1.61.1 and linkedom 0.18.4. [[package-lock.json|The lockfile]] pins the complete dependency graph. No peer overrides, installed-package patches or runtime fallback are used. This worktree branches from `09546a0e8e`, the preceding interaction-island checkpoint.

## Ownership and implementation

[[react-island.jsx|The trusted row controller]] creates an ordinary React root inside an otherwise empty `data-presentation-leaf="zag-combobox"` host. React exclusively owns all children of that host. Omnishell owns the row, surrounding form/status, admitted data, semantic emitter and controller disposal. There is no second keyboard state machine, hidden input bridge or renderer adoption inside the React root.

The component follows the [official Zag React API](https://zagjs.com/components/react/combobox): `useMachine`, `connect`, `normalizeProps`, collections and connected element props. Draft/highlight/open/focus behavior remains in the official machine. A small local filter stores query plus the committed choice at which that query began, so an externally changed committed code immediately uses the full admitted catalogue. Options-only admission retains the draft; selected-value admission deliberately overrides it. Option values and the emitted selection remain validated against the full bounded catalogue, with at most 300 options.

The existing fixture store, declared Jessie handler and bounded output manifest are reused from [[../zag-interaction/README|the original spike]]. `onSelect` emits only a new valid code; input/highlight callbacks never patch the row. Output revocation and domain identity remain the terminal's boundary. The diagnostic `window.spike` surface is test bootstrap code, not an application extension API.

Local interaction has the same durability ceiling as the preceding experiment: component memory, no persistence above tab, and no implied draft/focus restoration across navigation. Ordinary `createRoot` is used with a production React bundle; development Strict Mode effect replay is not qualified.

## Actual fixture evidence

[[server.mjs|The server]] uses actual `renderDocument`; [[browser.js|the browser]] uses `interpretScreen`, the inherited presentation-output ingress, actual vendored SES and normal early-gesture replay. All recorded pages had zero page errors. The admission test confirmed frozen `Object.prototype` in the browser.

| Case | Recorded result |
| --- | --- |
| Type `Cir`, preserve `[1,2]` selection range, then update option label | Same focused input and draft/caret; zero writes; job remains `generating` |
| Arrow highlight, synthetic composing Enter | Highlight present; zero writes |
| Ordinary Enter after that highlight | One `cirrus` patch; label `Cirrus updated`; status unchanged |
| External `boreal` admission while searching | Displays `Boreal`, retains focus, emits no echoed patch |
| Enter selection inside a real parent form | One selection write, zero submit events; submit button still submits |
| Queue input, then stop the actual screen in the same task | React root unmounts; no input remains, no late announcers/focus/writes |
| Queue official `setOpen(true)`, then immediately stop | Same clean unmount outcome |
| Let OPEN enter, then stop before its focus frame | Pre-stop open state and two announcers observed; both removed and focus remains outside after unmount |
| Unmount after typing, observe beyond the 1,000 ms result-announcement delay | Zero announcers or other `aria-live` nodes immediately, after two frames and after 1,100 ms; no late write/focus |
| Remove and recreate the same application row | New React `useId` (`_r_0_` → `_r_3_` in this run); old scheduled work does not reclaim focus or recreate announcers |

The delayed observation starts after actual unmount and records immediate state first; it does not postpone disposal or navigation. Its 1,100 ms window exceeds the pinned machine’s `RESULTS_ANNOUNCEMENT_DELAY = 1000`. It detects no surviving announcement DOM in this fixture, but is not a complete listener or screen-reader audit.

The composition case dispatches a synthetic KeyboardEvent with `isComposing:true`. It verifies the official connector's guard only, not native IME, OS composition windows or full composition admission policy. Likewise, zero writes in the disposal cases does not independently prove every late semantic callback is refused; the inherited output-boundary tests cover revocation separately.

### Shared focus failure remains

In the same-task case, the test focuses the input, sets its native value and dispatches input, then focuses `#before`. Immediately the popup is closed and focus is outside. After two animation frames the popup is open and focus has returned to `combobox:_r_0_:input`. No semantic write occurred.

The final recorded assertion run exits **255** on `sameTaskFocus`. All eight named cases are recorded before assertions; seven pass and that focus case fails. Real fast-key sampling also observed:

| Key | Popup closed and expected adjacent focus retained |
| --- | ---: |
| Tab | 12/12 |
| Shift+Tab | 11/12 |

Failed key samples reclaimed input focus with popup open. Earlier runs saw 10/12 or 12/12 Tab and 11/12 or 12/12 Shift+Tab, so these are timing observations, not stable rates or a claim that Shift+Tab is solved. The runner waits only for `aria-expanded="true"` before pressing the key; it adds no readiness sleep or pre-key frame delay. Two frames afterward are an observation boundary.

## Attribution versus vanilla

The pinned React adapter's `dist/machine.mjs` checks Started status inside `transition(event)`, after queued delivery, and sets Stopped during layout-effect cleanup. The pinned vanilla adapter tested earlier checks status before enqueueing. This explains the stronger React result for queued OPEN/input after actual unmount without introducing a vendor patch.

Disposal semantics also differ materially: React unmount removes the owned input DOM, whereas the earlier vanilla screen-stop probe retains its SSR input nodes. Zag's common `setInitialFocus` still schedules an untracked RAF; after React unmount its old element lookup finds no input. Recreating the row uses a new `useId`, avoiding reuse of that old lookup. These observations do not prove the RAF was cancelled or that all listeners have been accounted for. They qualify the tested ordinary-root ownership boundary, not arbitrary DOM retention or caller-supplied reused IDs.

The deterministic same-task focus failure and intermittent fast Tab failure survive the adapter change. The common combobox machine and its deferred focus/dismissable-layer code therefore remain implicated. React improves tested disposal and commit scheduling; it does not establish a complete solution to the shared focus/dismissal ordering problem.

Exact installed sources inspected: `@zag-js/react/dist/machine.mjs` (`send`, delivery-time status guard, layout-effect cleanup), `track.mjs` (watch effects), and `@zag-js/combobox/dist/combobox.machine.mjs` / `combobox.connect.mjs` (initial focus, dismissal and composition guard). Package pins identify the version-specific authority; current online examples alone are not the version contract.

## Cost and compatibility limits

The production component/root bundle measured **325,075 bytes minified / 101,763 bytes gzip** with the pinned esbuild. This includes React, ReactDOM, Zag, the local filter/validation and trusted controller; it excludes the Omnishell interpreter. The comparable vanilla component measured 109,891 / 35,954 bytes at the checkpoint. Shared React chunk reuse could change marginal cost, but no such delivery arrangement is measured here.

SSR renders the surrounding rows/form/committed code and an empty exclusive host. It renders **no inner input**, so this does not claim React hydration of Omnishell-owned input DOM, retained SSR caret/draft or early typing before enhancement. The ordinary React root replaces that missing interior after bootstrap. Testing client mounting under actual SES is evidence for this fixture, not general certification of React packages under lockdown.

The experiment does not qualify native IME, screen-reader behavior, complete document listener cleanup, portals, HMR, Strict Mode replay or shared mutable DOM ownership. No production adoption is proposed while the focus qualification gate remains red. The original vanilla fixture and its failing disposal gate remain unchanged in their own worktree.
