# Acquisition planning at release

The renderer has one acquisition protocol in development and release:
TanStack DB owns local queries and readiness; Mecha batches concurrent demands
within one authorized collection instance. Release preparation can choose a
physical acquisition plan without changing region semantics. See
[[screen-updates]] and [[../../../libraries/mecha/docs/proxy]].

## Implemented boundary

Container release preparation (`served-release`, used by Docker, GCP and k8s)
shares the unbound `served-source` artifact with ordinary `served` builds and
applies target-specific bindings through `server/prepare.ts`;
[[release-preparation-cli]] describes its CUE binding and file protocol.
Neither `generate`, `prepare.ts`, nor browser startup runs a query planner or
emits a release-time acquisition plan yet.

## Execution guarantees

Wave batching preserves each local query's ordering and limit. The acquisition
union has a bounded row budget; a receipt strictly below that budget establishes
exhaustion for its predicates. A saturated or unavailable receipt requires the
original bounded acquisitions. Dense data can therefore require more requests.
Pending caller cancellation does not cancel other participants. Collection
reset invalidates coverage, including receipts delivered after the reset.
These properties concern acquisition coverage, not cross-shape transactional
consistency or renderer completion.

## Next boundaries

The shared preparation CLI is a packaging boundary, not completion of the
build/release split. Ordinary launch **still uses content-addressed assets**
today. Docker `launch --watch` already uses a separate stable-path tree and
direct Compose synchronization, with manual browser refresh; see
[[../../pronto/docs/pronto-hmr]]. Unifying preparation requires checking CSP,
service-worker transitions, SSR entry loading and release updates together. The
traced adoption plan is [[dev-release-preparation]]. The single-document Pages
target is unchanged.

The intended stages are:

| Stage | Work |
| --- | --- |
| Generate | Extract and validate declarations without optimizer search or live statistics. |
| Build | Developer assets, tests and launchers, with stable development identities. |
| Release preparation, portable | Prepare a logical tree; analyze dependencies and choose candidate physical plans. |
| Release preparation, target binding | Validate backend capabilities, policy boundaries and projection availability; bind a supported plan and prepare required resources. |
| Release finalization | Address target-bound bytes and produce the compatible assets-and-plan manifest. |
| Activation | Activate the finalized manifest after resources are ready. |

Calcite belongs in portable release preparation. Cardinality-based decisions
must carry their statistics and cost assumptions; they are not universally
optimal. Target binding must refuse unsupported plans rather than silently
substitute a different execution contract. An optimized projection remains an
optional physical source feeding the same TanStack query and renderer lifecycle.

Reuse the existing release asset map rather than introduce another activation
registry. A future executable plan must carry its protocol/schema requirements
and be validated before activation. Rollback must keep resources needed by old
manifests and open tabs; it must not immediately drop projection tables.

## Development storage

Docker watch development uses Compose file synchronization for assets and a
default unnamed Docker-managed volume for compute captures. Native execution keeps a local
capture directory. No host bind is required by the default container development flow.
The visual integration run exposed the previous compute bind as an invalid
`/monorepo/...` host path inside nested Docker; the shared Mecha declaration now
uses `/state` as a managed volume. Retaining a database while changing its
capture store requires copying the captures before compute restarts; see
[[../../../libraries/mecha/docs/compute]].
