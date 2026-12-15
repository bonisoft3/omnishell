# Experimental semantic-output ingress

Status: reviewed experiment; no production adoption.

The fixture now sends `zag-select` through a terminal-owned emitter rather than a bubbling DOM event. The fixed `outputManifest` in [[fixture.js]] uses the existing object/string Shape vocabulary. [[../../interpreter/presentation-outputs.js]] reuses `rebuildDetail` from [[../../interpreter/hatch.js]] after copying own data descriptors, rejecting accessors and undeclared keys. The resulting detail is rebuilt and frozen. Row identity comes from the renderer and is absent from the admitted detail.

The terminal binds the output to the declared local Jessie handler. [[../../interpreter/screen.js]] skips attaching a DOM listener for that component output, so dispatching the event on either host or input does not reach that registered handler. Separate generic handlers authored on ancestors remain on the generic event path; this is not a document-wide event prohibition. The normal reducer/gesture/store path still executes admitted outputs. The adapter receives only the emitter as an extra trusted integration argument; authored metadata contains no callbacks or executable source.

This narrow seam supports zero or one declared presentation host per row. Ordinary rows have no producer; only hosts whose nearest `data-live` matches the row's nearest region belong to that row. Nested-region hosts are excluded, including before the parent row is attached. A row root may itself be the host. More than one owned host is an explicit bounded-spike refusal. It validates emission name, shape and consumer binding, and rejects superseded emitters and revokes the emitter before calling the presentation's existing disposal. Successful output admission is not domain acceptance: [[combobox.js]] still validates the code against its current admitted catalogue and rejects disabled entries before invoking the emitter. Schema validation alone deliberately does not know country/catalogue semantics.

Runtime cost is 74 new lines in `presentation-outputs.js`, plus 15 added / 1 removed lines in `screen.js`: 89 added, 1 removed overall. The fixture adapter now exports its existing selection check as `admittedSelection` for direct negative tests. No new keyboard handling, lifecycle scheduler, schema dialect, framework, generic callback API or generation/checker implementation was added.

## Validation

`npm test` builds the pinned bundle and runs the fixture tests; [[README]] records the current full-suite result and bundle measurement. [[output.test.mjs]] exercises wrong event names, missing/extra keys, wrong types, oversized strings, function fields, an accessor that must not run, forged row identity, immutable copied detail, retired/replacement emitters, wrong consumer binding, and invalid/disabled domain choices. [[browser.test.mjs]] adds direct DOM-event bypass attempts on host and descendant, bubbling and non-bubbling, while existing keyboard tests prove the admitted route still writes the selected code and preserves generating status.

An earlier full run reproduced the documented Shift+Tab/open-state timing failure. A green run does not close that gap; [[ISOLATED]] reproduces the vendor timing behavior without Omnishell. The label synchronization correction is documented separately in [[README]]. Component-only bundle measurements exclude this terminal ingress module.

## Limits

This is runtime ingress evidence, not custom-handler checker certification or a generated component registry. The shape manifest is fixture-owned generated-like data, passed explicitly in the screen options. Ordinary generic handler behavior outside these declared presentation outputs is unchanged.

Same-realm trusted JavaScript still has DOM authority. Rejecting unchecked DOM delivery and rebuilding data protects this declared handler ingress from accidental bypass/capability leakage; it does not isolate malicious host code or claim protection against proxy traps. Descriptor traversal is capped by declared field/array counts before descriptors are read; initial own-key enumeration can still allocate in proportion to the supplied object. There is no hostile whole-host CPU/memory guarantee. The application Jessie handler has no ambient DOM capability. Neither a manifest nor a synthetic component event proves a fresh human gesture, authorization or exactly-once execution. Domain policy still belongs to the adapter/application/store.

Revocation rejects new calls through a retired emitter. An output already admitted and queued before removal is not given transaction rollback or a new cancellation protocol by this experiment. The existing vendor-initialization failure cleanup gap is unchanged. No claim is made for arbitrary multiple component hosts, configuration mutation, template hot replacement, replay, delayed-admission duplicate commands or general extension safety.

All 9 focused `node --test output.test.mjs` tests pass. Attached and detached parent/child cases establish that an ordinary parent does not claim a nested producer, a parent with its own host can coexist with its child, revoking the parent leaves the child active, and two owned hosts still fail. A root-leaf case is also covered. Current WeakMap seat identity is the sole emitter-lifetime authority; replacement and revocation tests cover both paths.
