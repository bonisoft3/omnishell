# Native and restricted-Lit authoring comparison

Status: completed bounded paired exercise. Both authors succeeded; no evidence
of improved LLM correctness from adopting Lit. No app migration or deployment.

Two independent agents received the same [[BRIEF]], repository instructions and
acceptance interface, with native Omnishell or restricted Lit assigned. Neither
inspected the other submission. The shared harness was written before reviewing
their source. They could self-test; first submissions were frozen after their
ready notices and independently checked by the parent. No parent-feedback repair
round was needed. Both made one local app adjustment to disable exit animation
for immediate-removal assertions.

This is one small synthetic player screen using realistic region contracts and
the actual document/interpreter paths. It is not a full Golaberto migration, a
randomized benchmark, an accessibility audit or a browser performance test.
Both authors had good local documentation and closely related executable examples.
The task is particularly close to the preceding Lit specimen. This limits any
generalization about unfamiliar screens or model training-data advantages.

## Result

| Observation | Native Omnishell | Restricted Lit |
| --- | --- | --- |
| First submitted shared acceptance | Pass | Pass |
| Parent-feedback correction rounds | 0 | 0 |
| Local app correction | Disable exit motion | Disable exit motion |
| Unsupported syntax attempted, author report | None | None |
| App source organization | HTML plus three pure renderer functions | HTML plus one template function |
| App source files / bytes | 4 / 1,385 | 2 / 1,054 |
| App source non-whitespace characters | 1,173 | 993 |
| Submission glue bytes | 511 | 784 |
| Per-submission generation glue bytes | 0 | 286 |
| Generated approval bytes | 0 | 523 |
| SSR heading element and text adopted | Yes | Yes |
| Changed name retains element / text node | Yes / no | Yes / yes |
| Store read sequence | Identical | Identical |

Source metrics exclude tests, notes, generated approval and shared framework
code. Formatting differs and the native version supplies an extra input label,
so byte differences are descriptive, not a complexity score. Including submission
and generation glue gives 1,896 handwritten bytes for native versus 2,124 for Lit,
before counting either framework. Lit's prototype machinery is not free merely
because the template is shorter. First-ready times were nine seconds apart, but
the native start was not recorded; there is no defensible speed ranking.

Both variants pass actual SSR, browser adoption, uppercase names, 0/1/2 plural
counts, conditional badges, row-specific links, held-query behavior, keyed reorder
and deletion, retained draft/goal nodes, no extra goal reads on parent presentation
changes, one declared statechart write, hostile-string escaping and disposal.
The shared test records presentation node identity separately from acceptance.
It uses LinkeDOM; real browser selection/focus and network behavior are not tested.

The Lit author kept links, inputs, nested regions and actions in native HTML,
correctly respecting the restricted template boundary. Lit consolidated the three
presentation expressions into one familiar template; it did not replace the
Omnishell authoring model for dataflow and commands. Native's small pure functions
were also straightforward to author correctly. The text-node retention difference
is a renderer observation, not evidence of improved LLM effectiveness.

## Reproduction and records

Use Deno 2.9.7. From this directory:

```sh
cd ../lit-frontend
npm ci --ignore-scripts --workspaces=false
cd ../authoring-comparison
ln -s ../lit-frontend/node_modules node_modules
deno test --config ../lit-frontend/deno.json --conditions=browser --no-check --allow-all comparison.test.ts -- native
deno test --config ../lit-frontend/deno.json --conditions=browser --no-check --allow-all comparison.test.ts -- lit
```

Create the ignored dependency symlink only if absent. Each variant runs in its
own process to isolate module and SES state. The parent independently observed
both shared runs pass. Each author also reports two passing local tests; their
test sources and effort records are retained in [[native/NOTES]] and [[lit/NOTES]].
Shared diagnostics are [[native/acceptance-result.json]] and
[[lit/acceptance-result.json]]. The tests regenerate these diagnostics.

Early failures involved dependency resolution and a missing SES preload in the
shared harness. Those were environment/harness faults, not authoring errors.
Both authors also encountered hangs around default exit-motion removal; disabling
exit motion made immediate-removal tests pass. The underlying hang was not
diagnosed, and this exercise does not qualify animated removal. No unsupported
Lit construct or native binding mistake was demonstrated by those failures.

## Decision

Restricted Lit offers a more compact presentation surface, but this exercise
does **not** justify adoption on the claim that LLMs write it more correctly or
faster. Keep it experimental. A stronger authoring case would need repeated tasks
with richer composition and less example overlap, measuring actual corrections
and the cost of crossing back into native bindings. Any adoption must also earn
its safety and lifecycle integration costs independently of familiarity.
