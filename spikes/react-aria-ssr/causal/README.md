# Early-focus causal probe

The initial [[../README]] test unnecessarily pressed End after filling `Cir`. On this macOS Chromium host, End starts document scrolling. The failure was attributed too broadly to hydration. Ordinary real typing after hydration passes with the official focus-state handoff.

Run from the parent spike directory:

```
node causal/run.mjs
node causal/run.mjs --patched
node causal/run.mjs --stable
node causal/run.mjs --no-end
node causal/run.mjs --patched --no-end
```

These are diagnostics, not assertion suites. They record official state and writes immediately around the key sequence, without sleeps. The main suite retains the actual-character assertions. The default diagnostic deliberately retains End to reproduce the failure. The baseline source/dependency installation is unchanged; esbuild instruments modules in memory. `--patched` additionally applies the exact hash-pinned lifecycle helper copied from commit `900be369f7`, `spikes/react-aria-interaction/lifecycle/patch.mjs`. Its three touched modules are asserted by that helper. `--stable` moves the defaultFilter function outside render; admitted options already retain identity throughout this no-admission sequence.

| Variant | Early Enter | Ordinary Enter |
|---|---|---|
| Original End sequence | No commit | `cirrus` |
| End + lifecycle candidate | No commit | `cirrus` |
| End + stable filter function | No commit | `cirrus` |
| Actual character, no End | `cirrus` | `cirrus` |
| Actual character + lifecycle candidate | `cirrus` | `cirrus` |

The `baseline-stable.json` trace records document scroll positions 3, 11, 20, 33, 45, 55, 62 with the input still active. At the actual official Enter shortcut, state is open and focused with input `Cirr` and collection `['cirrus']`, but focusedKey is null. The setter stack identifies the clearing transition:

```
useCloseOnScroll.onScroll
→ useOverlayPosition onClose
→ useComboBoxState.commitValue
→ commitSelection
→ closeMenu / triggerState.close
→ onOpenChange(false)
→ selectionManager.setFocusedKey(null)
```

ArrowDown set `cirrus` first. The intervening scroll-close removed it. Closing also resets lastValue to the selected item's empty text; the controlled draft remains `Cirr`, so the input-value effect opens the menu again. Thus Enter sees an open popup without a highlighted item. The collection still contains `cirrus`; no admission/options identity change caused the failure. Stable defaultFilter identity did not change it. The lifecycle candidate changes queued close behavior and announcer ownership, but does not change this scroll contract.

The normal no-End trace reaches official Enter with focusedKey `cirrus` and commits once. This qualifies the bounded ordinary early-typing handoff, not all possible scrolling interactions. The saved original failing probe remains useful evidence; no custom keyboard, scroll suppression, synthetic focus event or timing workaround was introduced.

Sources: pinned `react-aria/dist/private/overlays/useCloseOnScroll.mjs`, `overlays/useOverlayPosition.mjs`, `combobox/useComboBox.mjs`, and `react-stately/dist/private/combobox/useComboBoxState.mjs`, `selection/useMultipleSelectionState.mjs`. The instrumented setter stack and input-effect traces are in the adjacent JSON outputs. Instrumentation may affect timing; the final uninstrumented full suites independently pass with and without the lifecycle candidate.
