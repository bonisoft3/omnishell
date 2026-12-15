# Solid JSX as an Omnishell authoring frontend

Status: bounded positive spike for **generation-only JSX composition**, not a
proposal to adopt Solid's browser renderer. No production integration.

[[REACTIVE|The reactive-expression follow-up]] uses the unchanged compiler/runtime
with ordinary expressions, opaque host handles and the actual SES boundary; it
also records the renderer-ownership and SSR-adoption limits.
[[SLOT|The integrated leaf spike]] exercises actual interpreter lifecycle hooks
without moving keyed rows, nested subscriptions or commands into Solid.

The useful boundary is JSX → existing Omnishell HTML → existing metadata
projection and renderer. Solid's compiler and universal custom host execute only
at generation. The browser receives no Solid code, signals, subscriptions or list
reconciler. [[../../docs/renderer-lifecycle]] and [[../../docs/screen-updates]]
remain the execution contracts; [[../../../pronto/PHILOSOPHY]] remains the reason
for keeping dataflow, state and effects explicit.

## What ran

`players.jsx` composes `Players`, `Player` and `Goals` through actual Solid 2
compiler output. A component prop supplies the goal ordering at generation;
`JSON.stringify` supplies a declared chart. The generated screen contains a
41-row player query, per-player/game goal regions capped at 40, and a selection
chart whose click changes the selection row's `state` column.

The current packages are `@solidjs/babel-plugin` 2.0.3,
`@solidjs/universal` 2.0.4 and `solid-js` 2.0.4. The older package spelling
`babel-preset-solid` is not this experiment. Babel 7.29.16 satisfies the compiler's
JSX-syntax dependency's peer range; the lockfile pins the dependency closure.
The native Oxc compiler is not tested.

```sh
cd plugins/omnishell/spikes/solid-frontend
npm ci --ignore-scripts --workspaces=false
npm test
npm run test:runtime
```

Node >=22.12.0 and the repository's Deno 2.9.7 are prerequisites. `npm test`
regenerates ignored `players.compiled.mjs` and `players.html`, then runs three
compiler/control tests. The Deno command runs two integration tests against the
actual interpreter and document renderer, using a small controlled store.

| Observation | Evidence |
| --- | --- |
| Component boundaries disappear into current markup | Compiler test inspects nested templates, filters, binding and chart; repeated generation is identical. |
| SSR adoption keeps node identity | Actual `renderDocument` output is reparsed and passed to `interpretScreen`; player, heading and nested goal nodes remain the same objects. |
| A pending query does not leak new text | Held player query leaves old text until it resolves, then the existing renderer updates the same heading. |
| Only Omnishell owns live keyed rows | Updating and removing a row runs the shipped interpreter; no Solid code is imported in the runtime test or emitted HTML. |
| Chart events and disposal survive | One click produces one store write; removal works; stopping both renderers releases all subscriptions. |
| Existing dependency extraction works | Unchanged `projectScreen` reads the 41/40 caps and goal's parent-list dependency; existing chart analysis sees its state output. |
| Direct universal rendering is not our hydration | A control mounts an article beside an SSR article: two nodes, not adoption. |

The held-query test is a narrow settlement test, not an exhaustive proof of every
admission/history race. Real TanStack/d2ts, Electric, HTTP coalescing, authorization,
reconnect, streaming and browser performance are **not** exercised here. Existing
metadata extraction is verified; preservation of production coalescing is an
architectural expectation from emitting the same contracts, not a measured
request-count claim. No new scheduling or coherence guarantees are introduced.

## Authoring benefit and cost

This supports familiar JSX tags, functions as reusable components, component
props and build-time JS expressions. It avoids writing large HTML strings inside
CUE or manually escaping a chart's JSON attribute. A real integration could
replace those app template-construction sections and keep CUE for schema and
validation. This spike changes no app and removes **no existing implementation**.

Authors still write Omnishell bindings and regions:

```jsx
<h2 data-text="{name}" />
<ul data-live="goal" data-filter="player_id=eq.{id}&limit=40">
  <template data-item><li data-text="{minute}" /></template>
</ul>
```

`{name}` here is a string interpreted by Omnishell, not JSX reading a live JS
variable. Ordinary `{player.name}`, `<For>`, `<Show>`, signal setters, callback
event handlers and Solid suspense/lifecycle semantics are **not** adopted for
runtime behavior. Static component props/expressions run during generation only.
Reads remain `data-live`/filter metadata; this specimen's writes are the chart's
explicit table/field/transitions. General Jessie handlers/output contracts are
not reimplemented or inferred. TypeScript syntax/types and editor integration
are not implemented; the specimen is JSX, not a TSX toolchain.

The adapter is a small build host and compiler invocation, not a new runtime IR.
Its import/event checks prevent obvious accidental alternate runtime ownership;
they do not validate a safe JavaScript subset. Generation is trusted code, not
Jessie confinement: side effects, globals and nontermination are not proved
absent. No symbolic evaluator or general dependency analyzer exists here.

## Why stop at generation

The universal host protocol creates/inserts/removes nodes and handles properties.
It does not carry our query limits, durability, read settlement, region ownership,
statechart semantics or document-cache admission. Its ordinary `render` creates a
reactive root and inserts output; it is not an Omnishell SSR adoption API. A
browser-level adapter would need to solve those boundaries and reconcile Solid's
reactive/list ownership with ours. The direct-render control demonstrates the
first incompatibility; it does not prove a deeper adapter impossible.

For this restricted frontend the Solid compiler is reusable but not essential:
a JSX-to-template compiler could likely offer similar authoring with less build
machinery. We have not implemented or benchmarked that alternative. Solid adds
familiar syntax and established lowering, not its usual runtime benefits. Whether
that materially improves LLM authoring needs a real screen-authoring comparison;
it cannot be inferred from these tests.

Recommended next decision: compare one representative screen authored this way
with the current CUE/HTML version, including errors a model makes and the generated
markup checks. Do not adopt a second browser reactive runtime on the strength of
this positive, deliberately narrower result.

Sources: [Solid 2 compiler](https://github.com/solidjs/solid/tree/main/packages/babel-plugin),
[universal runtime](https://github.com/solidjs/solid/tree/main/packages/universal).
Exact installed sources and API types are pinned by `package-lock.json`.
