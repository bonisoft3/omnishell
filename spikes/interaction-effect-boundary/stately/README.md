# Public React Stately hook with Omnishell DOM ownership

Status: bounded integration probe; not a complete accessible combobox or production API.

```
npm ci --ignore-scripts --workspaces=false
npm run test:stately
```

Run from the parent effect-boundary directory. The probe starts an ephemeral local server, runs Chromium, records [[results.json|results]] and closes its server/browser. [[model.js|The model]] imports the supported `react-stately/useComboBoxState` and `react-stately/Item` entry points without modifying package code.

## Boundary

Actual Omnishell `renderDocument` produces the visible input, list and status markup. Actual `interpretScreen` owns the outer rows and the existing presentation lifecycle. A trusted presentation adapter projects hook snapshots into that DOM. It changes the input value only when necessary, retaining the native input and caret on options-only admission. This is explicit host projection, not a new generated Omnishell binding API.

A separate ordinary React root mounted on a detached DocumentFragment hosts a component that always returns null. React owns hook state/effects, not visible widget DOM. The original Stately hook executes inside a SES compartment. The host gives it validated immutable row data and narrow publish/semantic-selection callbacks; native events, DOM refs and browser globals never cross.

The React facade exposes wrapped public `useState`, `useReducer`, `useRef`, `useMemo`, `useCallback`, `useEffect`, `useContext`, `useLayoutEffect`, `useInsertionEffect`, `createContext`, `createElement`, `isValidElement`, `Children.forEach`, `Children.toArray`, `Fragment` and the actual React `version`. It exposes neither ReactDOM nor React internals. `version` and `useInsertionEffect` matter: Stately's `useControlledState` selects its early-effect path based on React version even without `document`. Omitting them silently selects different behavior.

React refs here are local boxes, not DOM refs. React elements are collection descriptions consumed by Stately, never returned to ReactDOM by the trusted owner. The detached root has no application context providers. Effect callbacks still run under real React lifecycle; their lexical environment is the compartment. The probe does not constitute a general audit of every React hook against hostile code. Hook misuse can violate ordering, loop, allocate or stall the host. No CPU/memory isolation is claimed.

The compiled Stately module references `document` only to select a hook timing branch; observed compartment globals document/window/fetch/setTimeout/requestAnimationFrame remain absent. Scheduling of state/effects happens in trusted React. The module is bundled with a React facade import, not a replacement hook implementation. No custom reconciler, state machine or keyboard reducer is implemented.

## Evidence and limits

The browser passes:

- Native typing and options-only updates retain the same input, draft and caret; no writes.
- Public `selectionManager.setFocusedKey` plus `commit` emits one declared selection, which runs through the existing Omnishell Jessie handler and fixture store.
- An externally admitted committed value updates the displayed text without echoing a write.
- Disabled selection is rejected by Stately.
- Actual row removal unmounts the hook owner, removes listeners and revokes host commands; a retained detached input cannot publish more updates.

The `highlight`, `commit` and `select` commands are diagnostic calls to public state methods. They are deliberately not bound to Arrow/Enter/Escape. Stately does not supply keyboard event interpretation, virtual focus, scroll visibility, ARIA relationships, popup dismissal, focus restoration, native composition handling or screen-reader announcements. This probe does not claim any of those. The visible list is diagnostic plain markup, not mislabeled as a complete accessible combobox.

Admission and output validation reuse the preceding bounded combobox contract. Arbitrary authored callbacks, schemas and DOM customization are not accepted. The host projects only the fixed compiled model; its snapshot protocol is not certified for hostile alternative model modules. StrictMode, hydration of Stately state, HMR, multi-widget screen-reader behavior and queued teardown races remain outside this round.

## Authoring implication

A familiar component/slot/prop vocabulary can front Omnishell and Stately, but Stately alone does not make React Aria's entire component behavior available. App authors should not be required to implement the missing keyboard/ARIA adapter. That reusable adapter is still framework work, or must be delegated to a vetted upstream behavior implementation.

The existing [[../../../../../apps/shadcnui/README|shadcn gallery]] is a useful external-fidelity exercise, not evidence that state plus markup reproduces every upstream control. Its combobox explicitly substitutes native datalist and records expanded/virtual-focus gaps. Replacing its state with Stately would not close those gaps by itself.

A representative next gallery should compare tabs, combobox and dialog against pinned upstream React Aria fixtures, with identical authoring examples and differential keyboard/focus/ARIA tests. Any full trusted upstream host, Stately-only adapter and unsupported behavior must be labeled separately. Passing state tests is insufficient to declare component fidelity.
