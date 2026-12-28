# Direct React Aria interaction owner

Status: qualified bounded prototype, not production adoption. The selected direction is a trusted React Aria component on the main thread, with Omnishell retaining its renderer and dataflow. [[interaction-inner-loop|The comparison]] records why remote authoring remains parked.

## Boundary exercised

Omnishell owns coherent row admissions, the outer DOM, row identity, semantic-output validation and component disposal. React Aria owns an exclusive inner subtree and local editing state with no durability above `tab`; the default lifetime is the mount. Typing, caret movement, highlight and popup changes do not write rows. Selecting an admitted enabled option emits one declared value through the existing Jessie handler path.

[One admission contract](https://github.com/worldsense/trash/blob/06d4fe368dfd14eb5d855d7d2eb4d83449ef739c/plugins/omnishell/spikes/react-aria-interaction/admission.md) serves both server and client. It uses the existing terminal shape validator to rebuild immutable bounded props, rejects duplicate/empty option keys and invalid selection membership, and classifies invalid input as `ProgramError`. These are fixture-owned declarations, not a new public component schema.

The existing trusted-host model remains relevant ([[../terminal#The markup boundary|terminal ownership]]). App authors selecting a vetted component is different from granting arbitrary authored React code ambient DOM authority. A production component catalogue still needs generation/checker integration; the prototype's `rowPresentation` hook is not that public contract.

## Current evidence

| Gate | Result and evidence |
| --- | --- |
| Local editing and semantic writes | Draft/caret preserved across options admission; external committed choice overrides without echo; typing/highlight produce no writes |
| Scoped effect retirement | [Isolated lifecycle candidate](https://github.com/worldsense/trash/blob/06d4fe368dfd14eb5d855d7d2eb4d83449ef739c/plugins/omnishell/spikes/react-aria-interaction/lifecycle/README.md) retires pending and already-published messages for A while B remains functional; shared announcer infrastructure stays tab-scoped |
| Pending close and effect replay | Candidate passes same-turn close, sampled rapid keys, actual unmount and development StrictMode setup/cleanup replay |
| SSR and early input | [SSR suite](https://github.com/worldsense/trash/blob/06d4fe368dfd14eb5d855d7d2eb4d83449ef739c/plugins/omnishell/spikes/react-aria-ssr/README.md) passes 11 checks with the candidate: accessible controls, exact-node/caret retention, early clearing/filtering/selection, newer admissions and deterministic refusal |
| ARIA and axe | [Reusable battery](https://github.com/worldsense/trash/blob/06d4fe368dfd14eb5d855d7d2eb4d83449ef739c/plugins/omnishell/spikes/react-aria-interaction/aria-validation.md) passes relationship checks and reports zero axe violations across SSR and hydrated states; non-text glyph contrast/name review remains explicit |
| Bounded input | Shared projector tests cover mutation isolation, malformed identifiers, choice membership/uniqueness, sparse/oversized arrays, label bounds and disabled-flag typing |

The upstream lifecycle changes are applied only in memory by the pinned test bundler. The unmodified library still fails its recorded lifecycle gate. No package installation or production renderer was patched. This is evidence for a small dependency correction, not proof that all React Aria components have equivalent lifetime behavior.

The initially reported early-Enter failure was narrowed to the test's End key scrolling the document and invoking close-on-scroll. [The trace and original failures](https://github.com/worldsense/trash/blob/06d4fe368dfd14eb5d855d7d2eb4d83449ef739c/plugins/omnishell/spikes/react-aria-ssr/causal/README.md) remain recorded; the ordinary next-character sequence passes. No custom keyboard reducer, blur/refocus workaround or fixed readiness sleep was introduced.

## SSR contract and cost

The server and browser use the same component, explicit locale and React identifier prefix. Hydration starts from the SSR capture, adopts any local input draft/focus through the official component state, then admits a newer coherent row. A newer row is not corruption. Invalid revision, capture or markup refuses readiness and releases subscriptions; `ProgramError` and the existing settle barrier supply that behavior.

Description, error-message and selected-value slots are explicit supported React Aria components, so all server `aria-describedby` targets exist before hydration. The browser's draft is transient interaction state, not part of the cached SSR unit.

The diagnostic browser currently regenerates expected HTML with the official server renderer before hydration. That establishes the tested mismatch boundary but adds substantial startup bytes and work. The full SSR fixture is approximately 278 kB gzip, including Omnishell and this verifier; it is not a production delivery budget or a measured runtime cost. A production handoff must remove or justify that duplicated rendering while retaining an explicit trusted-SSR/capture/release contract. A hash carried in the DOM is not an authenticity proof.

## What remains

Translate the lifecycle candidate into maintainable source patches with upstream-level tests; the current compiled-module replacement is a research harness. Keep the original failing cases so a dependency update can be qualified without guessing.

Choose the production hydration admission strategy and measure its startup/interaction cost. Then package the one component with release-scoped acquisition and declared inputs/outputs, reusing existing shape/port contracts rather than inventing a general React application escape.

Native IME, assistive technologies, broader browser coverage, HMR, complete global resource accounting and real-app transport remain outside this prototype. The ARIA battery can be reused across declared instances; it does not prove these behaviors or replace their tests. No speculative expansion to other widgets is needed before this component clears those gates.

## Confined authoring experiment

[Descriptor JSX](https://github.com/worldsense/trash/blob/06d4fe368dfd14eb5d855d7d2eb4d83449ef739c/plugins/omnishell/spikes/react-aria-interaction/authoring/README.md) now drives the client combobox through ordinary JSX compilation and SES-confined module execution. The application supplies approved composition and binding names; the trusted host receives immutable validated data. The contract is deliberately fixture-specific, and the SSR authoring path is not qualified. Pure inner-loop decisions need no DOM authority; separating the libraries’ existing effects behind scoped capabilities remains an investigation, not an implemented guarantee.

[Effect-boundary investigation](https://github.com/worldsense/trash/blob/06d4fe368dfd14eb5d855d7d2eb4d83449ef739c/plugins/omnishell/spikes/interaction-effect-boundary/README.md) finds reusable state and named machine implementations, but no complete off-the-shelf capability driver. The executable SES probe distinguishes pure selection/traversal from DOM-dependent navigation and scheduling.
