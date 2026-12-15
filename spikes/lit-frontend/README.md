# Standalone Lit templates under Omnishell ownership

The subsequent [[../authoring-comparison/README|paired authoring exercise]] found
both native Omnishell and restricted Lit correct on first submission; Lit reduced
presentation fragmentation but did not demonstrate better LLM correctness.

Status: safety-first comparison spike, not production integration. This branch
starts at the [[../solid-frontend/SLOT|Solid leaf experiment]] and retains its
small trusted row-attachment seam. No deployment or application migration occurs.

**Result:** ordinary template functions can remain caged, with Lit rendering and
hydration trusted outside the cage. Official Lit SSR/hydrate preserves a richer
static subtree and a conditional child without a custom hydration walker.
Omnishell still owns keyed rows, nested queries, commands and admission timing.
The useful safety boundary comes from the experiment's restricted helper policy,
**not from Lit being intrinsically safe for arbitrary templates**.

## Reproduce

```sh
cd plugins/omnishell/spikes/lit-frontend
npm ci --ignore-scripts --workspaces=false
npm test
```

Use the repository's Deno 2.9.7 on PATH. Exact pins are lit-html 3.3.3,
@lit-labs/ssr 4.1.0 and @lit-labs/ssr-client 1.1.8, with the npm dependency closure
in `package-lock.json`. Deno uses the installed node_modules and browser export
conditions. Tests provide LinkeDOM globals before importing the browser runtime.
No LitElement instance, directive, custom element or autonomous subscription is
used; the official SSR package has its own transitive component dependencies.

Seventeen focused assertions pass, including two expected LinkeDOM failure observations; see [[../interaction-sessions/templates/README|the template-driving comparison]]. This does not mean attribute hydration is qualified in LinkeDOM. Fourteen of these are the original focused tests. Existing M-SSR and served-adoption regressions also pass:
7 tests, 24 steps. No broader integration stack was started. After editing `view.jessie`, run
`npm run generate` to update `approval.json`; tests independently regenerate and
compare the checked artifact rather than silently refreshing it.

## Authoring and authority

`view.jessie` is an ordinary function with tagged template literals:

```js
({ row, html }) => html`<div class="lit-card"><strong>${row.name.toUpperCase()}</strong><span>${row.goals * 2} goals</span>${row.goals > 1 ? html`<em>Leader</em>` : ''}</div>`
```

There is no expression compiler. The fixture passes existing `jessieFacts` and
`evaluateRole(source, 'renderer')`. The boundary itself executes source only
after instrumentation by the existing `instrument`/`fuelMeter`, through actual
`evaluateCaged`, and requires its result to be a function. It does not first run
unmetered source to inspect its completion: a regression test exhausts fuel even
for an infinite top-level loop. The role-evaluation check runs separately on the
known fixture in the tests. The helper is a function argument, not a newly allowed ambient
endowment. The compartment gets neither Lit's render/hydrate functions nor DOM,
store, timers, events or asynchronous capabilities.

`view.jessie` is the single authored source. `generate.ts` writes `approval.json`
from it; no manually duplicated approval literals remain. The generated manifest
contains the source SHA-256, approved static segments and per-interpolation
nested-template permissions. Runtime rejects a manifest paired with different
source bytes. The manifest is a **trusted build artifact**: the digest checks
pairing, not authenticity, and this API must never accept an attacker-supplied
manifest as proof of approval.

`approval.ts` reuses pinned Acorn/acorn-walk to locate `html` tagged-template
static segments. It does not evaluate or rewrite expressions, resolve their
semantics, infer dependencies, or compile JavaScript. Other tag spellings and
invalid cooked escapes are rejected. Each candidate is then validated:

1. Substitute reserved inert text markers for the interpolations and parse with
   parse5. Reject parser errors, comments, non-HTML namespaces and any scaffold
   whose canonical HTML serialization differs from the original. This is
   deliberately strict: unclosed tags, parser repair, duplicate attributes and
   table foster parenting do not become implicit authoring features.
2. Every marker must occur exactly once as a text child. Except for explicitly approved whole-value `class`/`title` attributes, attribute values/names,
   element/ref positions, tag names, comments and raw executable contexts are
   unsupported. The original source may not contain the reserved marker prefix.
3. Feed the parsed descriptions to the **existing `buildNodes` renderer policy**,
   then parse its output and require the entire tree, text and attributes to be
   unchanged. Successful building alone is insufficient: that policy can drop
   unsafe URLs, normalize attributes or add `rel` protection. Tests specifically
   reject `javascript:` hrefs and `target="_blank"` missing its required `rel`.
4. Permit nested opaque templates only at the root or below an ancestry consisting
   entirely of divs. All other text positions accept bounded primitives only.
   This rejects a nested block template inside a span rather than introducing a
   general HTML content-model/type system. The default policy still rejects all dynamic attributes. The opt-in experiment permits whole-value `class` and `title` interpolations with bounded string values; controls and ARIA remain refused. Static attributes must survive the existing renderer policy unchanged.

This is a restricted build validator around existing parsers and renderer policy,
not a broad sanitizer. Canonical spelling and context restrictions reject some
safe HTML intentionally. Template expressions continue through the existing
Jessie checks and SES; approval of their static markup is not approval of arbitrary
JavaScript behavior.

The approved helper rebuilds canonical trusted template strings and accepts only
bounded strings, finite numbers and opaque tokens previously minted by that
helper. Tokens are frozen empty objects with null prototypes; a private WeakMap
holds the corresponding real Lit TemplateResult. App code never receives that
result, a DOM node, a Part, a directive or a renderer handle. Only the trusted
adapter unwraps the result and hands it to official Lit APIs.

Negative tests reject forged TemplateResults, directive-shaped objects, functions,
DOM-like objects, promises, `.innerHTML`, `@click`, element/ref-like bindings,
script/image templates and ambient document/fetch access. Rows are projected to
two bounded scalar fields and frozen; mutation fails. Hostile row text remains
escaped text. Rejection is from the narrow helper/approval policy; unrestricted
Lit supports powerful property bindings, events and directives and must not be
exposed as this helper.

An infinite source loop exhausts the actual existing fuel meter. This is reuse of
the **test/battery instrumentation**, not a newly installed production runtime
policy. Function/loop steps are metered; Lit internals, native operations such as
large string allocation, and DOM work are not. Static scanning, the finite
negative cases and SES do not constitute a general purity, termination, memory
bound or capability-security proof. The output is a token contract, not the
existing `renderInto` prose-description contract; that allowlist remains intact.

## Rendering and hydration

The trusted adapter uses public APIs only:

- SSR: `render` and `collectResultSync` produce Lit's normal HTML/markers.
- Initial browser adoption: `hydrate` uses the same projected snapshot carried
  beside that SSR output, then `render` applies the currently admitted snapshot.
- Updates: the whole template function is reevaluated and `render` updates its
  Parts. No signal graph or independent scheduler observes the store.
- Disposal: `RootPart.setConnected(false)` and an attachment liveness guard;
  Omnishell retains/removes the surrounding row DOM.

Snapshots are URI-encoded in a leaf attribute so Omnishell's placeholder binding
cannot reinterpret JSON containing braces. This is data carriage, not an
integrity or coherence certificate. Existing authorization/cache rules still
apply. Only the two presentation fields are carried, not the whole row.

Two narrow interpreter requirements were necessary beyond the inherited seam:
registered `rowPresentation.owns(node)` leaves retain their SSR comments, and
`adoptTree` stops descending into their presentation children. The wrapper's
identity/attributes are still handled by Omnishell. Unrelated author comments and
comments inside an unregistered marker remain stripped. A marker alone does not
create an exemption: a trusted supplied owner must recognize it. There is no
custom Lit hydration walker, DOM diff or weakened prose-renderer allowlist.

Official hydration requires matching SSR state. A wrong template digest throws
without custom recovery. **Wrong carried data is not necessarily rejected:** a
negative control carries zero goals over HTML rendered with two and retains the
stale numeric text, even while the conditional child changes. Official hydrate
is not a verifier that the data matches the HTML. The positive path carries the
original snapshot explicitly; no fallback or invented certification hides this
requirement.

## Integration evidence and cost

Actual `renderDocument`/`interpretScreen` tests exercise three simultaneous row
attachments sharing one template boundary. They preserve the served strong
**element and actual text node**, independently admit a spotlight update while
player reads are held, reorder existing keyed player nodes, preserve a nested
goal node without another goal read, keep the original unsent draft input, and
route one click through the existing statechart/store write path. Deleting one
row disposes its attachment while others update; query completion after screen
stop does not commit. Browser/SSR initialization failures reject and dispose all
attachments created by concurrent top-level hydration.

Lit reevaluates the template once per admitted row hook. The test counts **two
full template evaluations for an unattributed player wake affecting a two-row
list**, including its unchanged row. First hydration additionally evaluates the
carried SSR snapshot. Official Parts avoid unnecessary DOM changes, but this is
not Solid-style incremental expression evaluation. Omnishell's existing dirty-row
selection can reduce which hooks run; no additional invalidation walker was built.

The boundary is 58 lines and the adapter 46, including test-visible lifecycle
records. Automatic approval adds a 72-line build validator, a four-line digest
helper and a three-line CLI: 183 implementation lines total, 84 more than the
manual-approval round. The Solid experiment's host was 122 lines plus compiler
and bundle glue, with different capabilities. These counts do not establish a
production complexity win. The validator is still custom, security-sensitive
integration code even though parsing and renderer policy are reused. Snapshot
carriage and restricted interpolation contexts remain explicit custom policy. Reads,
limits, durability, ownership and writes remain explicit Omnishell metadata;
Lit does not derive the query plan or replace IVM.

No browser timing/Lighthouse gain, real browser focus/selection behavior, transport
coalescing, native target, streamed failure, pause/remount or HMR qualification is
claimed. Existing HMR/morph operations can change a target before opaque adoption;
passing ownership through `adoptTree` does not prove attachment rebinding. The
active Lit template/part lifecycle across such changes remains untested. The
records retained by this test adapter are for inspection, not a production
retention policy.

## Assessment

For this safety-first direction, Lit is a more direct fit than importing a second
reactive runtime: app code computes a constrained template value, and trusted
rendering runs only when Omnishell calls it. It also supplies official SSR
hydration for richer markup. That is a useful positive result, not a reason to
relax Jessie or claim the framework finished. Manual approval duplication has now been removed without an expression compiler.
The resulting 72-line validator is bounded enough to review, but is still policy
code requiring adversarial review and production integration before adoption.
Broadening to arbitrary Lit contexts would discard the narrow safety contract
demonstrated here.

Sources: [standalone template hydration](https://lit.dev/docs/ssr/client-usage/),
[SSR server usage](https://lit.dev/docs/ssr/server-usage/).
