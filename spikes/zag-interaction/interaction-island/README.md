# A tab-local interaction inner loop

Status: bounded architecture experiment. The existing Zag machine is the local interaction loop; no second keyboard/state machine or production runtime was added. Local interaction has a hard durability ceiling of the tab and defaults to the shorter component-mount lifetime. The disposal and rapid-dismissal adoption gates remain open.

The kinetic analogy is useful because it makes ownership explicit. Omnishell admits data and owns lifetime; a child handles immediate local interaction and lifts declared semantic results. Removing any requirement to persist/replay draft, caret, focus, highlight, composition or popup state simplifies this boundary substantially. It does not by itself cancel asynchronous effects that escaped their owner.

## The repository precedent

[[../../../docs/kinetic|The kinetic host]] and [[../../../../pronto/docs/component-contracts#Dual planes and the kinetic contract|the dual-plane contract]] separate durable rows from a local engine. [[../../../../pronto/docs/cortex#Kinetic|The Cortex kinetic child]] receives admitted props and lifts milestones. The relevant code is:

- [[../../../interpreter/kinetic.js|`createKineticHost`]] requires `cancel` when `schedule` is injected, retains the scheduled handle, and cancels it in `stop`/`pause`. Its engine is pure; its host owns scheduling and commitment.
- [[../../../interpreter/kinetic-mount.js|`kineticChild`]] owns input listeners, touch tracking, sound, presenter and host teardown in `destroy`, separately from the engine.
- [[../../../interpreter/kinetic-milestones.js|Milestone lifting]] promotes confirmed semantic events instead of writing a row on every simulation frame.

An interaction island can reuse that lifetime and semantic-output pattern. Text editing remains event-driven on the browser main thread: native editing, composition, caret and accessibility focus have browser-owned sequencing. A fixed-step simulation, rollback history and pure-engine serialization are unnecessary for the requested tab-local state. Zag's DOM-capable service is not a pure kinetic engine, and this experiment makes no replay or determinism claim for focus/IME.

## Concrete ownership contract

The existing [[../combobox.js|trusted adapter]] already supplies the shape through `rowPresentation.create(rowNode, table, emit)`, `admit(row)` and `dispose()`. The experiment tests this boundary directly, rather than adding a wrapper with a second source of widget state.

| Owner | State/effects it owns | Boundary |
| --- | --- | --- |
| Omnishell | Admitted catalogue, committed code, durable form/job status, row identity and mount lifetime | Creates/adopts the input, admits coherent rows, revokes output and disposes the controller |
| Trusted interaction island | Draft, caret/selection range, highlight, popup state, interaction focus and composition handling | Uses the existing Zag machine/official connected props; local changes do not patch rows |
| Declared output ingress | Validated selection payload and renderer-owned identity | Only semantic selection enters the Jessie handler; the handler patches `choice` |
| Browser | Actual native editing/composition and document focus order | Island must cooperate with native Tab, not trap or reconstruct document navigation |
| Island's asynchronous effect owner | Queued transitions, requested focus frames, listeners and announcer lifetime | Disposal must cancel/fence pending work, not merely refuse future writes |

The last row is currently incomplete in pinned Zag 1.49.0. A DOM subtree is not a capability boundary: focus is document-wide, Zag installs document listeners, and queued work can recreate live regions after disposal. Revoking the semantic emitter does not revoke vendor DOM authority. A portal, if introduced, would have to belong to the same lifecycle; this fixture uses local announcer nodes and does not qualify portal teardown.

### Tab is a ceiling, mount lifetime is the default

A live mount retains its draft across unrelated admissions. Disposal ends that local state. Recreating a component or reloading this fixture starts fresh local interaction. The tab ceiling does not imply preserving focus or draft across navigation, keeping hidden instances alive, or writing interaction state to local/session storage. If later product behavior needs draft continuity within a tab, it must explicitly name that owner and restoration policy. No such continuity is introduced here.

A committed selection may be lifted into the application's ordinary row model; that semantic result is distinct from persisting keystrokes, focus or popup state. The local state itself never needs durability above tab.

### Admission policy stays explicit

Options-only admission preserves input identity, focused draft and caret. Highlight changes and typing emit no semantic write. A changed externally admitted committed choice deliberately replaces the draft with its selected label, without echoing a command. A selected label updated while editing is reconciled after dismissal through the existing guarded official `syncSelectedItems()` call. These are existing adapter policies, not a new inner-loop reducer. Removing the committed code from the admitted catalogue still fails validation; there is no silent clearing policy.

## Executable experiment

Run from the parent spike directory:

```sh
node build.mjs
node interaction-island/run.mjs
npm run test:disposal
```

The last command is intentionally still a failing qualification gate. [[run.mjs|The new harness]] serves the actual fixture SSR, interpreter, Jessie handler and SES. It fulfils the browser bundle request with one of two in-memory builds:

- **Baseline:** unchanged installed Zag 1.49.0 and existing adapter.
- **Isolated owned lifetime:** the previously checked [[../vendor-lifetime-boundary/patch.mjs|vanilla tracker-identity fence]] and [[../vendor-focus-patch/patch.mjs|owned initial-focus candidate]], applied only while bundling. The loader verifies exact pinned sources and that two modules are patched.

[[browser.js|The test entry]] imports the existing bootstrap and the real `createKineticHost`; its only addition is a callable kinetic-ownership probe. [[results.json|Recorded results]] preserve both variants. No production adapter, keyboard handler, installed package, dependency pin or default gate changed.

### Local interaction and semantic lift

Both builds asserted these outcomes:

1. Type `Cir`, set selection range `[1,2]`, and admit an updated option label. The same input stays focused with draft `Cir` and caret `[1,2]`; committed choice stays empty, job stays `generating`, and writes remain zero.
2. ArrowDown highlights Cirrus. A **synthetic** composing Enter (`KeyboardEvent.isComposing=true`, dispatched through Playwright) makes zero writes. This checks the connector guard only; native IME, composition windows and real OS input methods remain unqualified.
3. Ordinary Enter commits `cirrus` exactly once and leaves `generating` unchanged.
4. While editing another draft, external admission of `boreal` displays `Boreal` without increasing the write count.
5. Reloading after an unfinished draft starts with the fixture's empty local draft. This checks the implemented mount/reload policy, not all browser restoration behavior or a general tab-storage guarantee.

The real kinetic-host control uses an injected schedule/cancel queue. Two simulation ticks produce one lifted checkpoint at frame 2. Before stop there is one queued callback. Stop cancels handle 3; even manually invoking the captured cancelled callback afterward does not advance, lift again or rearm the loop. This demonstrates the inspected scheduling contract in this test; it is not an exhaustive kinetic lifecycle proof and does not test kinetic stop/start stale callbacks.

### Disposal and rapid Tab remain separate

| Outcome | Baseline | Isolated owned lifetime |
| --- | --- | --- |
| Immediate screen stop after input | Zero subscriptions, writes and announcers immediately | Same |
| Two frames after stop | Old input reclaims focus; two announcers recreated | Focus stays `before`; zero announcers |
| Fast Tab, popup closes and ordinary next focus remains | 12/12 | 12/12 |
| Fast Shift+Tab, popup closes and ordinary previous focus remains | 12/12 | 11/12 |

The remaining patched Shift+Tab failure left focus on `before` but the popup open. All key samples made zero semantic writes. Timing counts are observations, not comparative reliability estimates: previous isolated runs reproduce baseline key failures, although this run did not. The harness waits only for the expanded attribute before pressing Tab/Shift+Tab; two frames afterward are observation, not a readiness workaround. The ordinary native navigation behavior must remain a separate gate.

`npm run test:disposal` was rerun after this experiment and exited **255** on the unchanged assertion: two recreated announcers and reclaimed input focus instead of zero announcers and focus on `before`. The isolated candidate's sampled disposal success is not reported as a baseline pass. Completing the research runner means its assertions succeeded and outcomes were recorded; recorded `passes:false` lifecycle/navigation samples are not hidden.

## Architecture implication and smallest next step

A trusted, tab-local interaction island is a coherent direction, and the current Zag machine already supplies its event-driven inner loop. The additional permission to keep all transient interaction local removes the need for durable draft columns, per-keystroke reduces, snapshot protocols or another widget machine. No new outer scheduler is needed simply to own draft/highlight/open state.

The minimal unresolved work is effect ownership and dismissal ordering. The existing tracker identity can fence queued jobs; existing `AnimationFrame` cancellation can own a requested focus frame. The in-memory combination demonstrates those two corrections inside the real island. However, an outside-focus listener installed too late can still miss Tab, so these corrections are not sufficient for adoption. A complete upstream change must preserve framework mounting/reparenting, cancelable outside callbacks, native focus order and composition behavior while giving the owner cancellation authority over every scheduled effect. Wrapping Zag in `createKineticHost`, delaying keys to a tick, or adding a blur/keyboard reducer would not supply missing handles and would duplicate widget behavior. None was added.

The boundary therefore needs clearer ownership, not a larger durability model. The explicit contract and tests can be retained now; production use remains blocked on honest disposal and fast-dismissal qualification, plus the existing native-IME, accessibility and full listener-accounting limits.
