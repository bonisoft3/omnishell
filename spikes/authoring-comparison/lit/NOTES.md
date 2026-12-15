# Restricted Lit submission

First submission ready: 2026-11-28T00:56:38Z. About six minutes of authoring,
reading existing contracts, generating approval, and local verification; no
parent-feedback correction rounds. No other submission inspected.

The app source is [[view.jessie]] plus [[players.html]]. [[submission.ts]] is
attachment/file-loading glue. [[generate.ts]] invokes the existing approval
generator; the checked [[approval.json]] is derived from the app source. Existing
boundary and adapter code are imported unchanged.

The restricted boundary carries only name/goals, rejects dynamic attributes, and
allows nested template tokens only at root/div ancestry. Therefore the conditional
badge lives below a div, while the actual-id link, draft, nested goal query and
selection statechart remain in the Omnishell skeleton. No unsupported construct
was attempted in the Lit source; these restrictions were applied from the README.

## Local verification and correction

From repository root, approval generation succeeded on its first attempt:

```sh
deno run --config plugins/omnishell/spikes/lit-frontend/deno.json --no-check --allow-read --allow-write plugins/omnishell/spikes/authoring-comparison/lit/generate.ts
```

The initial local test invocation failed resolving linkedom because the comparison
directory did not inherit the installed spike's node_modules. A temporary local
symlink resolved this; the parent subsequently supplied a shared comparison
symlink. PATH Deno was 2.9.8; final tests use the parent's pinned 2.9.7.

The first app used default exit motion. Four test processes (one shared acceptance,
three local runs including temporary diagnostic checkpoints) reached a busy loop
on player removal. Local checkpoints confirmed SSR, adoption, held-read update,
badge removal, nested/draft retention, reorder and click had completed. Those
processes were terminated. The only app correction was documented
`data-exit-motion="none"` on the player list; both suites then completed. This is
an app policy choice using an existing feature, not an interpreter fix. The cause
inside the default motion path was not established. Diagnostic logging was removed.

Final commands from this comparison's parent repository root:

```sh
/Users/davi/.local/share/mise/installs/github-denoland-deno/2.9.7/deno test --config plugins/omnishell/spikes/lit-frontend/deno.json --conditions=browser --no-check --allow-all plugins/omnishell/spikes/authoring-comparison/lit/submission.test.ts
```

Result: two passed, zero failed (99 ms). Checks regenerated approval equality,
SSR, adoption, held update, counts/badge/link, preserved draft/goal nodes, nested
read stability, zero render writes, reorder, one selection write and disposal.

From the comparison directory:

```sh
/Users/davi/.local/share/mise/installs/github-denoland-deno/2.9.7/deno test --config ../lit-frontend/deno.json --conditions=browser --no-check --allow-all comparison.test.ts -- lit
```

Result: one passed, zero failed (277 ms), producing [[acceptance-result.json]].
These were local self-tests before first-ready notification, not parent feedback.
