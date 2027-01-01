# Release preparation file protocol

Omnishell owns asset finalization. Pronto invokes its CLI through three adapters:

- Cloudflare receives `--omnishell` from the existing Mise resolution wiring.
- Native preparation resolves `OMNISHELL_DIR`, or the pinned installation through
  `mise where github:bonisoft3/omnishell`.
- Container preparation takes the tools from the pinned runtime image; the
  monorepo override builds that image from the checkout.

Each uses the same file protocol. Pronto does not import Omnishell's preparation
functions. See [[dev-release-preparation]] for the remaining shared-target work.

## Invocation

Run the installed `server/prepare.ts` with that installation's
`server/deno.json`, frozen dependencies and the pinned Deno executable:

```text
prepare.ts --request /absolute/request.json --result /absolute/result.json
```

The caller writes the request and owns its exchange directory. Paths in the
request are absolute, so the working directory does not select the app. Request
and result files must be outside both asset trees. The result must not already
exist. A successful call writes JSON; failure exits nonzero without publishing a
new result. Standard error carries diagnostics.

```json
{
  "version": 1,
  "operation": "finalize",
  "tree": "/work/staged-public",
  "scripts": "/work/inline-script-hashes",
  "binding": {
    "htmlSuffix": ".txt",
    "iceServers": [{ "urls": "stun:example.invalid" }]
  },
  "previous": "/work/previous-public"
}
```

Unknown request/binding fields, versions and operations are errors. `previous`
is optional and must be a separate directory tree. Optional `scripts` names the
Caddy inline-script hash file; it must be outside both trees and distinct from
the request/result. The caller creates its parent directory. Finalization writes
it before publishing the result; preflight does not write it. Binding fields are optional:
`htmlSuffix` is empty or `.txt`, `iceServers` follows the existing RTCIceServer
validation, `frames` is a list of HTTPS frame sources, and `precompress` is a
boolean that writes Brotli-11 (`.br`) and Zstd-19 (`.zst`) sidecars beside
compressible `_immutable-*` assets between 512 B and 2 MiB when smaller than the
raw bytes. `sourceMaps` is a boolean, off by default, that writes a source map
beside each script Omnishell bundles or minifies and names it in the script. The
maps are public and hold the scripts' whole source, so a browser's developer
tools show the original code to anyone. CSS and the scripts served as written
(handlers, vendored units) get none. A line holding a template-literal `import()`
shows the call Omnishell rewrites it to, so its columns differ from the file's;
its line does not. Omitted fields preserve the
addressing implementation's defaults. Native releases may provide `nativeBridge` as a lowercase SHA-256 digest and `ed25519Pkcs8` as a base64-encoded PKCS#8 signing key. The caller keeps the exchange directory private and removes it after preparation; signing keys are not public assets.

`check` validates the declaration and path relationships, returning
`{"version":1,"kind":"validated","binding":{...}}`. It needs no existing
output tree and does not change assets. It is not a source-completeness check or
verification of prior asset digests. Pronto uses it before clearing old output.

The optional `documents` binding supplies the deployment template's `origin`
placeholder and `declare` prolog. During `finalize`, Omnishell renders each
prerendered route without rows and checks its locale paths against
`documentAddresses` before writing each `index.html`. Omitting the binding
keeps local builds free of static rendering.

`finalize` addresses the staged tree, then retains verified prior immutable
assets when requested. It returns:

```text
{ version: 1, kind: "prepared", release: { imports, screens, entries, scripts, cfg } }
```

The release payload is the existing addressing result: logical-to-immutable URL
map, screen links, rewritten entry paths, CSP script hashes and bound shell
configuration. Declared locale catalogues are compiled to ICU ASTs before addressing. Literal
nodes preserve escaping without reparsing; runtime loading unwraps them to
strings for screen and chrome bindings. Development catalogues remain source
text. Invalid prior asset digests fail finalization.

During addressing, `server/release-addresses.ts` runs `esbuild-wasm` in-process
(`worker: false`) to bundle and code-split app entries, `hostDom` modules
(`.js` and `.mjs`, preserving `.mjs` filenames), `/shell/engine/*`, and
interpreter roots into shared chunks under `/omnishell/interpreter/`.
`presenter.js` and declared `units.*.role === "presenter"` entries are bundled
standalone (`splitting: false`) because module workers do not inherit
`#pronto-assets`. Jessie handlers/renderers/folds/validations/engines/callbacks,
vendored units, `ui-sdk`, `/omnishell/components/*` adapters (such as
`wallclock.js`), and external vendor leaves stay excluded. Unbundled
`/omnishell/interpreter/*` scripts and CSS (after `css-tree` URL rewriting) are
minified, and legacy `vendor/messages.js` `modulepreload` hints are stripped.
When `previous` is supplied, `retainReleases` bounds sidecar decompression to
the verified base file's byte length and checks its SHA-256.

**Alternatives not taken:** maps behind a sign-in would need a developer
identity on every release target, separate from the app's users;
interpreter-only bundling would duplicate shared
modules and Trusted Types policies when apps import interpreter modules
directly; splitting `vendor/mecha-client.js` adds unwarranted complexity;
capability splitting does not help large apps that use most capabilities;
event-triggered deferred boot does not improve time-to-hydration; and
precompression stays container-only because Cloudflare compresses responses at
the edge.

The operation mutates a staging tree; it is **not transactional publication**.
On failure the caller discards/rebuilds that staging tree. No deployment or
activation occurs.

## Distribution and ownership

The CLI and its dependencies ship in Omnishell's existing `server/**` runtime
payload. Pronto starts the current pinned Deno executable with the resolved
Omnishell configuration and explicit `server/deno.lock`. Frozen resolution may
populate a cold dependency cache; it does not require the caller to have imported
Omnishell first. It does not need a JavaScript package export. Checkout
resolution and installed-package resolution use the same file protocol. Tests
copy the runtime into a separate installation directory and compare final bytes.

Cloudflare continues to own `_headers`, early hints, root-entry copying and its
other target packaging. Its suffix and ICE choices are passed as binding data.
A distributed Pronto release adopting this caller must pin an Omnishell release
that ships protocol version 1, together with the matching Mecha serving-metadata
schema for newly generated container graphs. Omnishell must be released before
Pronto enables `binding.precompress` or `binding.sourceMaps`, since older `prepare.ts` rejects unknown
binding keys. An older installation fails explicitly; there is
no dynamic-import fallback. This branch has not published those releases.

## Shared container preparation

Pronto emits a `served-source` Bayt target. It places declared static inputs at
logical URLs and carries the pinned Omnishell tools, without binding ICE,
rewriting door attributes or addressing
assets. Both `served` and `served-release` depend on its output and copy it into
separate build stages. They apply their binding and invoke this CLI. The source
artifact is not mutated by either consumer.

Docker, GCP and k8s consume the same container `served-release` contract. Bayt
owns its dependency/cache edges; target binding is declared with Omnishell's
`#PreparationRequest` CUE schema. Final output remains `/served` plus
`/served.scripts`, so the door, renderer and deployment adapters keep their
existing input paths. `address.ts` remains for previously generated graphs;
newly generated graphs use `prepare.ts`.

Native preparation reads `.bayt/serving.json`, containing the same input mappings
and door attributes, then invokes this CLI. It no longer extracts them from
Docker shell commands. This shares preparation declarations and finalization,
not a Docker image with a native process. Normal launch remains addressed;
watch-mode synchronization is unchanged.

Cloudflare consumes `cluster.meta.served.inputs`, the same compiler mappings
used by `served-source` and native preparation. Its edge adapter copies those
inputs, converts Caddy templates, applies edge hatch attributes, then finalizes
with `.txt` template URLs and target ICE. It does
not yet consume the cached Bayt `served-source` image. Pages is unchanged. Common
cross-target analysis and direct edge reuse of the portable artifact remain
separate work; this target currently performs placement, not optimizer search.
