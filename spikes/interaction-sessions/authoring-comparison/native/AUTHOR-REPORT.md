# Native author report

Status: complete frontend fixture. Preview: http://127.0.0.1:4311.

Started **2026-11-29T18:29:56Z**. Finished **2026-11-29T18:38:57Z**. Elapsed **9 minutes 1 seconds**, within the 25-minute budget ending 18:54:56Z. No delegation, feedback requests, coordinator repairs, or inspection of other comparison applications.

## References consulted

Paths are relative to the worktree root, in first-use order:

1. `AGENTS.md`
2. `plugins/omnishell/spikes/interaction-sessions/authoring-comparison/BRIEF.md`
3. `plugins/omnishell/spikes/interaction-sessions/authoring-comparison/events.json`
4. `plugins/omnishell/README.md`
5. `plugins/omnishell/GUIDE.md`
6. `plugins/omnishell/REFERENCE.md`
7. `plugins/omnishell/docs/index.md`
8. `plugins/pronto/PHILOSOPHY.md`
9. `plugins/pronto/bundle/bundle.ts`
10. `apps/shadcnui/shell/screens/combobox.html`
11. `apps/shadcnui/shell/index.html`
12. `apps/shadcnui/shell/shell.json`
13. `plugins/omnishell/docs/native-capabilities.md`
14. `plugins/omnishell/interpreter/host-dom.js`
15. `plugins/pronto/docs/interaction-components.md`
16. `apps/shadcnui/shell/boot.js`
17. `apps/shadcnui/shell/screens/command.html`
18. `plugins/omnishell/interpreter/screen.js` (handler loading contract)
19. `plugins/omnishell/interpreter/data-sync.js` (type-carrier requirement)

The combined first documentation read exceeded tool-output limits; the binding reference and docs index were subsequently read separately. An attempted `apps/shadcnui/shell/screens/dialog.html` read found no such file. No forbidden linked examples were opened. Only Playwright's installed package and metadata were used from the available comparison tooling directory.

## Implementation choices

The current terminal owns rendering and application state. Three tab-local tables contain the supplied eight events with their original IDs, one filter row, and four city choices. Restricted machine assignments own search, genre toggles, saved-view selection, and reset. Four confined Jessie handlers derive visibility/counts, toggle saved state, invert genre flags, and commit a city. The derivation writes only changed values and terminates when those values agree.

Native HTML popovers and dialogs own top-layer lifecycle, Escape, modal containment, and ordinary invoker focus return. A narrowly scoped trusted host-DOM module handles city Arrow/Home/End focus, autofocus on popup opening, edited input property synchronization, and a focus destination when a dialog's invoking saved card has disappeared. It does not filter events, maintain application state, replace markup, or render components.

The packaged interaction documentation was consulted first before implementing selector behavior. Its authoring surface assumes CUE generation and generated projection entities. For this expressly frontend/shell fixture, a native searchable popover, normal data-live city query, pure commit handler, and bounded focus adapter provided the required behavior without building a full CUE project.

The visual design is original HTML/CSS: acid yellow on near-black, oversized editorial typography, an orbital emblem, and colored geometric concert posters. All artwork and typography remain available offline. No React, Vercel UI SDK, external fonts, image service, new external dependencies, or additional renderer. Verification uses the available pinned Playwright **1.61.1**. Builds use the existing checkout's pinned bundler configuration.

## Friction and corrections

- A minimal hand-authored shell manifest initially failed with “a type table is required, as carriers or types.” The guide's screen vocabulary did not expose that fixture bootstrap requirement. Added the standard type/carrier metadata from the allowed shadcnui reference manifest.
- Native input value attributes do not reset dirty input properties. The browser check caught the search text remaining after results reset. The host boundary now synchronizes value-attribute changes to the input property.
- Closing a dialog after unsaving its final visible card left focus in the now-closed dialog. The host boundary now returns focus to the saved-view control in that case; ordinary closes preserve native invoker return.
- `check handlers` initially required `shell/shell.yaml`, although bundling reads JSON. A relative symlink makes both tools read one canonical manifest.
- `check markup` and `check aria` could not run because the checkout's Deno node_modules resolution lacks `linkedom`. No shared dependency installation or framework modification was performed. This is an uncompleted static gate, not a claim that those checks pass.
- Bundling succeeds with existing warnings about a Mecha package version/import-map address and an unused Apache Arrow CLI entry. These did not produce browser errors.

## Verification

The latest source was rebuilt after the last UI changes. Browser checks passed with no captured JavaScript errors:

- All eight original event IDs render initially.
- Artist/title search updates while typing; unmatched search shows an explicit empty state; reset restores both results and the input property.
- Searchable city popup filters its choices; ArrowDown and Enter select Berlin; mobile selection of Porto works; unmatched city search displays its own empty state.
- Electronic and Jazz can be selected together; combined city/genre filters can yield an empty state; clearing restores all events.
- Card saves and dialog saves update the shared saved count; saved-only view agrees; unsaving its final event produces the empty state and a zero count.
- Native dialogs open, remain open while their card leaves the saved view, close with Escape, return focus to the existing invoker, and use the saved-view control when the invoker was removed.
- Desktop viewport 1440×1000 and mobile viewport 390×844 were exercised. Mobile document width does not exceed viewport width. City popup and dialog screenshots were visually inspected.
- `check handlers`: **4 modules loaded, 0 findings**.

`verify.mjs` and `mobile-check.mjs` retain the interaction checks. `check.mjs` captures the desktop smoke view. Screenshots are `desktop.png`, `mobile.png`, `mobile-city.png`, and `mobile-dialog.png`. The production-style standalone bundle is approximately 3.39 MB, with no backend cluster.

## Limits

No backend or reload persistence, as requested. Tested in the supplied Playwright Chromium, not other browser engines or assistive technologies. The selector uses native buttons inside a searchable popover rather than claiming the complete ARIA combobox pattern. Native command buttons, popovers, and CSS anchor positioning require a current browser. Full CUE generation, schema identity, server deployment, and unavailable markup/ARIA static checks are outside the completed verification.

Build and serve commands are in [[README]]. The preview server remains running on port 4311.
