# Renderer handover

Status: renderer candidate; UI-library work is parked separately. This handover
is the entry point for continuing qualification, not permission to deploy or
merge the renderer.

## Branch and scope

Work in `feat/golaberto-screen-engine` (worktree
`/Users/davi/code/trash-worktrees/golaberto-screen-engine`).
[PR #2526](https://github.com/worldsense/trash/pull/2526) is the renderer PR.
Merge `aba5da77c0` incorporates main `e3b98073cd`, including the independently
reviewed and merged interaction fixes from
[PR #2662](https://github.com/worldsense/trash/pull/2662). Subsequent commit
`7dc48ad4d9` follows `019fbdad06`, repairs post-merge CI test failures, applies
targeted runtime simplifications, and drops intermediate branch investigations
(branch-added `spikes/`, `apps/*/journal/**` dumps, and historical
`test/engine-confidence/{host-adoption,merged-2026-11-24,release-candidate}`
dumps) while keeping the runnable `test/engine-confidence/*.ts` harnesses,
reducing the PR diff vs `main` to 705 files (+71,153 / -27,836).

Do not bring [draft #2661](https://github.com/worldsense/trash/pull/2661) into this
branch. Its UI SDK, familiar-framework adapters and SES capability experiments
remain parked. They are not a prerequisite for the renderer. Unrelated local
Mecha subscription notes are preserved separately and must not enter this PR.

## Implemented contract

Start with [[renderer-lifecycle]], [[acquisition-release]],
[[release-preparation-cli]] and [[ssr-acquisition]]. Their distinction between
implemented behavior and optimizer proposals matters.

- Compatible bounded reads participate in acquisition waves; lazy nested regions
  can share requests. TanStack DB/db-ivm owns maintained browser data. Electric
  is transport, not the renderer's semantic contract.
- Local data renders immediately and revalidates. Data readiness, DOM
  presentation and cache admission are separate lifecycle facts.
- SSR is request-isolated and may stream qualified prefixes. Buffered coherent
  responses establish ordinary cache entries through the SWR path; a streamed
  visible screen is not by itself evidence of a coherent cached unit.
- Docker and Cloudflare share release preparation through the file/CLI protocol
  (`server/prepare.ts`). Content addressing belongs to prepared release
  artifacts; development keeps editable source delivery.
- Calcite/pg_ivm placement, cost models and code-delivery optimization remain
  research. Finite model checks establish their stated obligations, not a
  proof of the whole browser/runtime.

## Recent simplifications, seam fixes, and CI repairs

- **Self-contained wave acquisition in `@mecha/client`**: `stepWave` in
  `libraries/mecha/packages/client/src/acquisition-driver.ts` replaces
  Omnishell's `createWaveStep` inversion and `acquisition-chart.json`
  (`plugins/omnishell/interpreter/acquisition.js` deleted). Bounded demands are
  partitioned by `orderKey` so distinct `orderBy` queries stay separate in a wave
  while identical `orderBy` demands coalesce.
- **Explicit per-render read capture (`render.ts`, `data-sync.js`)**: replaced
  `AsyncLocalStorage` and `globalThis.fetch` monkey-patching with
  `scopeStoreReads` passing per-render `captureRead` through `store.query`
  options; gated cold `200 no-store` SW revalidation on `Pronto-Render: streamed`
  (tracked per canonical document key so ineligible server-tier reads stay
  single-fetch without suppressing sibling cacheable routes).
- **Service Worker & shell lifecycle fixes**: `offline-first-sw.js` caches
  keepable cold `200` responses directly, guards `entryPurge` against chain
  poisoning via `purgeDirty` retry so un-purged entries are never served after
  a failed deletion, and `shell.js` writes `HEAL_KEY` only after `purgeEntries()`
  succeeds.
- **Per-screen settlement & task budget fixes**: `screen.js` tracks its own
  subscription wakes in `settle()` instead of counting unrelated wakes on a
  shared SSR store; `renderBudget` (`render.js`) yields via `MessageChannel`
  instead of `setTimeout(0)` when `scheduler.yield` is absent and resets its
  budget at navigation boundaries.
- **Render port, TanStack DB unification, native cache constants & compute volume**:
  - `terminal.cue` `#Render` and `bayt.cue` honor `${PORT:-8090}` (allowing GCP
    Cloud Run to run render on `PORT=8091`).
  - Migrated `guis/iris` (`@tanstack/db@1.0.0-rc.1.4`, `electric-db-collection`,
    `offline-transactions`, `react-db`) and `guis/snapcards` (`useLiveQuery`)
    so the workspace uses `@tanstack/db@1.0.0-rc.1.4` uniformly with zero
    `@tanstack/db` overrides.
  - Exported shared `ENTRY_CACHE` / `ADDRESSED_CACHE` from
    `runtime/swr-cache.ts`, updated `runtime/reconciler.ts` and native host
    tests to `pronto-entries-v2`, and made `plugins/pronto/bundle/native.ts`
    read cache names from `offline-first-sw.js`.
  - Replaced `COMPUTE_STATE_BIND` host-bind interpolation in
    `libraries/mecha/cluster.cue` with anonymous `volumes: ["/state"]` and
    fixed indentation.
- **Removed unconsumed `acquisitionPlan` / `docs/acquisition-plan.json`**:
  deleted `server/acquisition-plan.ts` and removed the flag from `prepare.ts`,
  `release-addresses.ts`, `terminal.cue`, `emit.cue`, and Cloudflare edge
  preparation.
- **CI repairs**: synced `playwright-tests/fixtures/nav-postures.json` with
  `plugins/pronto/emit.cue` (`login-design.test.ts`), fixed
  `plugins/pronto/read.test.ts:51` and `plugins/pronto/kinetic-child.test.ts:176`,
  and regenerated all five retained apps (`golaberto`, `snapcards`, `truco`,
  `doom`, `apexrun`).

## Main-merge resolutions

The merge regenerated Golaberto, Snapcards, Truco, Doom and Apexrun rather than
hand-merging generated Docker/CUE artifacts. It retains main's device/session
step-up checks, telemetry modules, raster terminal, conversation additions and
frame policy while preserving renderer acquisition and release preparation.

Main's early-listening server and the renderer's async factory needed a semantic
resolution: both normal serving and `deno --parallel` must open the listener
before awaiting the door/configuration. `parallel.ts` exports a readiness-gated
fetch immediately. Startup regressions hold configuration, require health 503,
then release configuration and verify concurrent renders. Do not restore a
module-level await before the listener exists.

Truco keeps main's `023_day_clock` and `024_conversation`. The renderer's strict
engine upgrade is appended as `025_strict_engines`, with bodies compiled from
the merged reducer specifications. Do not rewrite the historical baseline
migration to refresh these bodies; retained-edge tests compare current engine
hashes after applying the append-only upgrades.

Apexrun likewise appends `022_strict_engines` after main's `021_after_timers`;
the current compiled challenge, duel and presence engines must match that upgrade.

CI also exposed overlapping reducer delete conclusions in Snapcards print
delivery. Reducer deletes reconcile absence at the store mutation boundary,
after asynchronous preparation. Direct store/effect deletes remain strict.
`screen-settlement.test.ts` reproduces the overlap; store parity tests keep the
strict and reconciliation contracts distinct.

## Validation on the merged code

On `019fbdad06`, PR #2526 CI run
[46455089165](https://github.com/worldsense/trash/actions/runs/46455089165)
passed all 6 app jobs (`golaberto`, `truco`, `snapcards`, `realworld`, `apexrun`,
`doom`), `pglite-workerd`, `platform pins`, and `Pronto distribution`;
`ci (bonisoft3)` failed solely on `plugins/pronto/read.test.ts:51`, fixed in
`7dc48ad4d9`.

Local gates observed on the current changes:

| Gate | Result |
| --- | --- |
| `@mecha/client` `tsc` build and Vitest suite | `tsc` passed; 15 test files / 141 tests passed |
| `iris-mecha` (`guis/iris`) `assemble` (`tsc`) and Vitest suite | `tsc` passed; 15 test files / 52 tests passed |
| `@snapcards/app` (`guis/snapcards`) `tsc` build and Vitest suite | `tsc` passed; 17 test files / 107 tests passed |
| Full Omnishell unit suite (`mise exec -- pnpm test`) | 543 tests / 1,028 steps passed |
| Focused Omnishell Playwright browser suites (`cache-lifecycle`, `revalidation`, `recovery`, `nav-postures`) | 34 tests / 85 steps passed |
| Omnishell server Deno typecheck (`render.ts`, `parallel.ts`, `prepare.ts`, `release-addresses.ts`, `address.ts`) | Passed |
| Pronto `cue vet ./testdata/emit` and tests (`login-design`, `release-docker`, `bundle/native_test`, `read`, `kinetic-child`, `links_test`) | Passed (55 tests) |
| Mecha `libraries/mecha/cluster_test.ts` | Passed (62 tests) |
| Generation of all five retained apps (`golaberto`, `snapcards`, `truco`, `doom`, `apexrun`) | Passed |
| `apps/golaberto` and `apps/snapcards` `task-leaf lint` | Passed |

The current PR check rollup is the authority for CI on a particular head. A
historical passing artifact or a local suite is not a claim that all current PR
checks passed; exact-head CI for the updated commit must still be checked. Keep
failure reports and exact head/run URLs in the PR when continuing qualification.
No production deployment is part of this merge/handover.

## Reproduction and continuation

Use the cached Sayt-managed Mise version supporting the version-4 locks; the
older Homebrew `mise` rejects them. On this host:

```sh
export PATH=/Users/davi/Library/Caches/sayt/mise-v2026.11.8:$PATH
```

Each app's generated `mise.local.toml` selects this checkout's Pronto, Omnishell,
Mecha, Bayt and Sayt. Verify `mise where github:bonisoft3/omnishell` before app
checks: testing an installed release would not qualify this branch.

From `plugins/omnishell`, run `mise exec -- pnpm test` and
`mise exec -- pnpm run test:pw`. From `apps/golaberto`, the generated host leaf
entry points are:

```sh
mise exec -- nu -I ../../plugins/sayt -c 'use task-leaf.nu; task-leaf doctor'
mise exec -- nu -I ../../plugins/sayt -c 'use task-leaf.nu; task-leaf generate'
mise exec -- nu -I ../../plugins/sayt -c 'use task-leaf.nu; task-leaf lint'
mise exec -- nu -I ../../plugins/sayt -c 'use task-leaf.nu; task-leaf test'
```

Use the app's ordinary `./saytw integrate` for its complete generated integration
stack, or the explicit host variant when choosing that qualification target.
Do not substitute a quick fixture for the app gate, loosen deadlines, or call
historical GCP evidence a fresh run. New conversation assets in Truco must be
built by `conversation/build.ts` if a fresh checkout has not materialized them.

The next agent should first check the PR's exact-head CI outcome and the working
tree, resolve any reported failing gate, then concentrate on renderer release
readiness and simplicity. Preserve request bounds, lifecycle cancellation,
per-store authorization, cache coherence and the development/release split.
Only pursue additional performance or UI-library work when explicitly requested.

Remaining simplification/hardening candidates (evaluate against readiness and
simplicity before changing):

- Upstream or minimize the four runtime pnpm patches
  (`libraries/mecha/packages/client/runtime/*.patch`), e.g. move
  `getLoadSubsetPredicateBranches` out of `tanstack-db.patch`, and either wire
  `AbortSignal` into `fetchSnapshot` in `electric-client.patch` or drop
  half-cancellation.
- Move `localMutationPrefix` (`plugins/omnishell/interpreter/document.js`) to
  compile-time Pronto analysis so prefix-stream eligibility fails closed.
- Split `plugins/omnishell/interpreter/data-sync.js` along ownership boundaries
  (transport/auth, served-read adoption, maintained views, mutation settlement)
  once the PR lands.
