# Searchable country field through Zag

Status: discovery proposal; no implementation or test execution in this probe.

The smallest reusable candidate is the existing experimental `zagComboboxRows()` adapter plus local filtering. A screen declaration alone cannot satisfy this task: the supplied adapter always displays all admitted options. It also accepts at most 100 options, so a comprehensive country catalogue cannot use its current contract. No framework, fixture or dependency changes were made here.

## Discovery route

The initial approach was to find the repository's Zag integration and reuse its combobox rather than implement key handling. [[../../../docs/index|The component docs index]] explicitly points to [[../../../docs/zag-interaction|Zag interaction boundary]]. That document led to [[../../zag-interaction/README|the existing interaction spike]], whose final paragraph explicitly identifies missing draft filtering. This cue exposed a ready-made lifecycle/event bridge, not a supported application extension. I did not inspect the other discovery report or the native discovery directory.

## Reuse and remaining work

| Requirement | Existing reusable mechanism | Remaining work or limit |
| --- | --- | --- |
| Labels shown, stable codes committed | `collection({ itemToValue, itemToString })`; option text uses `label`; `onSelect` dispatches `detail.value` | Supply vetted `{value: 'BR', label: 'Brazil'}` records. Existing `choice` stores a string code. |
| Type to filter | Pinned Zag exposes `onInputValueChange` and an updateable collection | Add filtering to trusted adapter; current fixture has none. |
| Arrows highlight without writes | Zag machine navigation changes highlight; only `onSelect` dispatches the write command | Keep `inputBehavior: 'none'`; do not write from input/highlight callbacks. |
| Enter commits once | Zag `INPUT.ENTER` selects highlighted item, closes, and prevents form submission for an open highlighted selection by default | Existing bridge suppresses an admitted unchanged value. Test delayed admission and repeated Enter; this is not a general exactly-once transport guarantee. |
| Escape dismisses without commit | Pinned machine Escape transitions invoke close without selection | Reuse machine and its props; no application Escape handler. |
| Tab / Shift+Tab navigate normally | Input connector does not define a Tab handler; outside interaction dismisses | Preserve native focus order. Test while open as well as after Escape. |
| Generating status remains unchanged | Existing Jessie handler patches only `choice`; fixture rejects any other patched fields | Map this field deliberately if using another table/schema. Do not encode interaction states into job status. |
| Options refresh preserves focus/draft | Existing leaf ownership retains input DOM; adapter updates the running machine; collection watcher updates items/highlight without setting input text | Recompute filtered options against retained query, never reconstruct input or service. An external committed-choice change intentionally synchronizes label and differs from an options-only refresh. |
| Removed-row cleanup | Row presentation `dispose()` unsubscribes, stops the machine, releases prop handlers and rejects late events | Keep filtering synchronous and local; any future scheduled filtering needs cancellation. Listener-leak completeness remains unproven. |

For an unchanged already-admitted selection, the current bridge intentionally produces zero patches. “Once” here means one command for a new valid selection, not a patch every time Enter is pressed. Enter without a highlighted admissible item must not fabricate a country.

## Minimal proposed adapter delta

Keep the existing seven-part leaf and bootstrap `rowPresentation: zagComboboxRows()`. Use the existing `job.options` / `job.choice` contract for the smallest experiment; a real `countryCode` field on another entity requires an explicit bridge/handler change because the current adapter hardcodes table `job`.

Within each row controller, separate the full admitted catalogue from visible filtered items. Validate choices against the full catalogue, never against the filtered subset. Retain a local query updated by `onInputValueChange({inputValue, reason})`; the pinned reason union includes `input-change`, `item-select`, `clear-trigger`, `script`, and `interact-outside`. Filter labels case-insensitively on user input, retain an empty collection for no matches, and reset the query after selection or dismissal. Do not copy the upstream example's fallback to all items when nothing matches. Decide locale/diacritic matching explicitly if needed.

Construct the collection from visible items and repaint matching option nodes using `api.getItemProps({item})`. Keep the same `VanillaMachine`, call `updateProps`, and use its ordinary `subscribe`/`connect`/`spreadProps` path. Recompute the visible collection when either query or admitted catalogue changes, but avoid updating props recursively on every paint. Continue validating selection against admitted enabled options and emit only the existing `zag-select` event. Do not add application keyboard handlers, synthetic input events, hidden-input bridges, durable draft columns, or status transitions.

The actual pinned API supports these machine properties:

```js
{
  collection: combobox.collection({
    items: visibleItems,
    itemToValue: item => item.value,
    itemToString: item => item.label,
    isItemDisabled: item => item.disabled,
  }),
  value: selected ? [selected] : [],
  inputBehavior: 'none',
  selectionBehavior: 'replace',
  allowCustomValue: false,
  onInputValueChange: filterDraft,
  onSelect: commit,
}
```

This is an API sketch, not an executable declaration: `visibleItems`, `filterDraft`, and `commit` belong to the proposed trusted controller. The existing public `zagComboboxRows()` takes no configuration or callback, so passing these as screen attributes/options would invent an API.

Keep the selected label available when its code is absent from the filtered view. The pinned machine retains a selected-item map, but its `syncSelectedItems` also calls `collection.stringifyMany(value)` when the committed value changes. Ordering a selection, clearing the query and admitting the new choice therefore needs a focused regression test; do not assume collection replacement alone solves every label synchronization case.

## Unsupported boundaries

The native interaction-source checker cannot recognize the trusted custom event producer; production acceptance requires the narrow declared producer contract identified in the boundary document. Zag runs trusted DOM-capable code, with document listeners and local transient state; this does not establish Jessie confinement, execution budgets or global replay. Generalizing the table/field and raising the 100-option cap are explicit adapter-contract changes, outside this probe. Removing the committed option currently fails admission rather than silently clearing it; data producers must maintain that invariant or separately define a new policy.

## Evidence and qualification

No tests were run, and no pass is claimed. I read [[../../zag-interaction/browser.test.mjs|the existing browser test]]: it exercises SSR input identity, one Enter selection, options refresh preserving focused draft, external selection without an echoed command, Escape, Tab after Escape, retired-node events and disposal. It is not a search test, does not test Tab while the popup remains open, and is not an exhaustive duplicate-command or listener-leak test. [[../../zag-interaction/fixture.js|The fixture store]] enforces choice-only writes; the browser test checks `generating` after typing, not explicitly after selection.

Before implementation qualification, test label/code separation; no-match search; ArrowUp/Down and disabled options; one Enter patch with unchanged `generating`; Escape with zero patches; Tab and Shift+Tab while open; selected labels excluded by search; collection updates that remove the highlighted option while preserving node identity/focus/draft; and disposal while filtering/open. Test repeated commands before asynchronous admission if stronger deduplication is required.

Exact inspected sources:

- [[../../zag-interaction/combobox.js|Existing adapter]]: `zagComboboxRows`, `admit`, `commit`, `paint`, `dispose`; [[../../zag-interaction/commit-choice.js|declared choice handler]]; [[../../zag-interaction/browser.js|bootstrap]]; [[../../zag-interaction/screen.html|part declaration]].
- [[../../../interpreter/screen.js|Interpreter]]: row `presentation.create/admit/dispose` sites around lines 4412–4646 and `adoptTree` leaf ownership at line 5429.
- [[../../zag-interaction/package.json|Pinned package manifest]] and [[../../zag-interaction/package-lock.json|lockfile]]: combobox and vanilla 1.49.0.
- Installed pinned source under `plugins/omnishell/spikes/zag-interaction/node_modules/@zag-js/combobox/dist/`: `combobox.types.d.ts` (input reasons/properties), `combobox.machine.js` (collection/value watchers, Enter/Escape/outside transitions and selected-item synchronization), `combobox.connect.js` (native key events and Enter default prevention). `@zag-js/vanilla/dist/machine.d.ts` confirms `updateProps`, `subscribe`, `start` and `stop`. These generated dependency files are installation artifacts, not durable repository docs.
- [Official Zag combobox guide](https://zagjs.com/components/combobox): confirms label/value mapping and application-owned filtering through the input callback and collection. Its current examples are guidance; the installed 1.49.0 API/source is the version-specific authority used here.
