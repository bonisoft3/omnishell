# AFTERHOURS — SDK author report

Status: complete frontend fixture. The implementation contract and run instructions are in [[README]].

## Timing

- Start: 2026-11-29 18:30:10 UTC.
- Budget deadline: 2026-11-29 18:55:10 UTC.
- End: 2026-11-29 18:42:06 UTC.
- Time spent: 11 minutes 56 seconds (within the 25-minute budget).

The work stayed within the assigned `sdk` directory. No other comparison arm, prior authored app, booking page, screenshots, catalogue, or results were inspected. No delegation or coordinator repair was used.

## References consulted

First-use order, with related files read in the same batch grouped together. Some large references were initially truncated by tool output; subsequent reads targeted the relevant sections.

1. [[../../../../../../AGENTS.md]], [[../BRIEF]], and [[../events.json]].
2. Omnishell [[../../../../README]], [[../../../../GUIDE]], [[../../../../REFERENCE]], [[../../../../docs/index]], then Pronto [[../../../../../pronto/PHILOSOPHY]].
3. SDK `@ui-sdk/web/docs/agents`.
4. Integration references `host.js`, `lifecycle.js`, `lifecycle-plan.json`, `file-host.js`, `sdk-host.js`.
5. SDK component references `@ui-sdk/web/docs/components/combobox` and `@ui-sdk/web/docs/components/dialog`.
6. Pronto [[../../../../../pronto/bundle/bundle.ts]]; Omnishell source searches in [[../../../../interpreter/shell.js]], [[../../../../interpreter/screen.js]], and framework tests for tab-local configuration and route syntax.
7. Existing dependency pins in `package.json`.
8. Host lifecycle implementation [[../../../../interpreter/host-dom.js]], framework fixtures [[../../../../test/screen-harness.test.ts]], [[../../../../test/snapshot-store.test.ts]], [[../../../../../pronto/bundle/bundle_test.ts]], and [[../../../../test/check-markup.test.ts]].
9. Bundled entry [[../../../../../pronto/bundle/page.ts]] and SDK `@ui-sdk/web/docs/llms.txt`.
10. Local type/configuration references [[../../../../interpreter/fixture-types.js]], [[../../../../test/handoff-history.ts]], and [[../../../../test/served-adoption.test.ts]].
11. SDK `@ui-sdk/web/docs/components/input`; targeted form and local-store implementation reads in [[../../../../interpreter/screen.js]] and [[../../../../interpreter/data-sync.js]].

## Choices and ownership

`@ui-sdk/web` 0.1.0-beta.17 supplies combobox, dialog, and input Web Components. Combobox provides option filtering, keyboard navigation, selection, and popup lifecycle. Dialog provides modal ownership, dismissal, focus trapping, and focus return. Input emits per-keystroke value changes, making the search bridge simple. Existing pinned SDK patches are used unchanged.

Omnishell supplies all application rows, card templates, subscriptions, mutations, and pure confined handlers. A pure fold computes visible-event flags, saved totals, and filter summaries; it writes only changed values so the reactive cycle settles. Save and genre buttons use declared click handlers. Search and city changes cross [[host.js]] into hidden, declared update forms. The host mirrors accepted data back into SDK properties and closes transient SDK interactions on teardown. It does not render application DOM or derive application decisions.

No React or alternative renderer is present. The engine's supplied vendor-modal ownership opt-out is declared on SDK dialog content. No framework source was changed.

The art direction uses warm paper, black typography, acid yellow, orange, and eight CSS concert posters using the supplied event colors. System fonts and self-contained CSS shapes remove asset-loading dependencies. A four-column desktop grid becomes two columns at 390px.

esbuild 0.28.2 bundles SDK imports into the trusted host module; the prescribed Pronto bundler creates a 3.74 MB self-contained HTML page. Playwright 1.61.1 performs browser verification. All packages come from the existing pinned host installation; none were added.

## Discovery, errors, and custom logic

The SDK docs make the Web Component composition and non-bubbling `valuechange` events clear. They are lengthy: reading entire component files produced truncated output, so heading searches and targeted sections were more useful. The distinction between quiet `.value` assignment and event-reporting controller methods matters for avoiding a bridge feedback loop.

The frontend-only Omnishell bootstrap needed source/test inspection for `local`, `seed`, carrier definitions, route files, and host declarations. The first build omitted the entry's `/shell/` base, producing a missing `shell.json` request; adding the base fixed it. Fragment navigation then needed root-qualified `/#discover` rather than a base-relative fragment.

The first automated input check ran as soon as cards existed, before asynchronous shell startup had finished installing the host bridge. Verification now allows bootstrap to settle before interacting. Subsequent input tests, including sequential typing, pass. This is a test synchronization limitation; initial SDK/Omnishell mounting remains asynchronous.

The bundler emits existing warnings about an experimental command, an import-map package address, a versionless linked package, and a missing optional Arrow CLI binary. The build succeeds. No runtime errors were reported in the final browser checks.

Application-specific interaction logic is confined to five pure handlers: save, genre toggle, saved-view toggle, reset, and the filtering/count fold. There is no custom keyboard, focus, popup, or dialog implementation.

## Verification and limits

Verified in Chromium at 1440×1000 and 390×844:

- All eight supplied event IDs render; artist/title search updates as typed.
- No-match state and reset restore the full lineup and clear search.
- City search, ArrowDown/Enter selection, All cities selection, and city no-match feedback work.
- Multiple genres combine with visible pressed states; reset clears them.
- Saving, unsaving, saved totals, and saved-only results agree.
- Event information and save actions work in dialogs.
- Escape returns focus to both poster and title triggers; Tab remains inside the dialog.
- Unsaving an open event while in the saved view removes its row and leaves the page usable.
- Empty saved view shows the explicit empty state.
- The discovery anchor works despite the entry base.
- Mobile document width is exactly 390px for a 390px viewport, and mobile city/dialog controls operate.

Screenshots were visually reviewed for desktop, mobile, and dialogs. [[verify.mjs]] and [[keyboard-check.mjs]] retain the checks. The preview server is left running on http://127.0.0.1:4312.

No required behavior is knowingly incomplete. This is intentionally tab-local: reload resets saved events and filters. No backend, checkout, deployment, or account features exist. Firefox, Safari, real touch hardware, screen-reader output, and reduced-motion system settings were not exercised. The patch set itself was supplied and was not audited during this authoring session.
