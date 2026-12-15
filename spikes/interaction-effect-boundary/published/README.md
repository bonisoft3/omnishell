# Published machine combobox

Status: executable integration spike; not adopted into an application.

The candidate uses the repository's actual `#Machine` contract, `interpretScreen`, machine engine, SES leaf evaluation, renderer and declarative effects. There is no React hook owner, extracted React Aria keyboard code, replacement chart interpreter or widget DOM renderer. The previous [[../native/README|native experiment]] and [[../combobox/README|React Aria comparison]] remain unchanged.

Author entry point: [[AUTHORING|generated declarative examples]]. The authoritative contract is `widget.cue`; generated examples and cases come from its admitted instances.

## Run and evidence

From this spike's parent directory, install the pinned dependencies with `npm ci`, then run with CUE 0.18.0 (the schema uses aliasv2):

```sh
mise exec github:cue-lang/cue@0.18.0 -- npm run test:published
```

Alternatively set `CUE_BIN` to that version's executable. `build.mjs` copies the current repository `machine.cue`, exports `component.cue`, vets the emitted machine against `#Machine`, and verifies that the previous reducer vocabulary is rejected. It bundles leaves for the existing interpreter module loader; it does not compile a new expression language.

[Build evidence](build-results.json), [browser evidence](results.json), [complexity inventory](metrics.json), and [screenshot](gallery.png) are checked in. The browser suite passed, including an independent parent-agent run. It observed exactly three semantic writes (the keys for Nuxt, SvelteKit and Astro), 27 local UI writes, two regions, zero forms and one machine. Its scripted browser trace covers all 19 declared transition alternatives, enumerated from the emitted chart. This is declaration coverage of scripted scenarios, not generated stimuli, exhaustive state-space verification or the repository's full machine-walk gate.

The suite exercises the unchanged ShadcnUI datalist screen's valid/invalid typed commits, then the candidate's trigger, filtering, empty results, Arrow/Home/End navigation, Enter and pointer selection, Escape, outside dismissal and focus. Regression cases cover external admission without echo, equal-value caret preservation, composition suppression, highlighted-option disable/removal, synchronous native key cancellation, and teardown. Synthetic composition events do not qualify native IME or screen-reader behavior.

## What is shared, and what remains custom

`widget.cue` defines the reusable `#Combobox` and published chart; `component.cue` supplies the framework author instance. `leaves.js` contains pure row/event calculations evaluated through the existing SES loader. `screen.js` contains ordinary interpreter bindings. UI writes own only the essential fields `phase`, `draft` and `active`; the bound choice belongs to a separate collection. Only declared commit effects write that choice.

`store.js` uses pinned public TanStack DB local-only collections and maintained live queries for filtered, ordered and enabled options. Public subscriptions retain those views for the mount lifetime. Literal case-insensitive substring matching runs in a query predicate, not an expression-optimized search operator. This is a bounded complete local option set, not remote pagination or locale-aware search.

The effective row is now a maintained projection: correlated `toArray()` children materialize ordered all/visible/enabled options, a bound-value join supplies the selection, and a downstream `fn.select` derives presentation fields. The public per-view `subscribeChanges` API replaces the custom notification registry and wake fanout. `answer` only reads the corresponding collection. The store still adapts local writes and semantic output to the fixture collections; this is not a production Mecha store adapter, durable replay, SSR adoption or transport integration.

[Store evidence](store-results.json) verifies every subscribed UI publication and every returned local draft write against independently computed candidate/enabled membership, including empty matches, literal `%`, disable and removal. Correlated-owner and bound-key indexes are explicit. Functional predicates/projections remain opaque to expression optimization; engine maintenance does not make the behavior functions declarative SQL.

The browser harness supplies scoped pointer/focus/outside listeners and a focused-input value adapter. These remain trusted custom support and are revoked on teardown. Keyboard dispatch and synchronous default cancellation belong to the existing interpreter. The candidate itself is Omnishell-rendered; the harness does not manually construct option DOM.

## Integration contracts exposed by the experiment

- **Derived facts need provenance.** Changing the draft on entry can leave the current effective row's candidate facts describing the previous draft. `candidateDraft` records their input; reconciliation waits until it agrees with the essential draft. Otherwise an entry `always` transition can erase a newly chosen highlight against stale candidates.
- **Native change follows keyboard commit.** Enter closes the editing state before a subsequent native change event. Typed-label commits are admitted only while editing, preventing a duplicate semantic write. Unknown labels remain local and never become output.
- **A dirty focused input needs property synchronization.** Ordinary value binding did not restore its DOM property after Escape. The scoped adapter writes only when the property differs from the authoritative draft; equal echoes preserve selection and node identity. This is a proven renderer integration gap, not evidence that every custom DOM effect has disappeared. A production binder change needs separate active-edit/remote-admission regression work.

Removing or disabling the highlighted option clears its eligibility before a later Enter can commit it. External choice admission emits no user output. These are tested invariants for this fixture, not a universal output-admission or hostile-code security proof.

## Complexity comparison

The existing `apps/shadcnui/components/combobox.cue` is a native datalist: two regions, one form and no machine or JavaScript behavior. This richer candidate cannot honestly be called a simplification of that zero-JavaScript baseline. It uses the same framework choices and commit-only validation invariant, but a custom inline popup rather than native datalist presentation. The baseline's validation-error presentation is not replicated exactly.

The more relevant structural comparison is `components/command.cue`, which already implements virtual-focus navigation: four regions, one machine, ten form definitions and one keyed region. At six rendered options its template structure produces 35 forms. This candidate uses two regions, one machine and no forms, replacing hidden movement forms with row facts and pure leaves. It is not a complete command-palette replacement.

| JavaScript responsibility | Parsed syntax tokens | esbuild-formatted nonempty lines |
| --- | ---: | ---: |
| Store fixture and maintained queries | 1,781 | 86 |
| Pure leaves | 556 | 15 |
| Browser setup and scoped adapters | 700 | 50 |
| Screen module wrapper | 95 | 9 |

These are JavaScript-only normalized metrics, not total component complexity. Embedded HTML is a string token; CUE is excluded. The DOM inventory separately measures template structure. `metrics.json` also inventories the previous native harness, but that harness includes its React Aria oracle and different responsibilities, so no overall percentage reduction is claimed. Physical source line compression is not used as evidence.

The concrete simplification is removal of the custom chart runner, receipt protocol and manual widget rendering from this candidate, in favor of existing Omnishell machinery. The remaining cost is explicit: declarative chart/markup, leaf calculations, a fixture store facade and scoped host adapters. No latency or Lighthouse improvement was measured. Styling is deliberately bare; this is behavior and integration evidence, not visual Shadcn parity or full accessibility qualification.

## Declarative authoring and the second iteration

Authors now instantiate `#Combobox` with `label`, an option list (`id`, `label`, `disabled`, `order`), an initial `value` key, and `output: {entity, id, field}`. They do not write handlers, machines or DOM effects per widget. Keys and labels are distinct; commits use keys. The shared component owns keyboard behavior and admits exactly the declared output column and row.

The bounded contract requires 1–100 options, unique safe IDs, unique nonempty labels (typed-label selection would otherwise be ambiguous), an existing initial key, and safe output identifiers that cannot collide with UI tables or the row key. Seven negative CUE cases reject duplicate IDs/labels, unknown initial value, unsafe IDs, reserved entity/field and excess options. Author label and machine attributes are escaped; option text uses existing renderer text bindings. Dynamic remote/paged sources and multiple widgets per mount remain outside this prototype.

`station.cue` was independently authored from that interface and copied unchanged. It has unsorted station data, a disabled middle option, different labels/keys, and output `trip_preferences/weekend/arrival_station`. The same adapter renders ordered options, skips the disabled station, filters “Far”, commits station IDs to the declared field and accepts external admission without output echo. It required no per-widget runtime branch. The second fixture exposed an ordering error hidden by sequential original IDs, which is now covered by the browser test. This is concrete reuse and correction evidence, not a controlled measurement of LLM productivity or compatibility with ordinary React/shadcn JSX.

Relative to the preceding checkpoint, the custom wake fanout and manual read-time row assembly are deleted. Six navigation leaves became one parametric `move` leaf through the existing leaf-parameter contract. The behavioral chart and scoped host adapter remain. JavaScript store tokens increased from 1,307 to 1,781 because maintained projections and generic output adaptation are explicit; leaf tokens fell from 597 to 556 despite adding key/label separation. Overall JavaScript did not shrink. The gain is fewer independently implemented coordination mechanisms and a smaller per-author surface, backed by the same browser regressions and additional projection/author-contract checks. No custom scheduler, new expression compiler or broader popup abstraction was introduced.

## Discovery and generated conformance

The component is listed as an experimental entry from Omnishell's [[../../../docs/index|documentation index]]. `generate.mjs` reads the two emitted author instances and their CUE source to produce [[AUTHORING|author examples]] and `generated-cases.json`. It does not parse CUE, infer a component from prose, or duplicate the machine. The examples are reproducible excerpts of actual admitted source rather than separately maintained snippets.

The generated browser suite instantiates every enabled option through pointer and keyboard selection and every disabled option through pointer and typed-label refusal: 18 cases across the two current authors. Expected semantic outputs use the declared entity row/field and option key. Keyboard sequences derive the target's position in the filtered enabled order; the actual interpreter handles the gestures. Every case starts with focus outside the component, opens through its trigger, checks input focus, and verifies exact output or refusal. These are generated stimuli over declared data, in addition to the separate 19-alternative scripted chart trace. They are not an exhaustive chart walker, all-state model proof or a full accessibility suite.

A bounded native-focus experiment removed the scoped click-focus listener and added `autofocus` to the input. Opening after focus had moved outside left focus outside: the new browser assertion failed (`false !== true`). Autofocus on insertion does not perform focus transfer on reopening an existing inline control. The experiment was rejected and the existing scoped adapter restored. Switching to a popup containing a newly shown input would change the established input-combobox interaction, so it was not used to manufacture a deletion. Focused-value synchronization likewise retains its explicit adapter; the renderer's current focused-control guard is a distinct policy boundary.

This round changes discoverability and generated test coverage, not runtime complexity or performance. It gives an author a named contract, executable examples and rejection feedback, but does not establish that an LLM will discover or use it more reliably without an authoring evaluation.

The multi-select experiment found that initial snapshot reads must pair with explicit `subscribeChanges(fn, {includeInitialState:false})` for all future deletions. This facade now states that public contract; see [[../multiselect/README|the untouched-row regression]].
