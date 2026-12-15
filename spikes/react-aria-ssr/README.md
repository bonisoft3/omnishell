# React Aria SSR handoff

Experimental; the bounded SSR handoff suite passes. This is not production adoption. `npm ci --ignore-scripts --workspaces=false && npm test` runs actual Omnishell `renderDocument`, SES, interpreter adoption and Chromium. Exact versions: React/React DOM 19.3.1, React Aria Components 1.22.1, esbuild 0.28.2, Playwright 1.61.1, linkedom 0.18.4. See [[../react-aria-interaction/README]] for the separate root/lifetime baseline. No production runtime or vendor modifications.

The server supplies an accessible labelled combobox, including the preselected label, through the existing trusted `rowPresentation` leaf. React owns that leaf exclusively. Omnishell preserves its comments and does not descend into its internals during adoption. `renderToString` and `hydrateRoot` share `Country`, canonical admitted props, fixed `en-US` locale and a row-specific identifier prefix. The build hashes the component, adapter, SSR entry and dependency lock into the outer screen template identity. The combined variant also hashes its lifecycle patch helper; it cannot reuse the baseline release identity. This is release pairing, not authentication.

Before hydration the adapter captures live input value and whether it holds focus. Initial rendering uses the same admitted value as SSR; one passive effect adopts the captured draft. It never emits a selection for this adoption. A small child uses official `ComboBoxStateContext.setFocused(true)` for the already-focused control; React Aria's collection-only render has no context, so that branch does nothing. This admits pre-hydration focus into the official interaction state. No synthetic focus/keyboard event, blur/refocus, custom keyboard state machine or persisted draft is used.

The declared SSR capture is hydrated first. A newer coherent admission is then rendered: options-only changes preserve local draft/caret; changed committed choice replaces draft without echo. User selection emits the existing declared `country-select` output into the Jessie `commit-choice.js` handler; only that handler patches `job.choice`. Generating status remains outside the component.

## Evidence and limits

`results.json` is the unpatched latest run; `combined-results.json` runs the same suite with the isolated lifecycle candidate. Both pass all 11 checks. Run the latter with `node run.mjs --lifecycle`. The candidate remains an explicit build variant; installed dependencies and default execution are unchanged.

- Accessible server controls and preselected `Boreal` label pass.
- Early `Cir` and early clear of `Boreal` preserve exact input node, active focus, caret, and zero writes. Later options admission retains draft/caret; external choice displays its label without a write. Stop unmounts the inputs.
- New data arriving before hydration passes for both options-only changes and changed committed selection.
- Ordinary post-hydration focus/type/ArrowDown/Enter commits `cirrus` once through Jessie.
- Revision, malformed snapshot and inner markup mismatch refuse hydration, do not publish readiness, and release subscriptions with zero writes. The adapter uses existing `ProgramError`; ordinary `Error` is classified by the interpreter as a retryable network outage and is unsuitable for deterministic hydration refusal. `handle.settle()` precedes readiness.
- Early-focused actual-character typing, filtering, ArrowDown and Enter pass with one Jessie write and unchanged generating status. The probe types `r` after the captured `Cir` draft; it does not synthesize focus or replay keys.
- Invalid newer live admissions use `ProgramError` as well as malformed SSR captures. A 301-option admission refuses readiness with zero subscriptions/writes.

The earlier failed `earlyFilter` conclusion was too broad. Its unnecessary End key scrolled the document on this macOS Chromium host. Official `useCloseOnScroll` called `commitValue`, which closed/reopened the menu and cleared the highlighted key before Enter. [[causal/README]] preserves the original sequence, official state traces, stable-filter comparison and lifecycle combination. Removing End is a correction to the typing probe: `fill` already leaves the caret at the end. It does not fix or qualify scroll/reopen behavior. `layout-effect-failure.json` and `focus-before-hydration-failure.json` are historical observations, not proof that normal early typing still fails. The latter predates the required official focus handoff. The current handoff uses passive effects in line with upstream's warning about layout-effect state updates.

`initial-filter-probe.json` preserves an earlier mistaken expectation: ArrowDown on a closed control displayed all three options despite draft `Cir`. Upstream `useComboBox` opens with trigger `manual`; `useComboBoxState` explicitly sets `showAllItems` for that trigger. That observation alone is not lost draft. Subsequent real typing and selection are the meaningful passing gate above. No dismissal workaround is adopted.

Focus, draft, caret, highlight and composition belong to mount lifetime, bounded by the tab. SSR data pairing does not establish native IME correctness. This spike does not qualify native IME, mobile/AT behavior, initially-open server portals, arbitrary navigation restoration, or the separate live-announcer/rapid-dismissal gaps from the baseline. Unmount-input removal here is not proof that every browser-global effect is released.

## Server description slots

A role/name query alone was insufficient to qualify the original SSR markup. A later relationship audit found three unresolved `aria-describedby` IDs per input before hydration, although client effects removed the unused IDs. Pinned `useField` reserves description and error-message IDs with `useSlotId`; `useComboBox` reserves a selected-value ID with `useValueId`. Each initially assumes its slot exists and only checks the document in an effect. SSR cannot run that check.

The trusted component now composes all three official targets: `Text slot="description"` contains the useful typing instruction; an always-present empty `Text slot="errorMessage"` reserves the valid field's error slot; `ComboBoxValue` describes the current selected label or no selection. The latter is genuine selection information, not an invisible proxy. `FieldError` alone would render null while valid and leave its SSR reference dangling. No generated IDs or attributes are rewritten, no markup is stripped, and the input remains the official `Input`. If validation is later added, the error slot must be populated from the same admitted validation snapshot.

The `serverAccessible` regression now enumerates every server input's `aria-describedby` tokens and requires all targets to exist before hydration. Both full suites pass with this composition. This targeted relationship test is not a substitute for the parent's actual axe/relationship audit or manual assistive-technology testing. Source: pinned `react-aria/dist/private/label/useField.mjs`, `utils/useId.mjs`, `combobox/useComboBox.mjs` (`useValueId`), and `react-aria-components/dist/private/ComboBox.mjs`, `FieldError.mjs`, `Text.mjs`.

## Diagnostic markup verification

The adapter additionally renders expected SSR markup in the browser with the same official server renderer and compares browser-normalized `innerHTML` before calling `hydrateRoot`. This catches corrupted inner markup in the test without a custom tree walker or accepting arbitrary authored HTML. Live `.value` and selection are properties and do not change the compared SSR value attribute. `onRecoverableError` throws; there is no supported silent replacement fallback.

This second server renderer is a **diagnostic**, not a proposed production dependency. Trusted same-origin SSR is already the source authority. A DOM-carried snapshot or hash is not authenticity evidence against a party that controls the document. Coherent props + release identity catch application/deployment pairing mistakes; diagnostic rendering catches unanticipated markup divergence. Production must choose its trusted SSR/build provenance contract and fail-loud hydration error handling, rather than assume React verifies all attributes. React explicitly does not guarantee attribute mismatch repair. Browser-side SSR adds substantial cost; exact full bundle and gzip bytes are in `results.json` (includes interpreter and verification renderer). Baseline empty-host bundle was 672852 bytes / 214876 gzip.

## Sources

- [[../../interpreter/document.js]]: `renderDocument`, leaf-aware comment preservation.
- [[../../interpreter/screen.js]]: `adoptTree` leaf boundary, guarded refresh's `ProgramError` branch, failed mount `stopScreen`, `settle` error propagation.
- [[../../interpreter/fragment.js]]: existing `ProgramError` classification.
- [React hydrateRoot](https://react.dev/reference/react-dom/client/hydrateRoot): matching server tree and identifier prefix, mismatch limits, unmount, early root.render replacement caveat.
- [React Aria framework integration](https://react-aria.adobe.com/frameworks).
- Pinned installed `react-aria/dist/private/ssr/SSRProvider.mjs`: React 18+ uses React IDs; legacy SSRProvider is unnecessary. `react-aria-components/dist/private/ComboBox.mjs` exports official state context and has a separate collection render. `react-stately/dist/private/combobox/useComboBoxState.mjs` exposes `setFocused` and manual-open all-items semantics. `react-aria/dist/private/combobox/useComboBox.mjs` routes focus to `setFocused`, ArrowDown to manual open and Enter to `state.commit`. `react-aria/dist/private/interactions/useKeyboard.mjs` owns composing/repeat filtering. These mechanisms were inspected; they were not patched.
