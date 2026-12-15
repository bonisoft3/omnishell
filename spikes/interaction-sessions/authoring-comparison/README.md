# AFTERHOURS authoring comparison

Status: completed single-trial pilot. No production adoption decision.

**A fresh author adopted the Vercel Web Components surface and produced a polished, working Omnishell app without coaching.** This trial does not show a speed advantage or visual parity with React. Current Omnishell also produced a polished, complete app; it was not an uninspired baseline.

[[report.html|Open the visual comparison]] · [[BRIEF|Shared brief]] · [[PROTOCOL|Method]] · [[evidence/RUBRIC|Predeclared evaluation rubric]]

## Results

Three fresh agents inherited the same model/effort without conversation history. They received the same music-event brief, eight-event dataset, and 25-minute maximum authoring allowance. Authors chose when to stop; this was an equal ceiling, not equal actual time. Each worked in a separate directory. No mid-run product coaching or coordinator repairs were supplied. Framework-specific locations/tooling were supplied up front. The coordinator checked the submitted pages without changing their app source.

| Arm | Author elapsed | Independent checks | Blind visual preference | Implementation |
| --- | ---: | ---: | --- | --- |
| Current Omnishell | 9m01s | 7/7 | Third, close to SDK | Native popovers/dialogs, restricted machines, four pure handlers, custom focus/keyboard adapter |
| Omnishell + Vercel SDK | 11m56s | 7/7 | Second, close to current Omnishell | SDK combobox/dialog/input, five pure handlers, property/event bridge to declared forms |
| React ecosystem | 11m50s | 7/7 | First | React, Radix Dialog/Popover, cmdk, Lucide, local fonts and procedural SVG artwork |

Independent checks exercised initial events; artist search, empty state and reset; keyboard city search; genre union and clear; saved counts and saved-only/unsave; details/save/Escape/invoker focus; and mobile filtering/dialog/saving with no horizontal overflow. All 21 cases passed without page/console errors. Captures used 1440×1000 and 390×844. The narrow viewport check is desktop Chromium at mobile width, not physical touch-device qualification.

Evidence: [[evidence/native-independent-results.json|current Omnishell]], [[evidence/sdk-independent-results.json|SDK]], [[evidence/react-independent-results.json|React]]. [[evaluate.mjs|The coordinator's checks]] use the same actions/data assertions with selectors adapted to each author's markup. Author self-tests are additional evidence, not the basis for the 7/7 results.

## Did the LLM adopt the new surface?

Yes, under the stated discovery condition. The SDK author read the package's public agent/component documentation, selected actual `ui-combobox`, `ui-dialog`, and `ui-input` components, and styled them freely. It did not recreate their keyboard, focus, or popup logic. [[sdk/host.js|Its 1,090-byte application bridge]] transfers SDK value events into declared Omnishell forms after cancellation checks, admits model values through quiet properties, and closes popups on suspension. The five application handlers return updates; cards remain Omnishell-owned `data-live` structures. No React or alternate application renderer was smuggled into this arm.

The current-Omnishell author also succeeded. [[native/shell/hatches/focus.js|Its 1,451-byte host adapter]] implements city arrow/Home/End navigation, popup autofocus, input-property synchronization, and a focus destination when an invoking card disappears. Its four pure handlers own application decisions. The native selector is a searchable button popover, not a claim of the complete ARIA combobox pattern.

These adapters are nearly the same line count (27/28 lines as counted in the artifacts). The difference is responsibility: the SDK bridge wires events/data; the native adapter also implements interaction behavior. This is evidence for reusable library behavior, not a large demonstrated reduction in app source. Both still write application-specific filtering/count derivations. [[evidence/source-stats.json|Raw file statistics]] include build/config/generated material and must not be compared as complexity totals; the SDK arm includes a generated vendor bundle.

## Where the friction remained

Both Omnishell authors inspected framework source/tests to discover the minimal shell manifest's carriers/types, local data, routes and host configuration. The SDK author also corrected a missing shell base URL. The SDK component docs were understandable but long enough that whole-file reads were truncated; targeted sections were more effective. Quiet `.value` admission versus event-emitting controller operations required attention.

The native author repaired dirty-input reset and focus after an invoking card disappeared. The SDK author waited for asynchronous host installation before testing input, rather than treating visible cards as the readiness boundary. The React author corrected a cmdk accessible-label assumption and a Fontsource import. These are author-reported discovery costs, not an independently instrumented count of every tool call.

The native author's confined-handler check passed, but markup/ARIA CLI checks were blocked by missing `linkedom` resolution. The full Pronto/Sayt gates were not part of this terminal-layer trial. We did not change shared dependencies to repair that environment. The React author reported an accidentally created empty temporary file that was immediately removed; no framework or other arm source was changed.

Author reports: [[native/AUTHOR-REPORT|current Omnishell]], [[sdk/AUTHOR-REPORT|SDK]], [[react/AUTHOR-REPORT|React]].

## Visual result

A separate fresh reviewer saw anonymized screenshots, the brief and the rubric, with no source, author reports or framework mapping. [[evidence/BLIND-REVIEW|The blind review]] ranked panel 3 (React), panel 1 (SDK), panel 2 (current Omnishell). Confidence was moderate overall and low in separating the two Omnishell versions. All were judged credible, intentionally art-directed apps.

React's strongest advantages were varied artwork, typography and clean event-information hierarchy. SDK balanced editorial impact and browsing density. Current Omnishell had the strongest nighttime atmosphere and fastest access to discovery controls in the first mobile screen. The reviewer preferred React's larger readable mobile cards but noted the much longer scroll. Those are design choices and tradeoffs; this pilot does not establish a renderer-imposed visual limit.

The reviewer did not assess dialogs or interactive states; the coordinator captured dialog screenshots and tested their behavior separately. No screenshot score establishes screen-reader behavior, contrast conformance, performance or exhaustive accessibility parity.

## What this establishes—and what it does not

- The surfaced SDK integration is learnable enough for this fresh author to deliver the specified app unaided, while retaining the tested application ownership boundary.
- It did not improve elapsed completion time over current Omnishell, and did not win the blind visual comparison against React.
- This trial contradicts the expectation that current Omnishell must produce an uninspired simple app. It does not invalidate earlier struggles on larger or harder apps.
- The SDK author was explicitly told the library exists and given its docs/host reference. Natural discovery from only “build a gorgeous Pronto app” remains untested.
- One author per arm cannot establish typical outcomes, reliability or causal differences. We did not force authors to spend all 25 minutes polishing.
- This is shell/terminal authoring, not full CUE generation, native DivKit, M-SSR adoption, release engineering, large dynamic collections or assistive-technology qualification.

The practical next step is packaging the established value/admission/commit boundary and exposing it in the normal authoring entry point. The strongest remaining discoverability test would then give a fresh author only the ordinary Pronto brief/docs, without naming the SDK. Richer visual recipes/assets are also a plausible way to close the observed craft gap; another expression language is not justified by this result.

## Reproduce and inspect

Each arm has independent build/serve instructions: [[native/README]], [[sdk/README]], [[react/README]]. Preview ports are 4311, 4312 and 4313 respectively. The source remains in its submitted form.

From this directory, with those previews running:

```sh
node capture.mjs
node evaluate.mjs
node source-stats.mjs
```

[[capture.mjs|Capture]] writes fresh-context screenshots and ARIA snapshots. [[evidence/STARTS.json|Recorded starts/deadlines]] preserve the authoring window. [[events.json|The dataset]] and [[BRIEF|brief]] were shared unchanged.
