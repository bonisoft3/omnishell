# Vanilla scheduler lifetime boundary

Status: isolated upstream-sized candidate for queued-event fencing; not adopted. The unchanged default `npm run test:disposal` still fails, and rapid dismissal remains a separate adoption blocker.

The experiment targets `@zag-js/vanilla` **1.49.0** with unchanged `@zag-js/combobox` **1.49.0**. [[patch.mjs|The checked patch]] changes four lines and removes two in the compiled vanilla machine: capture the existing replacement-tracker identity when enqueueing, verify it before delivery, replace the tracker at stop, and mark the machine stopped before cleanup starts. It adds no generation counter, new cancellation library, timer or keyboard handler.

Run from the parent spike directory:

```sh
node vendor-lifetime-boundary/run.mjs
node vendor-lifetime-boundary/run.mjs --scheduler-only
node vendor-lifetime-boundary/run.mjs --combined-only
```

[[run.mjs|The harness]] reuses [[../vendor-focus-patch/browser.js|the isolated combobox fixture]]. The candidate is applied only by an esbuild loader in memory. The loader verifies the pinned source SHA-256 and exactly one patched vanilla module; combined mode also verifies the previously tested combobox focus patch. Installed dependencies, production adapter, package pins and default qualification scripts are unchanged. Recorded environment is Node v26.10.0, Darwin arm64 and Chromium 149.0.7827.55.

## Baseline qualification remains red

Before patch testing, `npm run test:disposal` was rerun against actual SSR, Omnishell and SES. It exited **255** on the existing assertion. Immediately after stop: focus `before`, zero announcers, zero subscriptions, zero writes. After two frames: focus `combobox:omnishell-zag-1-j1:input`, two recreated announcers, zero subscriptions and zero writes. There were no page errors. The gate and its expected assertions were not edited, skipped or converted into passing expectations.

## Reusing an existing cancellation identity

`createReplaceTracker()` already owns a map of current replacement tokens. A send with `replaces` claims a token; superseded jobs are dropped at delivery. The existing vanilla service keeps this tracker for its lifetime but previously never replaced it at stop.

The candidate captures `this.replaceTracker` before enqueueing. Delivery requires both Started status and the same tracker object. `stop()` sets Stopped before cleanup and installs a fresh tracker. A job from the old lifetime cannot be made current again merely by calling `start()` before its microtask runs. This addresses the earlier Started-only guard's failure without adding a parallel epoch mechanism. Same-lifetime replacement semantics remain the original upstream behavior.

[[scheduler-fixture.js|The widget-independent scheduler fixture]] and [[scheduler-results.json|its observed output]] show:

| Case | Baseline | Tracker boundary |
| --- | --- | --- |
| Two same-lifetime records with the same `replaces` key | `latest` | `latest` |
| Queue `stale`, stop/start, queue `fresh` | `latest, stale, fresh` | `latest, fresh` |

This tests queue lifetime identity and preserves fresh work after restart. It does not claim complete UI support for reusing a stopped service: the upstream stop method also removes subscriptions, and this experiment does not rebuild that lifecycle.

## Queued jobs and already-scheduled effects have different owners

[[results.json|The baseline and scheduler-candidate observations]] cover these cases:

| Sequence | Baseline | Tracker boundary |
| --- | --- | --- |
| Queue OPEN, stop before delivery | Reopens, focuses input, creates two announcers | No reopen, no focus transfer, zero announcers |
| Queue OPEN, stop/start before delivery | Old OPEN executes in restarted instance | Old OPEN fenced |
| Focus/type input, stop in same task | Late effects and focus after stop | Queued input transitions fenced |
| Enter OPEN, then stop before focus RAF | Announcers removed; focus still moves | Announcers removed; focus still moves |
| Queue old OPEN, stop/start, deliver fresh OPEN | Fresh open possible | Fresh open possible; old job fenced |

The fourth row deliberately drains one microtask before stopping, and records the machine already open. Its focus callback is no longer a pending vanilla `send`. In the pinned combobox action, `setInitialFocus` calls `raf(...)` and discards the returned cancellation closure. The scheduler cannot retrieve that handle from the widget afterward.

The service owns its queued sends and registered effect cleanup functions. It does not own arbitrary future work created by actions that return no cleanup. `dom-query` already provides cancellable `AnimationFrame` and `raf` primitives, and `whenNode` retains cleanup for deferred setup. The missing boundary is registration of that cleanup with the action/state lifetime, not absence of a cancellation primitive. Monkey-patching global RAF or guessing widget blur behavior would cross that ownership boundary; neither was attempted.

## Combined disposal result does not solve navigation

[[combined-results.json|The combined run]] reuses [[../vendor-focus-patch/patch.mjs|the earlier isolated owned-initial-focus candidate]] together with the tracker fence. All five sampled disposal/new-lifetime cases pass their recorded checks: queued jobs are fenced, already-requested initial focus is cancelled, announcers stay absent after stop, and a new OPEN after restart still works. This is evidence for two distinct ownership corrections, not a scheduler-only cancellation claim.

Rapid-key samples remain separate:

| Variant/run | Tab: closed with expected outside focus | Shift+Tab: closed with expected outside focus |
| --- | ---: | ---: |
| Unpatched baseline in this run | 20/20 | 20/20 |
| Tracker boundary | 20/20 | 12/20 |
| Tracker boundary plus owned initial focus | 12/20 | 17/20 |

These are timing-dependent reproduction counts, not comparative success-rate estimates. The unpatched baseline happened not to reproduce the key race in this run; prior isolated evidence already reproduces it. The tracker-only failures still reclaim input focus. Combined failures preserve focus on the adjacent button but leave the popup open, because deferred outside tracking can miss the departure. The patches therefore do not establish safe rapid dismissal.

No sleep or frame delay precedes the key press: the runner waits only for the observable expanded attribute and presses Tab/Shift+Tab. Two frames afterward are an observation boundary. The baseline disposal gate runs separately; isolated output uses explicit `passes` fields and completing the runner is not a qualification pass.

## Assessment

There is a viable **narrow upstream-sized scheduler candidate**: reuse replacement-tracker identity to fence queued jobs across stop/start. Its current evidence includes generic replacement semantics and concrete combobox effects. It is not production-ready solely on these tests: other machines, cleanup code that attempts reentrant sends, and all deferred context callbacks have not been qualified.

There is no demonstrated general small scheduler-only fix for arbitrary vendor DOM effects. Already-scheduled actions must retain/register their existing cancellation handles, and rapid dismissal needs its own framework-commit/outside-interaction contract. The existing `whenNode` deferral deliberately allows mounting and reparenting; disabling it for this static fixture would not establish a general solution. Investigation stops at that precise boundary. No new dismissal workaround, production adoption or external issue/PR posting was added.

Exact upstream files read under the unchanged installed 1.49.0 packages: `@zag-js/vanilla/dist/machine.mjs` (`send`, `start`, `stop`, action/effect ownership), `@zag-js/core/dist/replace-tracker.mjs` (token replacement), `@zag-js/dom-query/dist/raf.mjs` and `when-node.mjs` (cancellation handles), `@zag-js/combobox/dist/combobox.machine.mjs` (unowned action RAF and context microtasks), and `@zag-js/utils/dist/timers.mjs` (other retained cancellation primitives). The patch's SHA-256 is rechecked against the installed original after the experiment.
