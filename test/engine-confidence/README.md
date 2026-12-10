# Cross-app engine confidence

Native-host adoption checks cover Golaberto, Snapcards
and Truco with real network requests, separate from the portable-package A/B
harness below.

Browser journeys against Pronto's standalone browser packages. RealWorld covers
guest entry, joined articles, favorite/unfavorite, persisted comment creation and
deletion, cached navigation, follow-dependent feeds, profiles and search. Truco
covers a local hand, a clock-driven response and resignation, but currently fails
in both compared runtimes because the portable backend lacks
`hybrid_truco_presence.engine(jsonb)`.

These are real PGlite/Mecha browser backends. Fetch instrumentation observes
logical calls handled by the package's fetch shim, **not network round trips**.
Each document starts a new in-memory database. This does not test Docker SSR,
remote CDC, restart persistence, offline recovery, production RLS or Lighthouse.

## Native-host journeys

Start isolated apps with `mise x -- ./saytw launch@host` in their directories.
Pass the printed local HTTPS origin to the maintained journeys from the repo root:

```sh
mise x -- deno run -A --config plugins/omnishell/test/deno.json \
  plugins/omnishell/test/engine-confidence/host-golaberto.ts "$GOLABERTO_URL" /tmp/golaberto-host
mise x -- deno run -A --config plugins/omnishell/test/deno.json \
  plugins/omnishell/test/engine-confidence/host-snapcards.ts "$SNAPCARDS_URL" /tmp/snapcards-host
mise x -- deno run -A --config plugins/omnishell/test/deno.json \
  plugins/omnishell/test/engine-confidence/host-truco.ts "$TRUCO_URL" /tmp/truco-host
mise x -- deno test -A --config plugins/omnishell/test/deno.json \
  plugins/omnishell/playwright-tests/engine-readiness.pw.ts
```

These scripts accept only loopback or the integration stack’s `caddy` origin and write screenshots plus JSON results.
They mutate isolated test data. Golaberto requires its seeded Viveros player;
Snapcards requires its seeded decks. Truco's runner checks cold visible rendering;
its gameplay and presence cases remain in the app's acceptance suite.

Golaberto and Snapcards record and require the navigation's negotiated `h2` or
`h3` protocol. A plain HTTP appliance port or Wrangler's HTTP listener is not a
valid browser qualification origin: Electric long-polls can occupy all six
HTTP/1.1 connections and queue ordinary reads and writes. Use the TLS front
door described in [[../../../../libraries/mecha/docs/proxy|Mecha's proxy]].
For local release artifacts, a separate Caddy TLS proxy can forward to the
appliance or Worker HTTP listener. Wait for the proxy to finish starting before
opening the browser; no bind mount is required to copy its config/certificate
into a disposable container.

For separate local renderer/entry Wrangler processes, allocate a fresh shared
`WRANGLER_REGISTRY_PATH` for each run. Reusing stale registry entries after
terminating Workers can connect their bindings to a stopped local endpoint.
This registry is test infrastructure, not a deployed binding mechanism.

The Snapcards host journey records warm-reload timings and shape-response
cursors/statuses. On failure it captures outstanding requests, collection readiness,
served placeholders and pending regions. `PRONTO_TEST_CPU_RATE=4` throttles the
primary page's CPU across reload; the separate-device page remains unthrottled.
The default is 1, and this diagnostic mode is not a Lighthouse measurement.

The stronger release journeys use the same front door:

```sh
mise x -- deno run -A --config plugins/omnishell/test/deno.json \
  plugins/omnishell/test/engine-confidence/release-snapcards.ts "$SNAPCARDS_URL" /tmp/snapcards-release
mise x -- deno run -A --config plugins/omnishell/test/deno.json \
  plugins/omnishell/test/engine-confidence/release-golaberto.ts "$GOLABERTO_URL" /tmp/golaberto-release renderer-gates-golaberto
```

The Golaberto runner requires an isolated Docker appliance named
`renderer-gates-*`. Its database preflight requires the seeded team's group,
position odds, history and games to exist: `/health` alone does not establish
that the appliance's projections have populated. Failure evidence records both
that oracle and relevant REST/Electric response bodies; interrupted body capture
is reported explicitly. It changes one goal minute while the browser is offline,
checks CDC delivery after reconnect, restores the value, holds navigation reads
past the deadline, and checks recovery and retry. Do not point it at a shared
database. Cleanup restores the goal even when an assertion fails.
It then opens the seeded team's profile in a fresh browser context and requires
the SSR document to finish, hydrate, and show its chart. SPA navigation alone
does not exercise that streamed document. Use `--init` for disposable appliance
containers so shutdown reaps their supervised processes. Run release qualification
on an isolated runner with enough host memory; a container memory limit does not
prevent host swapping from delaying the renderer's deadline callback.

The Snapcards runner checks visible images and uses Chromium's virtual
WebAuthn authenticator to promote a guest, sign out to a distinct guest, and
restore the member's favorite on sign-in. In a local Wrangler release fixture,
set `dev.host` to the browser's `localhost:port` and `dev.upstream_protocol` to
`https`; a generated production route otherwise makes Wrangler issue challenges
for that production domain. Overriding only `ORIGIN` does not change the request
URL used for WebAuthn. Import every generated `seed-blobs` file through the local
`PUT /import/blob/seed/<filename>` endpoint with the fixture's import token before
checking images or measuring performance. Use separate isolated state per run.

The Snapcards upgrade/rollback rehearsal owns its local Worker fixtures:

```sh
mise x -- deno run -A --config plugins/omnishell/test/deno.json \
  plugins/omnishell/test/engine-confidence/release-rollback.ts \
  /tmp/snapcards-before-archive /tmp/snapcards-after-archive /tmp/snapcards-rollback \
  upgrade /tmp/snapcards-built-release
```

It requires verified entry archives from [[../../../pronto/docs/cloudflare-entry-rollout]],
with embedded `Cluster` bindings,
separate renderer Workers with distinct names, a separate built seed release
containing candidate `pgdata` and `seed-blobs`, the app's local development certificates, and the local
`renderer-rc-golaberto:local` image for its Caddy binary. It creates a disposable
TLS proxy on port 58645 without bind mounts. The entry fixture omits the remote
AI binding; this journey does not exercise AI workflows. Use a fresh evidence directory; the
database state persists there for inspection. `SAYT_MISE_BIN` must identify the
bootstrapped mise binary when required by the existing Wrangler test helper.

The rehearsal preserves one local database and local signing secret across
predecessor → candidate → predecessor. It retains both immutable asset sets in
the prepared entry packages, opens a tab on each release, checks confirmed favorite writes,
cross-tab propagation of the live `deck_stats` count, navigation refresh of the
server-durability favorite indicator, and every retained immutable asset's HTTP hash. A
`data-live` attribute does not override the entity's declared durability. Append
`before` or `after` in place of `upgrade` to run the same checks without switching. It captures
failed states and response metadata. Caddy only forwards HTTPS; it has no retained-assets file route. The runner
uses the production package preparation functions but does not apply schema
migrations or exercise the Cloudflare deployment API. Recovered public imports
are not an exhaustive Assets manifest.

`prontoReady` checks hydration and pending work. `presented` separately checks
that the active screen has area and its ancestor chain is visible at full opacity.
Neither function certifies document cache admission. The offline journeys retain
an open tab; they do not reload a server-backed `no-store` page offline. Admitted
cold/warm documents, buffered SWR, purge and worker replacement are covered by
`playwright-tests/revalidation.pw.ts` and `playwright-tests/cache-lifecycle.pw.ts`.

For Snapcards checkout acceptance, use `integrate@host` to provision simulator
ports and the local CA automatically. A manually invoked `tests/acceptance.ts`
also needs `MAILPIT_INBOX_PORT`, `CHECKOUT_SIMULATOR_HTTP_PORT`,
`PRODIGI_SIMULATOR_HTTP_PORT` and `DENO_CERT` from that native stack. The defaults
in generated Compose are not necessarily the ports allocated by the launcher.

## Portable-package A/B run

From the repository root, build the same emitted app against each engine tree:

```sh
mise x -- deno run -A --config plugins/pronto/bundle/deno.json \
  plugins/pronto/bundle/bundle.ts apps/realworld \
  --omnishell plugins/omnishell --mecha libraries/mecha \
  --out /tmp/realworld-candidate
mise x -- deno run -A --no-config \
  plugins/omnishell/test/engine-confidence/serve.ts \
  /tmp/realworld-candidate apps/realworld 19082
```

In another terminal:

```sh
mise x -- deno run -A --no-config \
  plugins/omnishell/test/engine-confidence/journeys.ts \
  realworld http://127.0.0.1:19082 candidate /tmp/engine-results 1
```

The server serves app assets from the supplied app directory and all extensionless
routes from the package document. Bindings stay on loopback. Playwright 1.65.1
and its Chromium must be installed. Replace `realworld` with `truco` for the game
journey. Do not suppress its failed presence request to manufacture a passing run.

For comparison, supply the baseline's bundle script, Omnishell and Mecha roots;
keep the app source, browser and viewport identical. Use distinct labels for
alternating baseline/candidate runs. The November 12 comparison used baseline
`f6047d4ec3`, its saved generated Mecha client, and the working runtime migration.
Generated vendor bundles must match their runtime source; a git archive alone
does not include these ignored artifacts.

## Interpretation

`readyMs` includes Playwright actions, waits, two animation frames and observation
overhead. It is neither engine CPU time nor a web vital. Request lists are grouped
by start time within an action; background calls can cross phase boundaries.
Oracle reads are excluded. DOM mutation counts do not establish node identity or
prove absence of DOM diffing. The final check rejects observed failed backend
responses and non-abort fetch failures; it cannot certify future background work.

The first sample includes a screenshot; failures retain diagnostics and fail the
command. Compare stable content and semantic assertions, not guest IDs or seed
dates. Favor repeated paired samples over percentages from one run.

## Snapcards offline restart

Build and serve a local Snapcards release with the matching Pronto and
Omnishell checkout, then run:

```sh
deno run -A plugins/omnishell/test/engine-confidence/offline-snapcards.ts "$SNAPCARDS_URL"
```

The probe owns a temporary Chromium profile. It requires interactive device
state on both sides of a browser restart and reports which illustrations
loaded. See [[../../docs/screen-updates#Snapcards as a testbed]].

The study restart probe exercises three illustrated cards from an English
deck online. It then closes Chromium and independently reopens the deck entry
and the first card offline in the same profile. Each reopen must adopt the
screen, decode each picture, flip the card and visit the same words in order.
The card probe then restores networking, waits for the shell to reopen the
last card and uses Previous to check that live study has resumed.
Truco's rules variant switches to the Argentino panel after adoption.

```sh
deno run -A --config plugins/omnishell/test/deno.json plugins/omnishell/test/engine-confidence/offline-study.ts card "$SNAPCARDS_URL" "$DECK_ID"
deno run -A --config plugins/omnishell/test/deno.json plugins/omnishell/test/engine-confidence/offline-study.ts regras "$TRUCO_URL"
deno run -A --config plugins/omnishell/test/deno.json plugins/omnishell/test/engine-confidence/offline-study.ts arena "$TRUCO_URL"
deno run -A --config plugins/omnishell/test/deno.json plugins/omnishell/test/engine-confidence/offline-study.ts estadio "$GOLABERTO_URL" "$STADIUM_SLUG"
```

Arena compares the hand and round IDs across restart. Estadio requires an
adopted venue with the same title. The probe exits unsuccessfully when an
online control or any requested offline interaction fails.
