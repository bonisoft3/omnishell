# React Aria as a tab-local interaction island

Status: baseline qualification fails; no production adoption. Installed dependencies are unchanged. [[lifecycle/README|An isolated lifecycle candidate]] passes the expanded sampled gates, including multi-instance disposal and development StrictMode, without changing the default baseline.

[[aria-validation|Automated ARIA validation]] adds component-scoped axe and explicit relationship checks; its passing states do not supersede lifecycle qualification.

[[admission|One bounded admission contract]] is shared with the SSR fixture and uses the terminal's existing shape validator. Latest candidate bundle measurements are in [[lifecycle/results-candidate.json]]; the initial unpatched comparison below remains recorded in [[results.json]].

React Aria Components runs inside a normal React root while Omnishell retains its renderer, row subscriptions, application data and declared semantic output path. The sampled draft/caret and ordinary keyboard cases pass, but same-task outside focus can leave the popup open, and a shared announcer can publish a message after the root has unmounted. Tab-local state does not imply component-local ownership of every effect.

## Reproduce

From this directory:

```sh
npm ci --ignore-scripts --workspaces=false
npx playwright install chromium
npm test
```

`npm test` runs the unchanged-library qualification gate and exits 1 for recorded failures. Shared announcer nodes are now explicitly tab-scoped: the disposal gate rejects obsolete owner messages rather than requiring global infrastructure destruction. `npm run probe` records outcomes without requiring every qualification gate to pass. Both overwrite [[results.json]]. Candidate commands write separate evidence under `lifecycle/`. Dependencies are exact in [[package.json]] and the transitive graph is locked in [[package-lock.json]]: React/React DOM 19.3.1, React Aria Components 1.22.1, esbuild 0.28.2, Playwright 1.61.1 and linkedom 0.18.4. The recorded browser is Chromium 149.0.7827.55 on Node 26.10.0.

## Ownership and integration

[[component.jsx]] uses official `ComboBox`, `Label`, `Input`, `Button`, `Popover`, `ListBox` and `ListBoxItem`, with current `value`/`onChange` and controlled `inputValue`/`onInputChange` APIs. React component state holds the draft and locally selected key; official components own keyboard/highlight/composition behavior. There are no authored keydown, blur or focus-repair handlers. [Official ComboBox documentation](https://react-aria.adobe.com/ComboBox) describes the selection, input and collection APIs used here.

The trusted adapter exposes the inherited `rowPresentation.create/admit/dispose` boundary. It creates a React root in an exclusive host, renders admitted rows with `flushSync`, and unmounts on disposal. Options-only admission retains the mounted component's draft. A changed external committed code resets local selection and displayed label in that component, without invoking the semantic emitter. Choosing a non-null code validates membership/disabled state and emits one `country-select` result. Null selection during editing is local only. Reload starts a new mount and draft.

The fixed manifest in [[fixture.js]] and inherited [[../../interpreter/presentation-outputs.js|terminal output ingress]] rebuild and freeze the selection payload and supply renderer-owned row identity. The Jessie [[commit-choice.js|handler]] patches only `job.choice`; the fixture store asserts that write shape. This is the existing experimental trusted-host boundary, not a new general component registry or permission to author arbitrary callbacks. Same-realm vendor/adapter JavaScript remains trusted and DOM-capable.

[[server.mjs]] uses actual `renderDocument`; [[browser.js]] uses actual `interpretScreen`, served-tree adoption, the existing early-gesture replay handoff and vendored SES. The test verifies frozen `Object.prototype` and retained outer host nodes. The in-memory store is a fixture, not the production transport. The SSR host is deliberately empty: **no input exists in SSR**, React uses `createRoot`, and there is no claim of inner input hydration, early-input preservation, server accessibility for this widget, or React SSR compatibility. Portaled popovers are owned by the React component lifecycle rather than by Omnishell's DOM subtree.

No interpreter files changed in this comparison. The upstream branch's experimental row-presentation and semantic-output seams are reused.

## Recorded outcomes

[[run.mjs]] adapts the contract in [[../zag-interaction/interaction-island/README|the tab-local baseline]]; the comparison uses the same core draft/caret scenario and 12 fresh-page samples per rapid key. Timing counts are observations, not reliability estimates.

| Check | Recorded outcome |
| --- | --- |
| Options update while editing `Cir` | Same focused input and draft; caret `[1,2]`; zero writes; status stays `generating` |
| Arrow highlight | Zero writes |
| Synthetic composing Enter | Zero writes; native OS IME and real composition windows remain unqualified |
| Ordinary Enter | One `cirrus` write; external admission of `boreal` then displays `Boreal` without another write |
| Reload with unfinished draft | New mount starts empty |
| Input and screen stop in the same task | After two frames: focus `before`, no popup/live regions, zero writes/subscriptions |
| Already-open popup then screen stop | Popup removed immediately; outside focus retained; zero writes/subscriptions |
| Rapid Tab | 12/12 sampled popup-close and next-focus checks |
| Rapid Shift+Tab | 12/12 sampled popup-close and previous-focus checks |
| Same-task input then focus `before` | **Fails dismissal:** after two frames focus remains outside but `aria-expanded` becomes true |
| Already-open announcer teardown | **Fails mount-scoped release:** two live regions remain; a new announcement can arrive after unmount |

The already-open case observes both immediately after unmount and after two animation frames, then after 150 ms. In the recorded run, two empty live logs persist through disposal; after the delay, one contains `1 option available.` despite zero mounted subscriptions/popovers. This is a DOM observation, not evidence that a particular screen reader spoke the message.

Inspected pinned implementation `node_modules/react-aria/dist/private/live-announcer/LiveAnnouncer.mjs` keeps a module-global announcer, schedules its first message after 100 ms, and uses 7000 ms message-removal timers. An exported destroy function exists, but indiscriminately destroying a shared announcer from one component would affect other islands. No global cleanup workaround was added. Source inspection supports the shared-lifetime distinction; the test does not prove every announcer schedule or application usage behaves identically.

## Observable cleanup boundary

The runner instruments explicit `EventTarget.addEventListener/removeEventListener` calls on document/window before bootstrap. [[results.json]] records initial, open and post-unmount counts by target/type. Opening adds overlay-related focus, scroll, resize, pointer and keyboard registrations; the recorded explicit registrations return to the post-unmount baseline when the popup/root is removed. Shared document/window registrations remain, including React's `selectionchange` and library/runtime listeners.

These counts are not a full listener-leak proof: they do not attribute every registration to an owner, track automatic `once` or `AbortSignal` removal, cover element/shadow listeners, or prove that the instrumentation has no timing effect. The runner records global live-region DOM separately. Root unmount demonstrably removes popup DOM, but cannot be reported as releasing all global vendor effects.

## Cost and decision boundary

Production-minified esbuild output, excluding source maps:

| Bundle | Bytes | gzip bytes |
| --- | ---: | ---: |
| Component entry, including React/React DOM and React Aria | 431,871 | 130,792 |
| Full fixture browser entry, including Omnishell | 672,860 | 214,880 |

The component figure includes the shared React runtime; it is not the marginal cost in an app that already ships React. The full figure excludes separately served SES. No development build, vendor patch, custom keyboard machine or runtime bypass is hidden in the measurement.

An official React root supplies a credible local interaction owner and works with this actual SES fixture. The evidence supports preserving Omnishell dataflow while moving transient input state into the island. It does not close the adoption gate: same-task dismissal and shared delayed announcement ownership still need a stated policy and qualification. Complete accessibility, native IME, broad browser support, hot replacement, replay, all listener cleanup, selected-label changes during a focused edit, and real data transport remain outside this experiment.
