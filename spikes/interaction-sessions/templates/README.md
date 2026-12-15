# Templates over packaged behavior

Status: opt-in HTML option slots are implemented on this branch; not released. The Lit runtime remains a decision spike. The current contract is [[../../../../pronto/docs/interaction-components|the component guide]].

The baseline is [[../../../../pronto/docs/interaction-components|packaged interaction components]]: normal store admission, maintained projections, restricted machine JSON, pure selection leaves and generated tests. A presentation improvement should not require each app to rebuild those contracts. The existing [[../../lit-frontend/README|Lit]] and [[../../interaction-effect-boundary/stately/README|Stately]] experiments are complementary evidence, not a jointly qualified framework.

## Build-time template decoration

[[option.jessie|Authored template]] describes richer option interiors using the existing confined `html` helper. The generator evaluates it once with a symbolic label binding, reuses official Lit SSR, strips its comments, and emits ordinary Omnishell `data-text` markup. No Lit code, template evaluator, additional listeners or store is added to the app runtime.

This is a **build-time slot**, not a reactive Lit render function. `bindings.name` represents the package's label field. Transforming that token, hiding it, putting it in an attribute or producing interactive/non-phrasing content is refused. Runtime computed values belong in maintained projections or pure transforms, not arbitrary expressions over the generation token.

The package still owns option buttons, IDs, roles, ARIA, selectors, region bindings and machines. The generator changes only each option's interior and replaces the package's whole-button `data-text` with a label span. Three option templates across the combobox and two multiselect groups are customized; both machine declarations are byte-identical. This is a narrow decoration seam, not free rearrangement of a component's anatomy.

Evidence:

- [[generation-results.json|Generation record]]: input/template/output/config audit hashes (not a pinned-baseline gate), two unchanged machines, three rejected authoring mutations, zero additional runtime implementation.
- [[packaged-browser-results.json|Positive Chromium journeys]]: desktop and mobile keyboard commit, click on nested label/icon, retained combobox focus and derived ARIA.
- [[results/interleavings-results.json|Generated cases]]: all 32 executions pass, from 16 cases generated from the current component configuration across two viewports. These cover option removal/disabling before combobox commit and multiselect anchor removal before range selection.
- [[selection-1440.png|Desktop decoration]] and [[selection-390.png|Mobile decoration]]. This is not a fresh-author or blind visual-quality experiment.

The older hotel-lab conformance runner requires reset controls, telemetry and seed values absent from the current packaged hotel. Its stopped [[results/template-slots-conformance.json|three failed fixture checks]] are retained for transparency and are not counted as component regressions or passing coverage. The reusable mutation generator and the new positive journeys run against the actual current app. We did not rerun every Pronto gate or claim complete accessibility parity.

## Packaged HTML slot implementation

The normal `materializeInteractions` generator now accepts the optional
`templates.option.src` declaration. [[native-option.html|The authored HTML]]
uses `<slot name="label"></slot>` and requires no Jessie evaluator, Lit or
expression compiler. It compiles to the same ordinary live label span as the
Lit generation experiment. The package owns all surrounding controls.

[[native-generation-results.json|Generator evidence]] establishes repeatability,
two unchanged machine definitions and refusal of a symlink escaping the app.
[[native-results/interleavings-results.json|All 32 generated interaction executions]]
pass on the normally bundled app, as do the desktop/mobile positive journeys.
Focused CUE, namespace and HTML-contract tests pass. This is framework-level
validation on an isolated app copy, not a claim that every app gate or a new
fresh-author experiment has been run.

Reproduce this variant with `mise exec -- npm run prepare:native` from this
directory, then the same server/browser commands below. The earlier
`prepare:site` remains the Lit-generation comparison. Both commands replace
only this spike's ignored source/site output.

## Runtime Lit attributes

The existing approval helper now optionally permits bounded strings in whole `class` and `title` attribute values. The authored [[../../lit-frontend/attributes-view.jessie|template]] uses a normal conditional expression. It remains metered Jessie under SES; the app receives no Lit Parts, directives, DOM or effects. Default approval is unchanged. Buttons, ARIA, events, property/ref bindings, dynamic URLs and partial/multiple attribute interpolations remain refused.

[[lit-browser-results.json|Chromium evidence]] establishes that the confined template and official Lit SSR hydration preserve the span and update its derived class without mirror state. This is an isolated leaf; it is not a whole Omnishell browser integration qualification.

The same dynamic-attribute operation fails in the pinned LinkeDOM environment: attributes stay stale and a child receives the attribute value. [[../../lit-frontend/attributes.test.ts|The regression characterization]] observes that failure with actual Omnishell SSR/adoption and confirms the outer declared machine still runs. The seventeen-assertion Lit suite is green because it explicitly expects this counterexample, not because LinkeDOM attribute hydration works. A standalone direct-Lit probe also reproduced attribute binding failure without Omnishell, narrowing the failure to that DOM/library combination. No compatibility patch or production fallback was added.

Controls are a separate obstacle. The reused renderer policy deliberately permits prose, not controls. Supporting `aria-pressed=${...}` on a template-authored button would require an explicit control contract/policy and effect wiring. It cannot be obtained by allowing one more string interpolation. Package-owned controls already derive ARIA correctly and avoid that added policy.

## Reproduce

Install the exact dependency closures in this directory, `../../lit-frontend`, and the repository's `experiments/ui-authoring-interactions/evaluation` with `npm ci --ignore-scripts --workspaces=false`. Ensure the normal generated Mecha browser vendor exists as described in [[../tabster/README|the Tabster probe]].

From this directory:

```sh
npm run prepare:site
python3 -m http.server 4217 --bind 127.0.0.1 --directory site
```

The preparation command recreates only this spike's ignored `source/` and `site/`, copies the tracked packaged app, applies decoration and runs the normal Pronto browser bundler. It does not change the source app. It copies the current working-tree inputs; the recorded hashes identify a run and do not refuse later source changes. Reproduce historical evidence from this commit, not a modified checkout. In another terminal, run `npm run test:browser`. From `experiments/ui-authoring-interactions/evaluation`, run:

```sh
node interleavings.mjs ../../../apps/elsewhere-pronto-packaged/shell/shell.json http://127.0.0.1:4217 ../../../plugins/omnishell/spikes/interaction-sessions/templates/results
```

For Lit, from `../../lit-frontend`:

```sh
npm test
deno run -A --config deno.json --conditions=browser --no-check attributes-prepare.ts
deno bundle --config deno.json --platform browser attributes-browser.ts -o attributes.bundle.js
```

Then return here and run `npm run test:lit`; its temporary server and browser close automatically.

## Decision

Build-time decoration is the smallest demonstrated addition to packaged components. It preserves their machine-derived test generation and existing maintained dataflow. Its cost is explicit generation policy and a deliberately limited customization seam. It does not prove LLM discoverability or support for arbitrary component layouts.

Runtime Lit is a separate choice: more natural runtime expressions and an established template engine, but an additional DOM owner, hydration contract and approval policy. Its demonstrated safety subset is much smaller than full Lit. Resolving the LinkeDOM incompatibility would not by itself make controls or arbitrary templates supported.

Stately remains useful for reusing complex selection semantics or as an independent test oracle. A declared machine can delegate to it inside SES; that does not require reimplementing its behavior. The hook-based probe still needs the trusted React lifecycle host, and generated transition coverage would cover the declared delegation boundary rather than automatically enumerate hook internals. SES confinement does not turn hook internals into declared machine arrows; replacing the packaged model would require explicit behavioral coverage and an admission/lifecycle protocol. Neither option requires discarding the packaged statecharts or adopting a second application state authority.

## Behavioral defaults and selection binding

The normal component generator now uses existing `data-project` equalities and
native `hidden` bindings for popup and empty-message visibility. These flags live
only in the rendered view. No stylesheet, extra stored field, library or runtime
function is added. CSS must continue to respect native `[hidden]` semantics.

The [[../../../../pronto/docs/interaction-components#read-the-committed-selection|selection example]]
is inserted into the native preparation fixture verbatim. It follows the bound
selection through an ordinary nested query and uses normal `data-text` bindings.
After `npm run prepare:native` with the pinned tools available, serve `site/` on
port 4224 and run `node run-defaults.mjs` (or pass another origin). The runner
disables every author stylesheet before exercising visibility, keyboard/pointer
commits, clearing through store admission, Escape and synthetic composition events.
[[defaults-results.json|The result]] records these checks. Synthetic composition
is not an OS IME test. This fixture does not rewrite or repair either frozen
fresh-author app, and does not claim their missing acceptance gates have passed.

The same prepared artifact passes the two existing desktop/mobile selection journeys and [[defaults-interleavings/interleavings-results.json|32 generated mutation-interleaving cases]]. The normal generator remains idempotent and preserves both machine definitions.
