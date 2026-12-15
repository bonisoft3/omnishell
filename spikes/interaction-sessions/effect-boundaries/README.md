# UI SDK interaction effect boundaries

Status: evidence spike, not a renderer contract. It supports [[../../../docs/terminal#Declared host DOM ownership|the renderer contract]], but does not monitor production DOM. Run `npm test` here while the current `ui-sdk` app is available at `https://localhost:27073`, or set `EFFECT_BOUNDARY_BASE_URL`.

The probe deliberately reuses the maintained, pinned `@playwright/test` installation from [[../../../components/ui-sdk/package.json|the SDK component package]]; it does not declare a second dependency. Provision that package first with `pnpm --dir ../../../components/ui-sdk install --frozen-lockfile`.

The probe observes the entire document through startup, mention query/accept/removal, dialog open/query/select/close, dispatch-to-notes screen suspension, and the mobile field-notes dialog. It labels mutation location as `editor`, `token-support`, `combobox`, `dialog`, or `document`; location is not proof of the writer. Startup records the complete shell boot only as an observation. The controlled startup baseline instead checks the four currently registered SDK stylesheet services and then requires an idle document after both package-ready markers exist. The suspension stage is intentionally reported separately from SDK structural conformance: it verifies adapter cleanup (the hidden screen loses `data-package-ready` and its popup closes), while the screen swap remains shell-owned.

## Observed current profile

The token structural root is the authored `ui-token-input-editor` (`#dispatch-composer-editor` or `#fieldnotes-composer-editor`). Accepting a mention adds its token host and rendered token below that editor. The sibling `ui-trigger-menu` is SDK presentation support, but is not part of that structural root: query only changes its authored content and attributes. The conformance policy permits structural changes only below the editor during the editor stages, apart from the named document announcer service.

The combobox has no structural option-list grant. The authored `ui-combobox-list[data-live]` is populated by the host incremental-view renderer; SDK changes its accessibility and visibility state. A controlled query runs after the list is loaded and before selection, so it causes no host write; the probe requires its item signature and child-list mutation stream to remain unchanged. This characterizes that phase only: an observer cannot attribute a concurrent list mutation to SDK or IVM. The current dialog, backdrop, combobox content, and option popup stay below their authored `ui-dialog`/`ui-combobox` roots. There is no generated hidden input and no current portal.

## Ownership limits

The contract has one owner for each node, operation, and attribute; the probe does not relax that rule. In particular, a `data-live` location is not an SDK exception, and the negative case rejects a structural option insertion even if it is labelled as a live-region mutation. The combobox selection stage intentionally combines an SDK selection with the host's assignment-row rendering, so its structural records are reported but not used to assign a writer. The isolated query stage is the evidence for the narrower claim: with no host update, SDK filtering leaves the option-list structure intact.

The SDK has named document effects: it registers `head > style#ui-sdk-web-1`, `#ui-sdk-token-input`, `#ui-sdk-hidden`, and `#ui-sdk-popover-reset`; on first announcement it appends persistent `body > div[data-ui-sdk-announcer]`. A modal dialog adds/removes `inert` only during its open/close lifecycle on nodes that existed before opening and are outside the modal content/backdrop, and temporarily sets `html.style` to exactly `overflow: hidden; scroll-behavior: auto;`. It restores focus to its trigger after close. Focus, selection, and scrolling are reported separately from structural ownership. The test rejects injected arbitrary outside-node, option-list, inert-target, and focus-target cases. It only covers the exercised stages; it does not prove writer attribution or exhaustive SDK behavior. This is probe-only conformance instrumentation, not a production runtime observer.

At the current 390 x 844 touch-mobile composition, dialog presentation remains `dialog`; its content and backdrop remain under `ui-dialog`, and no `ui-dialog-viewport` is created. The upstream optional `presentation="sheet"`, `container`, `inline`, non-default `modal`, `persistent-elements`, `initial-focus`, and `final-focus` modes are therefore outside this qualified profile: they can change roots, document effects, or focus destination.

## Execution evidence

On 2026-11-29, `npm test` exited 0 against the live local app: the end-to-end mutation probe passed in 2.2 s and the injected negative policy case passed. `npm run probe` prints the per-stage mutation records, summaries, focus, selection, scroll, document styles, document children, and mobile presentation for review.
