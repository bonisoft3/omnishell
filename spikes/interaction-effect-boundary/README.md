# Existing interaction effect boundaries

Status: executable interaction prototypes, not a production component library. The native experiments use the existing interpreter; individual keyboard-modifier observations are the small shared runtime addition. [[../react-aria-interaction/authoring/README|Confined JSX authoring]] is a separate application boundary.

The answer is partial: substantial existing logic runs without browser authority, but neither pinned combobox exposes a complete, ready-to-use capability interface. Zag is structurally closer to an effect interpreter; React Stately is the clearest existing state-only boundary. Neither currently lets us confine the entire keyboard/focus/accessibility implementation just by supplying one environment object.

## Native strategy assessment

The working direction is a reusable CUE component contract emitting the existing restricted `#Machine` and ordinary markup, maintained TanStack/db-ivm read models, pure SES-evaluated behavior leaves, and explicit terminal effects. React Aria is an independent behavior oracle rather than the candidate's state owner. App authors instantiate the contract; framework authors implement and qualify its semantics.

| Question | Evidence and conclusion |
| --- | --- |
| Does this generalize beyond one widget? | The [[published/README|combobox]] and [[multiselect/README|grouped multi-select]] use the same architecture. Independently authored station and team-action declarations run unchanged without per-author JavaScript. This supports bounded reuse, not arbitrary React Aria compatibility. |
| Do the engines replace custom coordination? | Correlated maintained views and direct subscriptions replace read-time assembly and notification fanout. The published machine and interpreter replace the experimental chart runner and widget DOM renderer. Selection and range algorithms remain explicit pure functions. |
| Can behavior be checked independently? | React Aria comparisons cover selection and mutation sequences; generated per-option cases and schema refusals exercise declared data. The combobox's scripted trace covers its 19 transition alternatives. Generated option cases are not exhaustive machine exploration. |
| Is this simpler? | There are fewer independently implemented coordination mechanisms and a smaller app-author surface. Total source volume has not decreased; query declarations, validation and adapters remain real costs. |
| Is LLM authoring validated? | Two independent data declarations transferred without implementation edits. They exposed ordering assumptions. This demonstrates a usable contract, not a controlled discovery or productivity result. |
| Is it ready as a library? | Not yet. Fixture store integration and scoped host adapters remain; the components have bounded configuration support. App-wide replay, SSR, performance and complete accessibility equivalence have not been qualified. |

Proceed with this native strategy for bounded component development. Keep application declarations separate from framework-owned pure behavior and retain differential tests as the latter evolves. Additional assistive-technology qualification is deferred; it is not a prerequisite for evaluating this architecture and remains required before claiming accessibility parity. These experiments establish neither Jessie static verification nor a formal proof of behavioral correctness merely by running functions in SES.

The current validation battery is `test:published`, `test:multiselect`, and the repository's `test/keyboard-modifiers.test.ts`. Their individual result files and run instructions are linked from the component documents. No additional framework, expression compiler, private dependency patch or custom scheduler is needed for the demonstrated behavior.

## Reproduce

```
npm ci --ignore-scripts --workspaces=false
npm test
```

[[package.json|Direct pins]] and the lockfile identify React 19.3.1, React Aria 3.53.1, React Stately 3.51.0, Zag combobox/core 1.49.0 and esbuild 0.28.2. They match the relevant versions in the preceding fixtures. [[results.json|Results]] record Node, inspected source hashes, absent capabilities and expected failures. The runner bundles original package code and evaluates it in the repository's SES implementation, with no endowments and after lockdown. It neither patches the library nor implements a keyboard reducer or machine runtime.

| Exercised original code | Result without document/window/network/timers |
| --- | --- |
| Stately `SelectionManager` and `ListCollection` | Disabled selection rejected; enabled selection retained |
| Aria `ListKeyboardDelegate` next/previous/first/last | Traversal skips the disabled item |
| Aria `ListKeyboardDelegate.getKeyBelow` | Refused at DOM-dependent `CSS.escape`; direction-aware navigation also inspects layout |
| Zag collection and machine `highlightNextItem` / `selectHighlightedItem` | Skips disabled item, updates selected value/input label, emits one selection |
| Zag core `findTransition` | Locates original combobox transition |
| Zag `setInitialFocus` | Refused because `requestAnimationFrame` is absent |
| Zag `createScope` with synthetic root | Traverses `ownerDocument.defaultView`; root scoping is not capability confinement |

`ListCollection` and `SelectionManager` in this package version are exposed under `react-stately/private/...`; these probes are evidence about existing implementation, not a recommendation to build a public API on private imports. The public `useComboBoxState` is the supported state boundary; its implementation uses React hooks and has no direct DOM operations. This experiment does not mount or execute that full hook lifecycle, or run the full Zag service. Direct action invocation proves the particular code paths, not whole-widget behavior. The synthetic root test verifies the authority path, not a browser exploit.

## React Aria and Stately

Adobe's [documented split](https://github.com/adobe/react-spectrum) separates cross-platform state from browser behavior. The inspected `react-stately/dist/private/combobox/useComboBoxState.mjs` performs selection, filtering, input-value and open-state work through React hooks. Its supported `useComboBoxState` export is a useful boundary, but it is not a standalone pure reducer: a React hook owner and effect lifecycle remain necessary.

The browser hook `react-aria/dist/private/combobox/useComboBox.mjs` accepts `keyboardDelegate` and `layoutDelegate`. These are real customization points for navigation and layout, not generic effect handlers. It still directly calls input `.focus()`, queries listbox nodes, opens links, dispatches virtual focus, invokes imported live-announcer code, hides outside nodes, and registers DOM-related effects. `useSlotId` in the same module reads ambient `document`. `useSelectableCollection` likewise handles native events, focus and scrolling.

`ListKeyboardDelegate` is mixed. Ordered traversal is independent of DOM, but directional navigation checks reversed visual layout with element queries, and page navigation reads the list ref's scroll dimensions even when a layout delegate is supplied. Supplying a custom keyboard delegate replaces some behavior; it does not attenuate the rest of React Aria's effects. Rebuilding keyboard behavior to avoid those reads would defeat the reuse goal.

No general injected `focus/listen/announce/schedule` backend was found in this inspected combobox path. Contexts for portals, locale and rendering solve integration problems, not confinement. Giving an untrusted component a real input ref also grants its `ownerDocument`, and therefore much more than permission to focus one input.

## Zag

The [documented `getRootNode` option](https://zagjs.com/guides/composition) supports iframe and Shadow DOM environments. In `@zag-js/core/dist/scope.mjs`, `createScope` derives document and window through that root. Native elements returned by `getById` expose the same authority. Shadow DOM does not change this.

Zag's exported machine object has named `implementations.actions`, `implementations.effects` and guards, and the official React adapter looks them up by name. The transition graph already separates many decisions from effects. One could compose a new machine object with replacement implementations without rewriting the transition table. That is an implementation-level extension point, not a documented complete capability driver.

Replacing only `effects` is insufficient. The original actions also contain:

- `setInitialFocus` / `setFinalFocus`: animation frames, element focus and caret operations.
- `syncInputValue` / `autofillInputValue`: direct input writes and deferred caret work.
- `highlightFirstItem` / `highlightLastItem`: element presence tests and microtask/frame timing mixed with selection logic.
- `scrollToHighlightedItem` / `scrollContentToTop`: layout, scrolling and deferred scheduling.
- Announcement actions: platform checks and stored live-region objects.

Effects include rendered-part observation, focus modality, outside interaction, live regions, popup placement and highlighted-item scrolling. The connector adds further DOM behavior: `focus()`, trigger pointer handling, input native-event handling and anchor navigation. Thus changing machine effect implementations alone does not confine `connect`.

The React adapter constructs its own scope from `id`, `ids` and `getRootNode`; it does not accept an arbitrary attenuated `scope` object. Scheduling utilities use ambient `globalThis.requestAnimationFrame`, and `syncInputValue` uses `queueMicrotask`. A custom root plus scoped timers would still leave DOM-like APIs to emulate. This is the broad compatibility layer we should avoid.

## Recommendation

Keep the present trusted component implementation and untrusted descriptor composition boundary. There is no off-the-shelf complete boundary in these pinned packages that makes that implementation untrusted while preserving all current behavior.

For the alternative of retaining existing library implementations, Zag's named implementation boundary offers a possible effect-driver seam: retain the upstream transition graph and pure actions, and separate a focus/scheduling action into a revocable capability. An upstream-supported driver would avoid a local action-by-action fork. React Stately can reduce how much selection/state code needs browser authority, but moving it out alone leaves most keyboard and accessibility effects trusted. Neither alternative is required by the native strategy assessed above.

Do not conflate capability safety with widget correctness. Pure code can still choose the wrong item; a scoped focus capability can still be misused repeatedly. The host must enforce ownership, lifetime and semantic-output authorization, while behavioral tests cover keyboard, composition, focus and announcements. No native IME, screen-reader, full-machine confinement, timing equivalence, CPU/memory bounds or security audit is established by this probe. SES prevents ambient authority here; it cannot stop nontermination on the main thread.

[[stately/README|The public Stately integration]] now exercises `useComboBoxState` through real React lifecycle with Omnishell owning visible DOM. It passes bounded admission, draft, selection and teardown checks, while explicitly retaining the missing browser-behavior boundary.

[[delegate/README|The layout-delegate experiment]] reuses original directional, paging and typeahead algorithms with explicit layout observations. A small pinned in-memory patch removes two residual DOM accesses; eleven browser-layout comparisons pass both confined and default-browser paths. This is not full widget confinement.

[[keyboard/README|The collection keyboard experiment]] extends the layout result with actual upstream shortcut dispatch, selection and event-cancellation decisions. Its passive-host focus/scroll comparison retains the distinction between reused decision logic and a bounded new host effect policy.

[[combobox/README|The combobox authoring experiment]] shares ordinary React Aria JSX across the upstream reference and confined descriptor/model path, including an independently authored transfer fixture. It reuses public Stately state and extracted original combobox keyboard decisions while recording the remaining host-behavior gaps.

[[native/README|The native Pronto experiment]] removes the candidate React state/hook bridge and source-extracted behavior. CUE emits its chart, public TanStack live queries maintain its candidate relations, and pure SES transforms drive scoped effects. It retains React Aria only as an independent bounded oracle and reports reconstructed semantics and remaining renderer-integration work explicitly.

[[published/README|The published machine integration]] replaces the standalone chart/host with the existing `#Machine` schema and `interpretScreen`. It compares the unchanged ShadcnUI datalist and richer command topology, covers all declared chart alternatives through scripted browser traces, and uses maintained correlated projections instead of custom wake fanout, and records the remaining store-adapter and focused-input integration gaps.

[[multiselect/README|The grouped multi-select experiment]] tests the same native machine/IVM architecture against an independent React Aria oracle for range selection, grouped ordering and dynamic options.
