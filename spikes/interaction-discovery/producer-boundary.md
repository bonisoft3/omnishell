# Trusted component producer boundary

Status: source investigation at `bb8d1333de`; no tests were run for this report. The subsequent [[../zag-interaction/output-ingress|runtime ingress experiment]] implements part of the proposed boundary. The findings below describe the inspected baseline.

The fixture's `zag-select` event is accepted by the generic handler path, but has no declared producer or terminal-enforced payload schema. `check-presentation` does **not** reject that event: it does not inventory it. A producer manifest would close an inventory gap, not establish user-event authenticity or automatically enforce payload admission.

## Inspected baseline

| Layer | Actual behavior and evidence |
| --- | --- |
| Presentation inventory | [[../../check-presentation.ts|check-presentation.ts]] `visibleEvent` at line 25 recognizes only scoped native names: click, input, change, submit, keydown/up and pointerdown/up followed by `@id`. `sourceEvents` at lines 104–125 walks machine `on` declarations and skips nonmatching keys. The fixture has no `data-machine` and uses `data-on-zag-select`; therefore this path creates no interaction-source obligation for it. This is neither an explicit violation nor an unchecked custom-producer finding. |
| Native-source verdict | The same checker reports satisfied when a declared native source exists, violation when it does not, or unchecked for supported dynamic/opaque cases. Its own assumption excludes arbitrary script-generated events, and its satisfied explanation disclaims runtime availability. Custom elements may weaken a missing native source to unchecked; they do not register custom event producers. |
| Markup control coverage | [[../../interpreter/lint.ts|lint.ts]] `unwitnessedControls`, around lines 875–1012, recognizes any syntactically matching `data-on-*` on an ancestor/self under `data-live`. The fixture's trigger is covered by the `data-on-zag-select` ancestor. That checks wiring presence, not whether this particular control can produce that event. Other fixture controls can have unrelated findings; no whole-fixture lint pass is claimed. |
| Handler loading | `binds` in `lint.ts` treats `data-on-*` as module references. [[../../check-handlers.ts|check-handlers.ts]] loads declared modules in their Jessie role and explicitly does not execute them with an event. Neither establishes this producer's payload contract. |
| Runtime delivery | [[../../interpreter/screen.js|screen.js]] `wireEvents.bind`, around lines 3168–3202, constructs type/id/from and copies any non-null object `e.detail` into `fired.detail`. `step` around line 3097 calls the reducer with that event. No custom-event schema rebuild occurs here. The comment claiming the only CustomEvent comes from a checked hatch is no longer true for this fixture. |
| Fixture adapter | [[../zag-interaction/combobox.js|combobox.js]] checks row options, string bounds, duplicates, and selection membership/disabled state in its callback, then dispatches a bubbling `CustomEvent('zag-select')` with frozen `{value}`. Those are adapter checks, not generic listener admission checks. |
| Fixture consumer | [[../zag-interaction/commit-choice.js|commit-choice.js]] checks only `event.type === 'zag-select'` and `typeof event.detail?.value === 'string'`, then patches `choice` at the interpreter-supplied `event.id`. It does not enforce exact keys, length, catalogue membership or disabled state. A same-realm dispatch can reach this consumer without taking the adapter callback. |
| Fixture store | [[../zag-interaction/fixture.js|fixture.js]] permits only table `job` and changes containing exactly `choice`; it records and applies that value without checking option membership. This preserves the durable status column but is not payload validation. |

The adapter's normal emitted payload is checked locally and frozen. The stronger assertion “the handler payload is schema-checked by Omnishell” is false for the inspected path. A function-bearing extra field would be copied with `detail`; the current handler does not use that extra field, but the boundary has not removed it. This matters for keeping the Jessie argument contract data-only, independently of what this particular handler happens to read.

## Existing contract to reuse, with a different trust label

Hatches already declare `ports.reads` and named `ports.raises` payload shapes. [[../../interpreter/lint.ts|hatchSites/hatchLint/unhandledRaises]] inventory actual `data-hatch` mounts and compare handles/rows to their declarations. [[../../../pronto/schema.cue|Pronto schema]], around line 2364, uses object-valued `#MechaShape`; [[../../../pronto/emit.cue|emit.cue]], around line 3525, emits the ports into `shell.yaml` and resolves entity names to tables.

[[../../interpreter/hatch.js|hatch.js]] `rebuildDetail` rebuilds bounded primitive/object/array shapes, rejects missing/extra fields and deep-freezes the result. `mountHatch` validates names/shapes before dispatch. `screen.js` `bindHatches`, around lines 2411–2425, suppresses native IDL event names, requires a declared handler on the host, and dispatches non-bubbling custom events. These are useful existing grammar and ownership precedents. They do not apply to `data-presentation-leaf` or `rowPresentation` today, and a host-DOM producer must not pretend it has an iframe/worker isolation seat.

The fixture build directly bundles `browser.js`; [[../zag-interaction/browser.js|browser.js]] passes `rowPresentation: zagComboboxRows()` to the interpreter. [[../zag-interaction/build.mjs|build.mjs]] does not generate a producer registry or run these checks. The existing generation path emits hatch ports, not equivalent presentation-leaf producers.

## Minimum proposed declaration

Add a versioned trusted-host component entry to the generated terminal configuration, selected by a closed terminal-owned registry key and pinned artifact identity. Do not let authored markup choose executable source, expressions or callback functions. For this component, the declaration needs only:

- Component identity and the mount marker that selects it, with one producer instance per owning row/mount.
- Explicit admitted input fields and their bounded data shapes: selected code and option records; row identity comes from the renderer, not component payload.
- One named semantic output, such as `zag-select`, with exact shape `{value: string(maxLength: 64)}` using the existing Shape grammar.
- The host-local consumer binding (`data-on-zag-select="commit-choice"`) and declared component parts covered by its interaction contract. Coverage means the trusted implementation claims those parts participate; it is not a static proof of the keyboard algorithm.

This is a proposed extension, not existing API syntax. Keep its trust label “trusted host component,” separate from native DOM sources and isolated hatch units. No user-authored arbitrary callback belongs in the declaration; the registered implementation owns any internal library callbacks. The event should remain semantic, not a synthetic `input` or `change` pretending to be native.

## Required enforcement

**Generation:** emit and validate component identity, pins, input/output schemas and mount references alongside existing generated terminal configuration. A pin identifies reviewed bytes; it does not prove the bytes behave correctly.

**Lint and presentation checks:** inventory custom handler sites as well as scoped native machine events. A declared component output matched to its own mount/consumer can satisfy a *declared producer* obligation. Missing registry entries, undeclared outputs, handlers on the wrong mount and malformed schemas are explicit violations. Unsupported dynamic ownership remains unchecked. Do not globally reinterpret every `data-on-*` as a satisfied interaction source or insert custom events into `visibleEvent` as native sources.

**Runtime:** the terminal must validate inputs before mounting and rebuild every output through its declared shape before invoking Jessie. Use a fixed emission capability scoped to the current mounted instance; revoke it on disposal and bind row identity at the terminal. Do not accept identity, handler name, table or column from the detail. Dispatch only to the declared local consumer; public bubbling DOM events are not producer authentication. The generic handler listener must not provide a second unchecked route around this admission path. Merely adding manifest validation while retaining unchecked DOM delivery leaves the central gap open.

Shape rebuilding must only admit data. Existing `rebuildDetail` reads object properties; by itself it is not a promise that malicious getters will never execute. For a same-realm boundary, require plain own data properties or an equivalently enforced data-only transport before rebuilding; reject callbacks, DOM nodes and accessors. Validate live option membership and disabled state at the selection boundary against the currently admitted options, and revalidate domain acceptance where the application needs it. A 64-character string shape alone cannot establish those semantics.

## Negative cases and limits

Required negative tests include undeclared component/output, native event-name impersonation, wrong consumer mount, missing/extra detail keys, wrong types, oversized data, callback/accessor-bearing objects, invalid/disabled codes, forged row IDs, stale instance emission after disposal, and direct DOM dispatch bypassing the producer gate. Existing fixture boundary tests cover invalid option input and missing parts; they do not test these consumer-boundary attacks. Existing hatch shape tests reject wrong types and extra fields for hatches, not for this component.

Same-realm trusted JavaScript can dispatch a custom event. That observation is not, by itself, a vulnerability caused by devtools: the application Jessie reducer has no ambient DOM capability, while this adapter runs as trusted host JavaScript. The proposed boundary limits accidental capability/payload leakage and establishes declared routing within that trust model. It does not sandbox a malicious trusted component or withstand arbitrary code already controlling the host realm.

Neither manifest metadata nor `isTrusted` establishes a fresh user command. Adapter-generated custom events are synthetic, and [[../../interpreter/early-replay.js|early-replay.js]] intentionally replays captured gestures as synthetic events. [[../../interpreter/early-gestures.js|early-gestures.js]] captures native event types and does not define a custom-component command log. Producer liveness tokens can reject retired instances but do not prove freshness, ordering, deduplication or exactly-once domain effects. Replay needs a separately specified command identity and catalogue/version policy; authorization remains the application's/store's responsibility.

## Evidence scope

Inspected the source sections linked above, plus [[../../test/check-presentation.test.ts|presentation tests]] for native/missing/opaque sources, [[../../test/control-lint.test.ts|control lint tests]] for ancestor wiring, [[../../interpreter/hatch-smoke.js|hatch smoke tests]] for shape rejection, [[../../../pronto/vendored-unit.test.ts|vendored-unit generation tests]] for emitted ports, [[../zag-interaction/boundary.test.mjs|fixture boundary tests]], and targeted payload/lifecycle searches in [[../zag-interaction/browser.test.mjs|fixture browser tests]]. Targeted inspection of [[../../check-battery.ts|check-battery.ts]] shows generated test inputs and frozen events; it is not runtime ingress validation. No checker execution or new passing claim is reported.
