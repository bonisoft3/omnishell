# Familiar combobox composition with confined state and decisions

Status: standalone bounded experiment; no gallery or production renderer adoption. Run `npm run test:combobox` from [[../README|the parent spike]] after `npm ci --ignore-scripts --workspaces=false`.

Two questions are separate: can we retain upstream interaction decisions, and can authors use recognizable React Aria JSX? This experiment answers both positively for a small subset. It does not establish arbitrary React Aria compatibility or measurable LLM productivity.

## Shared authoring, separate implementations

[[authored.jsx|Shipping country and reviewer examples]] use ordinary `ComboBox`, `Label`, `Input`, `Button`, `Popover`, `ListBox` and `ListBoxItem` composition. They have distinct input schemas and use normal JavaScript filter/map expressions. [[timezone.jsx|The independent time-zone example]] was supplied after the adapter vocabulary was agreed; its copy/sort/filter/map source ran unchanged through both implementations. The harness only supplies its input data and registers the exported component.

Exactly the same component source is compiled twice with esbuild:

- The reference uses actual pinned React Aria Components and React DOM.
- The candidate uses esbuild's existing JSX factory option and component-name aliases to produce data in SES. There is no expression parser/compiler or custom keyboard reducer. Pure author expressions execute as JavaScript inside the compartment.

The application binding is outside the component: data and nullable `value` enter as props; `onChange` is a declared selection output. The reference receives a callback. The authored candidate receives an inert function identity that throws if invoked; the descriptor factory recognizes only that identity and serializes the declared output name. Author-provided callbacks and refs are refused. Ordinary mapped JSX `key` is accepted as an identity hint and is not emitted as a DOM attribute.

Descriptor admission independently validates root, exact supported slot structure, closed properties, plain text labels/items, unique string IDs, disabled keys, nullable value and output binding. External value admission re-evaluates the authored descriptor, uses its admitted value, requires a direct value binding and rejects dynamic slot changes. Value transformations are not silently ignored. This fixture supports static item composition with admitted value updates, not arbitrary changing slot trees, hooks, rich render props, styling props or React effects. Its canonical slot order matches these examples but is not the full component grammar.

## Reused behavior versus reconstructed host work

[[model.js|The confined model]] runs original public `useComboBoxState` through the existing public-React-hook facade and a detached React root that renders null. It uses `defaultItems`, matching the authored static item collection. Passing controlled `items` would disable Stately's default filtering; the differential test caught that distinction.

[[patch.mjs|A source-hash-pinned extraction]] appends a proposed `createComboKeyboard` factory to the published React Aria module. It retains original Enter commit, Escape revert and directional open/clear-highlight callbacks, and chains them with the previous [[../keyboard/README|collection keyboard factory]]. Shortcut dispatch, repeat/composition guards and state transitions remain upstream code. Tab explicitly throws. Link/action items are not admitted, so their browser branches are unreachable. This is experimental source factoring, not a supported upstream export.

The new code is roughly 12 lines of source extraction, 23 lines of model wiring, 13 lines of descriptor construction and 68 lines of browser admission/adapter/reference scaffolding (several statements per line; not a complexity metric). Existing keyboard/layout extraction is reused. Custom behavior is localized to:

- Scalar input/focus/button/pointer observations and synchronous event cancellation.
- Trusted DOM projection, basic ARIA attributes and IDs, and preserving input focus during pointer selection.
- Disabled pointer-activation rejection before calling the original selection manager. Calling its raw `select(disabled)` can reset an empty selection and close the popup; the higher-level interaction layer must guard activation.
- Declared nullable output admission, descriptor validation and owner teardown.

This is meaningful implementation reuse, but not a full React Aria behavior adapter. The candidate popup is an inline region rather than the reference's positioned overlay. Candidate announcement, outside dismissal, blur/Tab commit, focus restoration, mobile/AT, IME sessions, nested scrolling, virtualization and multi-widget ID isolation are unqualified. The model's additional public `forwardRef` facade supports imported dependency initialization; the owner still renders null and no DOM refs are passed into SES. Arbitrary replacement model modules and hostile CPU availability are not audited here.

## Differential evidence

[[run.mjs|The browser suite]] runs all three authors through both paths. [[results.json|Recorded results]] retain descriptors and semantic output sequences. Assertions cover:

- Typing from no selection and arrow highlighting emit no semantic writes.
- Filtering and active-descendant highlight target the intended enabled option; Enter commits it.
- Escape restores the selected text without a write.
- External value admission changes displayed text without an echoed write.
- Clearing an existing selection emits `null` in both implementations. This is upstream semantic clearing, not suppressed as a draft edit.
- Disabled click activation emits nothing, and arrow traversal skips the disabled option.
- Enabled pointer selection commits and input focus is retained.
- Disposal removes controls, refuses later owner admission and disconnects candidate input/key listeners.
- Inert bindings cannot execute during authoring; replacement callbacks, forged root/fields, invalid disabled-key types and refs are rejected.

The browser fixture explicitly emulates non-Apple platform conventions, as in the keyboard experiment. Candidate keyboard processing runs synchronously in browser SES without native DOM/events endowed. No actual backend writes are made: the test records admitted semantic outputs.

Reference live-announcer nodes can remain in the document after control teardown. The suite does not claim complete global DOM-effect cleanup, and candidate announcements are absent. Passing these assertions is not an accessibility certification.

The useful outcome is a recognizable, unchanged JSX authoring subset backed by reused Stately and Aria decisions. The next choice is whether to pursue an upstream-supported interaction factory and expand the host-effect contract, or accept a deliberately smaller catalog. The remaining work is primarily behavioral coverage and host effects, not inventing another expression language.
