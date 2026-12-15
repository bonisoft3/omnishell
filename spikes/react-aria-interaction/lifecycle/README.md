# Scoped announcement and pending-close candidate

Status: isolated upstream-sized candidate; sampled qualification passes. Default baseline still fails. No production adoption or installed-package modification.

Run from the parent directory:

```sh
npm test
npm run test:lifecycle-candidate
npm run test:lifecycle-strict
```

The first command exits 1 against unchanged dependencies. The latter commands exit 0 in the recorded runs. [[../results.json|Baseline]], [[results-candidate.json|production candidate]] and [[results-strict.json|development StrictMode candidate]] preserve separate outcomes. The same assertions run across variants. The candidate's changed ownership policy permits shared empty announcer infrastructure to remain for the tab; obsolete messages belonging to a removed component must disappear and pending messages must not arrive later. This policy also applies to the baseline comparison.

## Two narrow changes

[[patch.mjs]] transforms three pinned ESM files only while esbuild bundles the candidate. Every source hash and replacement count is checked; both component and full-browser builds must see all three transforms. The exact lock resolves React Aria Components 1.22.1 to react-aria 3.53.1 and react-stately 3.51.0. No custom input key handlers, blur reducer, singleton destruction, or application-level dismissal workaround is introduced.

**Closing a queued opening.** `useComboBoxState.closeMenu` previously called `triggerState.close()` only if the closure's captured `triggerState.isOpen` was true. The candidate retains that conditional for saving the visible collection, but always requests close. Existing `useControlledState` tracks the latest requested value in a ref, so a close can cancel an opening queued before a new render exposes it. A close against an already-closed value remains deduplicated there. This moves one existing call; it introduces no second focus or keyboard state.

**Announcing on behalf of an owner.** The current public `announce` API returns no cancellation handle; `clearAnnouncer`/`destroyAnnouncer` operate globally. Those APIs cannot express removing A while retaining B's messages. The candidate adds an optional fourth `AbortSignal` argument to `announce`. A pending 100 ms first-message timer registers cancellation; when it fires normally, that listener is removed. An inserted message owns its removal timer and abort listener, both released when the message expires or its owner aborts. Only that message is removed. The global logs and other owners' messages are untouched.

`useComboBox` creates a fresh AbortController during effect setup, passes its signal at its three existing announcement sites, and aborts during cleanup. The controller belongs to that particular setup: development StrictMode cleanup/setup replay obtains a new controller rather than reusing an aborted one. Ordinary options admission does not replace the mounted owner or its draft.

The proposal changes a public signature conceptually, but this experiment transforms compiled ESM only. A publishable upstream contribution still needs corresponding TypeScript API/source changes, upstream tests and review; this file is not a published package patch. Unrelated users of `announce` without a signal keep their existing semantics.

## Outcomes

| Gate | Unchanged baseline | Candidate | Candidate, development StrictMode |
| --- | --- | --- | --- |
| Draft, caret, focused input survive options admission | Pass | Pass | Pass |
| Highlight/typing and synthetic composing Enter make no write | Pass | Pass | Pass |
| Ordinary Enter writes once; external choice has no echo | Pass | Pass | Pass |
| Immediate input then unmount preserves outside focus | Pass | Pass | Pass |
| Already-open unmount cancels delayed owner message | Fail | Pass | Pass |
| Remove A before its first announcement; B announces/commits | Fail: A message arrives | Pass | Pass |
| Remove A after its announcement; B announces/commits | Fail: A message remains | Pass | Pass |
| Same-task input then programmatic focus departure | Fail: popup opens outside focus | Pass | Pass |
| Rapid Tab | 12/12 | 12/12 | 12/12 |
| Rapid Shift+Tab | 12/12 | 12/12 | 12/12 |

In the pending case, baseline logs become `2 options available.1 option available.` after removing A and opening B. In the already-delivered case, baseline retains `1 option available.2 options available.`. Both candidate cases retain only B's `2 options available.`. B then selects `boreal` exactly once with row key `j2`; dispatching Enter on A's detached input produces no write. This exercises the existing output revocation/disposal path as well as message ownership.

Shared logs remain after all roots unmount, intentionally. The candidate's open-disposal assertion checks empty message contents after the delay. The test does not redefine retained global infrastructure as a leak or claim that every React Aria global service is component-scoped.

The production candidate component bundle is 432,365 bytes / 130,903 bytes gzip, compared with the current baseline's 431,871 / 130,792: 494 added minified bytes and 111 added gzip bytes. Development StrictMode measurements are recorded separately and are not production cost figures.

## Qualification limits

The focus failure is a **synthetic same-task contract test**: a native value setter plus dispatched InputEvent is immediately followed by programmatic focus on `before`. Both baseline and candidate passed sampled real Playwright Tab/Shift+Tab sequences. These results do not establish that baseline fails ordinary rapid human keyboard navigation, nor do 12 successful samples establish reliability across scheduling, browsers or devices.

Development StrictMode runs exercise React's actual setup/cleanup replay under the existing Omnishell/SES fixture. They do not cover every React lifecycle feature, initially-open SSR handoff, Offscreen behavior or concurrent render suspension. The three announcement sites are routed to an owner, but only Chromium's observed count-announcement path is behaviorally checked; VoiceOver focus/selection announcement behavior and real native IME remain unqualified.

Listener counts retain the limitations in [[../README]]: explicit global add/remove observations are not a complete memory or event-listener audit. SSR/input handoff, broad accessibility qualification, domain validation beyond this fixture and packaging as a production native component remain separate gates. The default `npm test` remains intentionally failing until an accepted dependency correction or ownership policy is adopted.
