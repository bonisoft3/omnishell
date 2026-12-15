# Grouped multi-select through the native machine

Status: executable prototype; no application adoption. This extends the [[../published/README|published combobox experiment]] with a different interaction model. It uses actual `#Machine`, `interpretScreen`, TanStack maintained queries and SES-evaluated leaves. The independent oracle is pinned React Aria Components 1.22.1 (`ListBox`, `ListBoxSection`, `Header`, `ListBoxItem`) with `selectionMode="multiple"`, `selectionBehavior="toggle"` and `disabledBehavior="all"`.

## Authoring

`widget.cue` defines `#MultiSelect`. Authors supply a label, options (`id`, `label`, `group`, `disabled`, `order`), selected IDs and an output entity/row/field. `component.cue` authors a tools selector. `actions.cue` was independently authored and copied unchanged: two groups, a disabled middle item, initially selected keys across groups, unsorted source data and a different output binding. Neither author supplies JavaScript or event handlers.

The CUE contract admits 1–100 options, unique safe IDs, known unique initial selected keys and the two explicit selection policies. The build vets the emitted chart against the repository's actual `#Machine` and rejects duplicate IDs, unknown initial selection, another selection mode and a reserved output field. This is a bounded prototype contract, not a published general component API.

## Execution and behavior

One essential UI row holds `phase`, `active`, `anchor` and `current`. The selected ID array lives in the bound collection; focus does not silently become selection. A maintained join plus correlated `toArray` supplies ordered option facts to the machine. Per-group maintained projections derive selection attributes and notify their actual subscribers. The engine maintains the dataflow; custom pure leaves implement navigation, toggle and range rules.

Group order is fixed by first appearance in the initially sorted declaration. Within each group, order and ID determine row order. The same group rank governs navigation, so a cross-group numeric order update cannot make keyboard traversal disagree with the grouped DOM. Group reassignment/addition is outside this fixture; option label/order/disabled updates and removal are exercised.

The browser host has two scoped listeners: prevent pointer focus theft from options and focus the owned listbox on click. There is no focused-text-input adapter here. The candidate uses container focus and `aria-activedescendant`; React Aria uses option focus. Tests compare selection semantics, grouped option order and ARIA selected/disabled/multiselectable state, not identical focus implementation or screen-reader output.

Declarative effects write only the declared output row/column. Existing removed selected keys are retained, matching the controlled React Aria oracle; removal itself emits no user output. A later user gesture may preserve those prior keys, but cannot introduce a new unknown key or a newly selected disabled option. External admission emits no output and resets range metadata.

## What the oracle exposed

- A range needs an anchor and its previous endpoint, separately from the current focus. Replacing the previous range must preserve unrelated selections.
- A same-selection range operation must not publish output or update selection metadata. This matters when an initially selected item is the first range destination.
- Removing the anchor or previous endpoint does not justify inventing a replacement range. The source manager returns an empty key range when an endpoint is missing; paired tests cover both cases.
- A controlled React Aria reference must retain the `Selection` object supplied by `onSelectionChange`. Converting it to an array for controlled state erases its anchor/current metadata and creates a misleading oracle. Only the recorded semantic output is converted to an array.

These reconstructed rules are custom behavior code, not supplied by IVM. Source inspection used `react-stately/dist/private/selection/SelectionManager.mjs` (`extendSelection`, `toggleSelection`, `getKeyRange`) and `react-aria/dist/private/selection/useSelectableCollection.mjs` navigation. Candidate code does not import or extract those private implementations.

## General integration fixes

Keyboard observations now retain the individual boolean `shiftKey`, `altKey`, `ctrlKey` and `metaKey` fields, alongside the existing `modified` OR flag. The same additive observation is copied for machines and ordinary keyboard handlers. It exposes no native event or DOM capability. The repository regression `test/keyboard-modifiers.test.ts` verifies the distinction and absence of target/cancellation authority. The candidate refuses Ctrl/Alt/Meta navigation without cancelling its browser default.

The fixture subscriptions now pass `{includeInitialState:false}` explicitly. In this pinned TanStack version, omitting the option tracks delivered keys and can suppress deletion of an initial row that the subscriber never received. The facade reads initial state separately, so it needs the explicit all-future-changes contract. A regression deletes an untouched initial selected row and observes its removal notification. This fixes the fixture adapter, not the renderer, and is also applied to the previous combobox facade. Other raw callers can be audited separately.

## Run and evidence

From this spike's parent directory:

```sh
mise exec github:cue-lang/cue@0.18.0 -- npm run test:multiselect
mise exec github:cue-lang/cue@0.18.0 -- npm run test:published
```

[Results](results.json) include two paired keyboard/toggle/range sequences, two paired admission/mutation sequences, missing-anchor/current comparisons and ten per-option pointer cases generated from author data. Every paired sequence compares all recorded selection writes (set-valued arrays normalized for ordering), option order and ARIA selected/disabled state. The suite also checks modifier refusal and teardown. [Store evidence](store-results.json) isolates untouched-row deletion, retained selection and unknown-key refusal; [build evidence](build-results.json) records schema checks. [Screenshot](gallery.png) shows the native candidate.

The suite and the prior published-combobox suite pass. The repository keyboard observation regression also passes. Generated cases cover all declared options, not an exhaustive generated statechart walk. No native IME, assistive-technology, touch, virtualization, typeahead, select-all, Shift-pointer, arbitrary platform shortcut or complete React Aria compatibility claim is made. This round did not measure latency or Lighthouse.

## Complexity and generalization

[Metrics](metrics.json) count parsed JavaScript/JSX syntax tokens excluding comments: 832 for behavioral leaves, 1,363 for the fixture store, 1,006 for browser setup plus the independent React oracle, and 145 for the markup wrapper. Embedded markup counts as a string token; CUE and tests are excluded. These are responsibility inventories, not a claim of total source reduction.

The same native architecture handles a second, richer component without React ownership in the candidate, a new chart runner or a custom notification scheduler. Each author remains a data declaration. However, implementing new interaction semantics still required custom pure leaves and differential tests. This is evidence of reusable authoring and testable framework behavior, not proof that LLMs discover the API or become more productive. The framework owns the difficult semantics so individual app authors do not have to reproduce them.
