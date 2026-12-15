# Native submission notes

First submission ready: 2026-11-28 00:56:29 UTC. Start was not timestamped;
wall-clock effort cannot be stated precisely. One independent author, no
subagents, no external resources, no inspection of the competing submission.

App source is `players.html` and three pure renderer files. `submission.ts`
only supplies route declarations and file contents. Existing interpreter
bindings own links, nested reads, draft controls and selection events. Computed
leaf rendering is isolated from draft and nested-region nodes, since renderer
body replacement would discard them. No adapters or new dependencies are needed.

References consulted: [[../../../docs/index]], [[../../../docs/screen-updates]],
[[../../../docs/renderer-lifecycle]], [[../../../docs/machines]],
[[../../../REFERENCE]], the existing renderer smoke test, and the Solid spike's
executable fixture/runtime test and authoring example named in the brief.
No unsupported constructs were attempted. No interpreter or fixture was changed.

## Local verification

From the repository root:

```sh
deno test --config plugins/omnishell/test/deno.json --no-check --allow-all plugins/omnishell/spikes/authoring-comparison/native/self-test.ts
```

Initial run passed both tests (511 ms). This exercises actual SSR, browser
adoption, uppercase rendering, 0/1/2 plural counts, conditional badge, row links,
held query, stable draft/goal nodes, no extra goal queries on a parent text
update, keyed reorder/removal, on/off toggles through the store, disposal and
metadata bounds. Final run with pinned Deno 2.9.7 passed both (85 ms).

Shared test, from the comparison directory:

```sh
/Users/davi/.local/share/mise/installs/github-denoland-deno/2.9.7/deno test --config ../lit-frontend/deno.json --conditions=browser --no-check --allow-all comparison.test.ts -- native
```

First command failed resolving `linkedom` before running. Parent repaired the
shared dependency ancestry. Retrying using the existing test config and then
the supplied config produced hanging tests; each was interrupted. A temporary
local wrapper preloading SES also hung and was removed. Parent independently
added a vendored SES import to the shared harness. No shared harness changes
were made by this author.

Reading the shared assertions exposed an additional timing requirement: removal
is checked immediately after settlement. The original local test waited 400 ms
for the default exit animation. Before submission, the player list was changed
to declare `data-exit-motion="none"`, and the local delay was removed. This is
the sole app correction after initial implementation. It uses the documented
native mechanism for immediate row removal. Whether the earlier hangs also
involved failed node comparison/exit timing was not established.

Final shared acceptance passed (1 test, 111 ms), writing
`acceptance-result.json`. All local test processes were stopped or completed.
No parent-feedback correction rounds have occurred before this ready notice.
