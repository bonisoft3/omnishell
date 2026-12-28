# Tab-local interaction owners

Status: comparative experiments; no new production authoring surface adopted. The [inner-loop contract](https://github.com/worldsense/trash/blob/06d4fe368dfd14eb5d855d7d2eb4d83449ef739c/plugins/omnishell/spikes/zag-interaction/interaction-island/README.md) gives transient interaction a durability ceiling of `tab`, normally the shorter component-mount lifetime. Omnishell retains coherent admitted data, screen rendering, row identity and declared semantic writes. The interaction owner handles immediate browser behavior and must retire its effects when its lifetime ends.

The selected follow-up is [[react-aria-adoption|direct React Aria]], with remote authoring parked. The comparison below describes the original unmodified candidates; the follow-up records the scoped dependency candidate, SSR handoff and additional validation.

The analogy with [[../kinetic|the kinetic host]] is ownership and semantic lifting, not a fixed-rate clock. Native text editing and focus are event-driven, not pure replayable simulation state. A second scheduler or custom keyboard machine does not supply missing cancellation handles.

## What the comparisons establish

| Candidate | Evidence for the boundary | Remaining qualification failure |
| --- | --- | --- |
| [Official Zag React adapter](https://github.com/worldsense/trash/blob/06d4fe368dfd14eb5d855d7d2eb4d83449ef739c/plugins/omnishell/spikes/zag-react/README.md) | Actual Omnishell SSR/interpreter/SES fixture; local draft/caret, one semantic write, external admission without echo; tested real unmount and delayed-announcement observations clean | Same-task focus departure is undone; intermittent rapid Tab dismissal still fails |
| [React Aria Components](https://github.com/worldsense/trash/blob/06d4fe368dfd14eb5d855d7d2eb4d83449ef739c/plugins/omnishell/spikes/react-aria-interaction/README.md) | Same real-screen/SES boundary; local draft/caret and semantic outputs; sampled rapid Tab/Shift+Tab cases pass | Same-task focus departure leaves popup open; shared announcer can publish after unmount |
| [Remote React authoring](https://github.com/worldsense/trash/blob/06d4fe368dfd14eb5d855d7d2eb4d83449ef739c/plugins/omnishell/spikes/remote-dom-interaction/README.md) | Ordinary React in a worker describes approved host components; trusted host keeps editing local; declared outputs, component policy and explicit termination tested | Not a combobox or Omnishell SSR/SES qualification; an upstream batching return-value defect needs explicit compatibility composition; complete hostile-code confinement is unproven |

The Zag and React Aria qualification commands intentionally fail. The Remote DOM browser suite passes its narrower cases; its separate unmodified batching assertion fails. Passing observations are not substitutes for those gates. Exact pins, costs, observed counts, commands and limitations live in each report rather than being duplicated here.

Official Zag React is a concrete improvement over the vanilla integration for tested disposal. Its queued delivery checks the stopped state; unmount removes the owned input, and a recreated row gets a new identity. That does not prove the shared focus callback was cancelled: removing its target can merely make it ineffective. The focus race remains relevant while the component is mounted.

React Aria's shared announcer also distinguishes tab lifetime from mount lifetime. Keeping a shared empty announcer is not inherently wrong under a tab ceiling. Publishing an obsolete component's queued message is a different question. A useful contract could keep the shared service while revoking each component's pending announcements. Destroying the singleton whenever one widget unmounts would interfere with other widgets and was not attempted.

## Authoring and authority are separate choices

React becomes a candidate for composing approved interaction components without replacing the screen renderer. The same-realm component implementation remains trusted and DOM-capable, including effects outside its subtree. Shadow DOM can encapsulate structure/styles, but does not revoke that authority.

The Remote DOM experiment separates application authoring from trusted browser effects using existing transport and React adapters. A worker describes a finite component vocabulary; a trusted host owns synchronous editing/focus. Remote callbacks carry semantic results, not every key. Host validation controls accepted values and row identity, but cannot establish that a worker-provided command came from a human gesture. This is not permission to accept arbitrary HTML, component code or forwarded DOM methods.

The cost is an additional runtime/receiver boundary, and the tested worker is still same-origin with storage APIs. Neither the worker nor a component allowlist alone establishes the complete confinement expected of Jessie. The experiment demonstrates a possible familiar composition surface, not an equivalent safety claim.

## Unresolved before adoption

The immediate task for Zag is shared focus/dismissal ordering with retained effect ownership, not another outer loop. For React Aria it includes per-owner retirement of delayed announcements. Both require native IME, accessibility and multiple-widget lifetime tests beyond synthetic-event guards.

Both original direct React comparisons render an empty inner host in SSR and use `createRoot` later. The subsequent [React Aria SSR experiment](https://github.com/worldsense/trash/blob/06d4fe368dfd14eb5d855d7d2eb4d83449ef739c/plugins/omnishell/spikes/react-aria-ssr/README.md) separately exercises inner-control hydration and pre-enhancement typing. Its diagnostic verification cost and remaining production gates stay explicit; the original client-mount results alone do not establish that handoff.

Keep the comparison fixtures as gates. Prefer a focused upstream ownership correction over accumulating local blur handlers, keyboard reducers, fixed sleeps or frame delays. Remote authoring can be evaluated independently, once its isolation cost is justified and the trusted host widget itself satisfies the lifecycle contract.
