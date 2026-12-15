# Native country-field discovery

Status: proposal; source inspection only. No implementation or tests were run.

The smallest credible reusable addition is one native CUE component derived from Command, using the existing row renderer, bindings and machine lifecycle, with a small pure Jessie reducer only where the interaction policy needs it. There is no existing component that meets the complete contract unchanged. Start from the row-backed interaction model in `#Command`, not the component named `#Combobox`. Its form-based mutation path is reusable for partial application-row writes, subject to the separate screen-lifecycle caveat below.

## Existing candidates

| Candidate | Reusable behavior | Contract gap |
| --- | --- | --- |
| [[../../../components/picker.cue|Omnishell #Picker]] | Separate option `name` and `label`; instance key; declarative popover commands; machine-owned selection | Options are compile-time declarations; no search or independent active highlight; not a live country list |
| [[../../../../../apps/shadcnui/components/combobox.cue|Gallery #Combobox]] | Native input/datalist filtering and browser-owned suggestions | Its API explicitly makes the written value the label; fixed options; no exposed highlight/open state; selection commits through form change |
| [[../../../../../apps/shadcnui/components/command.cue|Gallery #Command]] | Separate `query`, `active`, `chosen`; live option rows; label filtering; named templates; projected neighbors; input retains focus through `aria-activedescendant` | Always expanded; no Escape dismissal; navigation/commit forms change interpreter screen lifecycle state; generated option IDs are raw row IDs, unsuitable for multiple instances without adaptation |

The gallery components are app-local examples, not exports from the Omnishell component package. Reusing their design does not mean a new consumer already has a supported `#Command` import.

## Proposed boundary

Own `query`, `activeCode` and `open` in a per-instance tab-local interaction row. Own committed `countryCode` in the surrounding form's existing draft/domain row. Display labels from live country rows whose IDs are stable codes; never derive a code by reverse-looking-up a displayed label. Keep generation status in its existing owner and patch only the country column on commit.

Interpret “arrows without writing” as no committed country/domain mutation. Existing native state machinery represents a changing highlight as a local row write. If absolutely no store writes are permitted on arrows, the existing row-backed model does not satisfy that requirement.

Preserve the input node outside the nested options region. Reuse `data-live`, interpolated `data-filter`, `data-order`, named `data-template`, `data-project`, and ARIA bindings. Prefix option DOM IDs with the field instance key; keep the stored code unprefixed. The options region can refresh independently of the input and its draft. Use the established projection vocabulary for neighbors where practical; do not introduce a second DOM reconciler.

The custom work is the field's interaction policy: opening on typing, filtering, clearing or reconciling stale highlights, separate commit and dismiss, label readout after commit, and a single commit path for keyboard and pointer selection. The reducer can use declared `data-reads` and `context.items`/`context.rows`; successful reducer patches do not take the ordinary form-submit/success path. Exact packaging of navigation through machine events versus reducer reads still needs a minimal executable prototype. This is not a claim that wiring `#Command` to a different table is sufficient.

Do not physically nest its forms inside the surrounding form. A true form-contained input also needs a demonstrated Enter ownership solution: the generic keydown reducer does not cancel native submit, and machine cancellation admits roving keys but not Enter. One constrained composition is an independently owned input with a hidden committed-code control associated with the business form; that must be validated against the actual generated markup. If keeping the editable input associated with the business form is mandatory, the inspected APIs do not establish a complete native solution under the no-runtime-change constraint.

## Requirement assessment

| Requirement | Evidence and remaining work |
| --- | --- |
| Labels displayed, stable codes committed | Existing Picker and Command demonstrate the separation. New field must patch the code only and render the associated label. |
| Type to filter | Command's `label=ilike.*{query}*` and separate query/options collections provide the existing mechanism. Country matching/ordering and query escaping remain the application's policy. |
| Arrows highlight only | Command already separates active and chosen. Its hidden move forms invoke ordinary submission and change interpreter screen lifecycle state. They write only the local active column, not the committed country or a surrounding durable status column. |
| Enter commits once | Command uses native submit once, but that path changes status. `data-key` explicitly rejects Enter. Custom non-form commit wiring needs a browser demonstration preventing implicit parent submit and duplicate handling; held-key repetition is not carried in the inspected event payload. |
| Escape dismisses without committing | Picker supplies native popover dismissal precedent; Command has no closed state. The new component must coordinate actual visibility and ARIA state, with no domain patch. No tested composition was found. |
| Tab and Shift+Tab navigate ordinarily | Neither belongs to `ROVING_KEYS`. Author no Tab transition or focus-restoration loop. Verify both directions in a browser. |
| Preserve generating status | The durable application row status and interpreter screen `data-state` are different owners. `wireForm` upsert/update uses only its named input values; Command move/pick forms name `id`, `active` and/or `chosen`, not a parent status. Therefore no inspected source proves selection overwrites a durable `status="generating"`; a country-only patch should preserve it. Separately, ordinary `wireForm` calls `setState("form-submit")`, then `setState("success")`, affecting interpreter screen lifecycle. If the surrounding UI derives generating presentation from that attribute, ordinary forms conflict; whether it does is unknown without the target form. Reducer patches avoid that success path; errors can still set screen error state. |
| Live updates preserve input focus/draft | Keyed rows and dirty/focused-input guards are existing mechanisms. Keep the input outside the option region and retain its parent key. Missing active options need explicit reconciliation; current Command only clears active on typed input, not every live removal. |
| Row removal cleans up | Renderer stops nested regions, disposes presentations, destroys hatches, and ends machine subscriptions/timers. Pure row-scoped composition can use this lifecycle. It does not automatically delete an independently persisted interaction row; that ownership policy needs an explicit decision. Late commits during removal need a race test. |

## Why the shortcuts fail

A datalist is the smallest markup, but its existing component cannot expose a stable code separately from entered text or the required interaction state. Picker supplies the label/code split but freezes the option set. Command supplies most of the interaction model, but its forms alter interpreter lifecycle even for arrow moves; that is only a status-isolation failure if the target UI uses that lifecycle as its generating indicator. Combining their names does not resolve these boundaries.

No new framework, custom rendering runtime, Zag, React or Lit is required for a prototype. A full native claim remains conditional on resolving Enter/form ownership and validating the custom interaction policy. If those cannot be met within the inspected vocabulary, report the limitation rather than silently changing runtime keyboard cancellation.

## Verification needed before acceptance

Run browser journeys that count domain patches: typing and arrows yield zero; one Enter selection yields one; Escape yields zero. Repeat with a generating parent and assert both its stored status and screen/form presentation status throughout. Check Tab/Shift+Tab before and after opening, multiple field instances, no matches, duplicate labels, reordered/removed active options, focus and draft during live updates, pointer selection, Enter repetition, and removal while an event is pending. Inspect ARIA ID references and expanded/active state. Existing test source is evidence of intended mechanisms, not a passing result for this proposal.

## Sources inspected

Paths below are exact repository paths; source sections were read rather than inferred from component names.

- Root `AGENTS.md`; `apps/shadcnui/AGENTS.md`.
- [[../../../docs/index.md|Omnishell docs entry point]], [[../../../docs/accessibility.md|Focus and ARIA]], [[../../../docs/screen-updates.md|Screen updates]], [[../../../docs/renderer-lifecycle.md|Renderer lifecycle]].
- [[../../../REFERENCE.md|Binding reference]]: behavior/form vocabulary; [[../../../GUIDE.md|Guide]]: reducer inputs and updates; [[../../../docs/machines.md|Machines]]: gestures and cancellation. Targeted search also inspected `docs/native-capabilities.md` focus-management references.
- [[../../../components/picker.cue|Picker]], [[../../../../../apps/shadcnui/components/combobox.cue|Combobox]], [[../../../../../apps/shadcnui/components/command.cue|Command]] in full. Targeted searches inspected `apps/shadcnui/components/gallery.cue` and `apps/golaberto/screens.cue` matching component references, not independent discovery submissions.
- [[../../../interpreter/screen.js|Interpreter]]: `guardEdits` and value binding (around 1657/1813); `ROVING_KEYS`/`wireKeys` (2484–2570); `wireForm` (2580–2755); reducer mutation/event delivery (2990–3210); machine key cancellation (3847–3858); nested-region retention and row release (4370–4435, 4625–4660); region stop and screen cleanup (around 4990–5034, 5195).
- [[../../../test/select-bind.test.ts|Select binding tests]] in full; [[../../../test/roving.test.ts|Roving tests]] Enter rejection case. Other test filenames were inventoried by targeted search only; they were not executed.

No files in `spikes/zag-interaction` or other discovery submissions were inspected.
