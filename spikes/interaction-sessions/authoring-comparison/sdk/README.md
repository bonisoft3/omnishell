# AFTERHOURS

A self-contained weekend music discovery fixture built with Omnishell and Vercel UI SDK Web Components. The eight events come from [[../events.json]]. No accounts, backend, external fonts, or image services.

From this directory:

```sh
node build.mjs
node serve.mjs
```

Open http://127.0.0.1:4312. `PORT` can override the server port. The built page is `dist/index.html`; the server is only a static file server.

The build uses the worktree’s Omnishell interpreter and Mecha sources. Run `deno task build` in [[../../../../components/ui-sdk/README|the maintained UI SDK package]] to install the pinned SDK, esbuild and browser tooling before building this fixture.

With the server running:

```sh
node verify.mjs
node keyboard-check.mjs
```

These checks exercise search, empty state/reset, keyboard city selection, multi-genre filtering, saved counts and view, dialog actions, Escape, focus return/trapping, rapid typing, and mobile width. They also refresh the screenshots in this directory. Initial checks wait for the asynchronous shell bootstrap to settle.

Omnishell owns tab-local `event`, `preferences`, `genre`, and `summary` tables, IVM card structure, declared form writes, and the pure handlers. The SDK owns input behavior, combobox navigation/filtering, and dialog lifecycle. [[host.js]] forwards SDK value events into declared forms and mirrors stored field values back to component properties; it never renders app DOM or computes app results.

See [[AUTHOR-REPORT]] for the authoring record.
