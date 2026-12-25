# UI SDK interaction runtime

The pinned `@ui-sdk/core` and `@ui-sdk/web` release is `0.1.0-beta.26`.
The SDK build produces the pinned browser assets. Pronto copies each app’s selected assets during generation.

`runtime.js` serves the token editor, combobox/dialog and calendar profiles.
`control-runtime.js` and `ui-sdk/controls/*` serve the reviewed control families.
`asset-manifest.json` records each selection's transitive chunk closure from a
single build graph. The compiler copies only that closure, preserving shared
SDK identity without loading every custom-element registration.

`sdk-tags.json` carries the pinned custom-element inventory and reviewed authored
part lists for generation. The inventory recognizes vendor elements; the part
lists grant composition authority. Neither is shipped in the browser runtime.
Generation rejects undeclared SDK roots and unreviewed parts even if another
selected entry would register them.

`src/control-profiles.js` is the control configuration, state and ownership
registry. Pronto projects it into closed CUE constraints; changes require
rebuilding artifacts and regenerating `plugins/pronto/sdk-control-profiles.cue`.
The compiler supplies stable IDs to declared static parts; authored IDs win.
Structural edits can change generated IDs, so use explicit IDs when a part must
retain identity across such edits. Dynamic option rows remain IVM-owned.

`THIRD_PARTY_LICENSES.txt` is emitted as the artifact banner. The build audits
its esbuild input packages against that inventory. The package carries two pnpm patches. Screen teardown can run while a custom element is still connected. The adapter releases its controller after running the component cleanup.

| Surface | Why the local change is needed |
| --- | --- |
| Input hydration | A retained input can be typed into before its part connects. The web renderer defers the first value write for an edited input until the component has bound it. The component can adopt the edit with its selection intact or apply its authoritative value. |
| Autocomplete and async options | Restore stored text quietly on disabled and read-only controls. When the current suggestion request fails, clear its items and pagination so Enter cannot select a stale result. |
| Checkbox group | Allow non-agent imperative `setValue` restoration while disabled so row replay stays exact. |
| Async mention menus | An authored option stays mounted when its key is absent from the latest query. The loader’s result determines which options appear, including when a failed read clears the list. |
| Calendar and date input | Clear transient keyboard focus on disposal, stop range validation at the last representable date, and use the declared reference date for partial input during replay. |
| Resizable | The adapter subscribes through the resizable controller. Panel reconciliation publishes the count after it has applied panel constraints, layout and handle assignments. A pending structural change clears the count. |
| Label | Bind the exact declared element in its live screen and release its accessible name on disposal. |
| Modal surfaces | Modal inertness also has to cover siblings inserted while the popup is open. |
| Popup and cropper | Setting a popup closed cancels pending hover and keyboard-focus timers, including when it is already closed. The cropper controller clears unfinished gestures on a retained element. |
| File input | Only the mounted intake zone accepts files. Disposal releases file references, and a queued native change belongs to the intake session that accepted the file. |
| Overlay host and toast | Overlay hosts subscribe only to an explicitly assigned registry. The adapter releases its registry or toaster when the screen stops. Standalone regions use a private fallback queue and leave F6 with the shell. |
| Waterfall | Valid finite ranges can need more decimal places than JavaScript accepts in `toFixed`. |

Run `deno task build` here to rebuild the checked-in artifacts. Deno runs the frozen pnpm installer, esbuild produces the shared browser graph and its dependency manifest, and `deno bundle --frozen` produces the compiler validators. Run `pnpm test` for the component suite.
The public authoring contract starts at
[[../../../pronto/docs/interaction-components]]. The Margin app integration
suite exercises generated bindings against the real renderer. Maintained
profiles qualify specific compositions, not every upstream method or option.

## Parity evidence

[[src/parity-catalog.js|The pinned API catalog]] inventories every exported
custom-element entrypoint and public manifest surface. Its tests pin the export
set and public shape so a dependency update cannot silently widen the contract.
The supported classification currently covers generic control state and static
root configuration only; it is a conservative lower bound, not an adoption
percentage or a claim about specialized editor/calendar profiles.
It inventories only manifest-declared element surfaces: controller/API values
count as one surface. The nested TypeScript audit separately inventories their
returned methods and properties; neither inventory establishes adoption.

The nested TypeScript audit classifies signature evidence into candidate adapter
shapes. A getter-like name or a synchronous type is not proof of purity, safety,
or adoption; each reachable method still needs behavior and lifecycle evidence.
`documented` means the pinned component guide exists and the shipped CEM or
exported API type supplies documentation evidence; it does not mean that guide
mentions the individual surface. `public`, `internal`, and `uncertain` likewise
describe exported evidence only, never an available app capability.

A family is adopted only after its generated app contract and real interaction,
external admission, disposal and renderer-update cases pass. An unregistered
profile or capability spike is evidence for the next implementation, not an
available app API. Callbacks, commands, DOM references and asynchronous actions
need explicit boundary contracts in addition to mounting a component.

A calendar unavailable predicate is view-only for new choices. Stored calendar
selections remain authoritative even when now unavailable; the runtime lifts the
matcher for that one external write and restores it in `finally`.
