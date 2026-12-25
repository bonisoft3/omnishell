# Development and release preparation

Status: proposed; traces and spikes completed against the merged renderer branch.
The process boundary and shared container source artifact are implemented in
[[release-preparation-cli]]. Container and native preparation now use the same
CLI as Cloudflare; native and Cloudflare placement consume the same compiler
input mappings. Direct edge reuse of the cached Bayt source image, portable analysis
and development-default changes remain
proposed. The trace below records the pre-split baseline.

## Recommendation

Reuse Pronto's existing direct presentation synchronization. Separate a logical
serving tree from target binding and immutable publication. Do not introduce a
second watcher, update classifier, optimizer, or activation registry.

The upstream watch path already meets much of the development goal. The remaining
work is to stop ordinary serving preparation from requiring release packaging,
make the release artifact boundary explicit, and verify both modes. Automatic
in-page updates are a separate enhancement, not a prerequisite for this split.

## Baseline before the source split

| Path | Observed before the split | Consequence |
| --- | --- | --- |
| Generate | Emits shell/configuration, development capabilities and build metadata. | Keep optimizer search out; generation is not currently a trivial copy. |
| Build | Depends on generate; its target does not depend on `served`. | Moving something called “build addressing” alone would miss the real callers. |
| Ordinary container launch/integration | Caddy and renderer depend on `served`; `emit.cue` assembles and addresses its tree. | Developer execution still pulls in immutable packaging. |
| Host preparation | `builders/bayt.cue` parses placement commands from the served Docker epilogue, copies files, invokes `address.ts`, then writes ETags. | A structured logical file inventory can eliminate this shell-command parsing. |
| Docker watch | `launch-watch.ts` replaces the serving tree with `prepareLiveTree` and Compose source sync; renderer gets `PRONTO_PRESENTATION_WATCH=1`. | Stable paths, no added bind mounts, no retained SSR documents already exist. The open page follows the tree through `interpreter/source-sync.js`. |
| Container release | `served-release` adds ICE binding and acquisition inventory before addressing. Docker copies it; GCP/k8s substitute the release tree. | Binding currently precedes immutable identity, correctly. |
| Cloudflare | `addressEdgeAssets` binds ICE, uses `.html.txt` template addresses, adds edge headers/hints and retains prior assets. | The final manifest is target-specific even when most bytes are reusable. It does not yet emit the acquisition inventory. |
| Pages | Separate single-document bundling. | Keep its existing contract; do not force a container asset map into it. |

The base Golaberto Caddy graph contains 369 rebuild rules and two sync/restart
rules. Those are **not** the effective watch-mode rules: the development overlay
replaces them. In the current generated source inventory, 417 source mappings
produce 26 direct-sync rules. These are graph counts, not measured latency gains.

See [[../../pronto/docs/pronto-hmr]] for the existing development contract. Its
broader capability configuration is deliberately different from ordinary narrow
configuration. Availability is not authorization; this split must not change
RLS or guest/device-user handling.

## Spike results

Four Deno probes and one real Chromium probe pass; eight existing Pronto
live-tree/launch-watch tests pass. The browser fixture closes its browser and
server on completion.

- A stable URL map compared with itself reports `unchanged`, even if the files
  changed. Feeding content revisions to the existing `planRelease` instead
  produces the existing template `morph` and runtime `restart` decisions.
  This proves classifier reuse, not an implemented development update protocol.
- Chromium fetches edited content at a stable URL, but repeated native import
  of the same URL returns the original module even with HTTP `no-store`. A new
  document loads the new module. Updating only the logical template file also
  leaves a previously addressed URL serving its original bytes.
- Golaberto's 41 template inventories, containing 362 lexical region sites,
  are identical before and after changing ICE configuration. The current
  inventory's whole-config hash changes. Template analysis is reusable;
  whole-config identity is not a portable analysis cache key.
- A packaging fixture is deterministic for identical input. Changing ICE
  changes the configuration and inventory addresses, plus entry/CSP bytes.
  Cloudflare's suffix changes template URLs. Re-addressing an already addressed
  tree is refused. A final addressed tree cannot serve as the input to a second
  binding pass.
- The real Golaberto source list works with `developmentCompose` and
  `prepareLiveTree`: logical template bytes are copied unchanged, the release
  script list is empty, no volumes are added, and the input configuration is
  unmodified.

These probes do not prove a full live Docker edit cycle, CSP/SW behavior during
mode transitions, release performance, or an atomic multi-file development
snapshot. They do not execute an optimizer or deploy resources.

## Proposed ownership

| Phase | Owns | Does not own |
| --- | --- | --- |
| Generate | Validated declarations, logical file mappings, ordinary and development configurations, build graph. | Search, statistics acquisition or content-address publication. |
| Build | Runtime bundles, developer artifacts, test dependencies and launchers. | Deployment-specific overrides or final release identities. |
| Portable release preparation | Logical tree, source digests, template inventory and later candidate analysis keyed by explicit semantic inputs. | Target URL suffixes, final CSP hashes or deployment resource activation. |
| Target binding | Config overrides, supported capabilities, door public attributes, template URL conventions and any future projection requirements. | Silent substitution of an unsupported plan. |
| Release finalization | Address bound bytes, rewrite entries and CSS references, generate CSP/SRI, preloads and the existing release manifest. | Development file transport. |
| Activation/verification | Retain needed old assets/resources, publish the complete target artifact, verify packaged behavior. | Reanalysis at browser startup. |

The portable artifact is a logical tree plus reusable analysis, **not** a final
immutable deployment tree. Final hashing belongs after binding. Content blobs
whose bytes do not change can still reuse existing cache machinery; avoid a new
cross-target cache service. Start with the existing inventory and Bayt input
fingerprints. Future planner cache keys must include the relevant schema,
authorization/scope, declarations and engine/protocol versions, not just markup.

## Implementation sequence and acceptance gates

### 1. Establish the shared input contract

Expose the existing static source-to-target mappings as the input to both
preparation paths. Preserve aliasing, removals, unit boundaries, and door-attribute
rewrites. Remove host preparation's dependency on parsing Docker shell text.
Keep the ordinary/release configuration distinct from broad watch configuration.

Gate: compare current and refactored release outputs byte for byte for a small
fixture and Golaberto, including entry, CSP hashes, CSS dependency addressing,
preloads, inventory and target overrides. Check stale mappings are removed and
paths cannot escape the tree. No behavior switch in this first slice.

### 2. Separate logical preparation from finalization

Give development and release explicit consumers of the logical tree. Reuse
`prepareLiveTree` and `sourceSyncRules`; do not create another watch loop.
Preserve ordinary narrow configuration for its validation role. Select broad
capabilities only in the existing watch mode. Native watch stays explicitly
unsupported, as it is today.

Gate: Docker source save → Compose sync → browser refresh and SSR reflects new
HTML/CSS without rebuilding the door or renderer. Include file deletion,
configuration changes requiring restart, and unchanged authorization. Default
storage stays Docker-managed; bind mounts remain explicit opt-in where supported.

### 3. Make development cache behavior explicit

Reuse the renderer's watch mode: fresh presentation reads and no retained SSR
result. It currently rereads the entry, while configuration and catalogues are
loaded at process startup; changes to those need an explicit restart/relaunch
contract. Verify the actual template and handler loaders as well.

Before making stable serving the ordinary development default, test an existing
release service worker controlling the same origin. A development entry must
not accidentally revive retained release HTML, stale validators, or old SRI/CSP.
Choose an explicit development entry/cache policy and scoped cleanup; do not
clear unrelated origin data. Keep release-mode SWR unchanged. A separate preview
origin can isolate modes, but does not replace tests of the transition contract.

Gate: cold visit, controlled reload, offline behavior, returning to release mode,
SSR-to-browser handoff and native module edits. Keep manual refresh initially.
This avoids inventing automatic module replacement to solve a packaging problem.

### 4. Expose release preparation without deployment

Make a locally testable target artifact from portable preparation, target
binding and finalization. Docker/GCP/k8s and Cloudflare consume that boundary;
retain target-specific adapters. Include the inventory on Cloudflare only with
explicit parity coverage. Do not change Pages in the first adoption slice.

Gate: deterministic output, refused double-finalization, target-specific ICE,
CSP/SRI and template suffixes; old-tab asset retention, update classification and
rollback. Integration must deliberately select its subject: a narrow generated
preview for source checks, and a finalized artifact for release/cache checks.
Neither silently inherits watch mode. Performance comparisons use finalized
artifacts, never broad development configuration.

### 5. Adopt in Golaberto, then Snapcards

Use Golaberto's player detail and directory, and Snapcards' list/detail/edit flow,
as acceptance surfaces. Record HTML/CSS edit-to-visible behavior, request waves,
streaming first paint, buffered SWR and release Lighthouse scores. Only then
change the normal launch defaults and update guides. Do not merge or release as
part of the spike work.

## Optional later work

If automatic in-page development updates become worthwhile, separate asset
location from revision identity in the existing manifest and feed revisions to
`planRelease`. Preserve `assetURL` for resolution, existing edit deferral/draft
recovery for restart, and current morph ownership. A notification is not proof
that all synchronized files form one coherent revision; do not grant development
cache admission based on it. This spike did not implement publication ordering,
notification transport or complete module-graph replacement.

Keep Calcite/pg_ivm, code-as-relations, and probability/cardinality optimization
outside this split. Their future portable/target-bound place is described in
[[acquisition-release]] and [[ssr-acquisition]].
