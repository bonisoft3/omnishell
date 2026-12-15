# Tabster against packaged focus ownership

Status: experimental. Physical option focus passes basic interaction checks; option-removal recovery and range selection remain unqualified. No production host changes.

The earlier [[../tabster/README|Tabster probe]] established navigation and restoration in a purpose-built screen. This experiment uses actual packaged combobox/multiselect machines and the normal Pronto bundle. It distinguishes preserving existing policy from preserving usable interaction.

| Host | Functional checks | Range-selection feature | Existing pointer-focus policy |
| --- | --- | --- | --- |
| Original package | 9/9 | Pass | 2/2 preserved |
| Restorer replacing pointer/focus handlers | 5/9 | Not working | 0/2 preserved |
| Original package plus Restorer | 9/9 | Pass | 2/2 preserved |
| Original combobox host plus Mover multiselect | 8/9; removal recovery fails | Not implemented | 1/2; deliberate physical option focus |
| Mover plus Deloser on the list | 8/9; removal recovery still fails | Not implemented | 1/2; deliberate physical option focus |

[[results.json|Recorded checks]] label policy assertions separately from functional assertions. A listbox can legitimately keep DOM focus on its container and use `aria-activedescendant`, or move DOM focus among options. The Mover candidate removes the virtual active-descendant presentation, makes options focusable and delegates arrow navigation to Tabster. Its failure to retain container focus is therefore an intentional policy change, not evidence of broken keyboard ownership. Both models must keep navigation and selection coherent. The generic checks accept either model and exercise arrow movement followed by Space selection.

The Restorer-only candidate is an incomplete integration: focus falls to the body after the combobox popup closes, and multiselect arrow navigation stops advancing the selection target. Those functional losses are distinct from merely choosing a different focus destination. They do not establish that Tabster is unsuitable.

The expanded suite records 60 browser observations: 47 pass and 13 fail across the candidates. Failures include deliberate policy differences and an optional range-selection feature, not only unusable interactions. The characterization command expects these recorded outcomes; success does not qualify every candidate for adoption.

Physical option focus passes Arrow/Space, disabled-option handling and Tab entry/exit/re-entry. The disabled test permits either skipping disabled options or focusing them without allowing selection. Shift+Arrow does not extend selection in this integration: Tabster moves focus, while the existing selection machine handles keyboard events at the virtual-focus owner. Losing that feature must be an explicit product decision, not an accidental consequence of replacing a focus adapter.

Removing the physically focused option leaves keyboard focus outside the list. The test allows one second for automatic recovery, then requires navigation and selection to work without manual refocusing. Adding the built-in Deloser with default list annotations does not resolve this concrete case. That is a failed integration candidate, not proof that Tabster cannot provide recovery. The original virtual-focus host keeps the container and passes the same test.

Tab checks use injected before/after sentinels around the list to isolate its traversal policy. They do not establish whole-page traversal, all layouts or assistive-technology parity. Existing policy-specific tests must not veto an alternative before its intended contract is defined.

[[size-results.json|Code sizes]] measure the original host, the combined experimental candidate source and its vendor bundle. The candidate includes both Restorer and Mover experiments, so its aggregate size is not a production replacement estimate. No compressed transfer or timing claim follows. The original host delegates keyboard semantics to machines; replacing its small focus adapter has not yet demonstrated a code-size simplification. Broader shared navigation requirements could change that tradeoff.

The wrapper exposes a test-only stop operation that aborts the host signal and calls its disposer. It removes the screen and observes external focus after 100 ms. This does not establish full shell teardown, all queued callback cancellation, SSR takeover or concurrent-widget isolation. The host remains DOM-capable.

## Reproduce

From this directory, run `npm ci --ignore-scripts --workspaces=false`, `mise exec -- npm run prepare:site` and `npm test`. Preparation copies the tracked packaged hotel into ignored `source/`, creates five independent bundles and leaves production dependency locks unchanged. Pass a mode name to `prepare.mjs` or `run.mjs` to target one candidate. A pinned esbuild step prebundles Tabster. Tests start and close ephemeral localhost servers and isolated Chromium pages.
