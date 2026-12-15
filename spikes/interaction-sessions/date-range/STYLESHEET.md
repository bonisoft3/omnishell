# Upstream stylesheet on live Dispatch

Status: isolated browser measurement; no host, app, or platform file changed.

[[stylesheet-probe.mjs|The probe]] opens `https://localhost:27073/dispatch` in
a fresh Playwright context, blocks its service worker to keep the context
ephemeral, and injects the pinned `@ui-sdk/web` `browser/web.css` only into
that page. It waits for every rendered Dispatch `.lede` and
`.writing-card-heading` to have their screen styles, then for two stable
animation frames, before making a same-page before/after comparison.

```sh
pnpm test:stylesheet
```

[[stylesheet-results.json|The Chromium measurements]] use a 1440×1000 viewport and the beta.25 stylesheet (89,537 bytes, 13,200 gzip).

## Dispatch result

The [[stylesheet-baseline-closed.png|baseline trigger]] already inherited the SDK spacing token and used a 6px gap. Its 197.44×51.58 CSS pixel box and centered alignment persisted during both injection runs. The dialog opened in both the [[stylesheet-raw-open.png|raw]] and [[stylesheet-scoped-open.png|scoped]] captures.

The probe also creates an ordinary button with `data-slot="button"` outside `#app`. [[stylesheet-raw-closed.png|Raw CSS]] changed its display from `inline-block` to `inline-flex` and its height from 21px to 32px. [[stylesheet-scoped-closed.png|Native scope]] preserved the outside button’s display, height and empty spacing token. The existing application styling supplies the trigger’s token before injection, so this page can measure outside reach but cannot establish how an unstyled root acquires tokens.

## Calendar screenshot correction

[[date-range.png|The range screenshot]] is not a polished upstream default.
The default renderer writes literal `‹`/`›` button text inside a wrapper `div`
around Previous, heading, and Next. The calendar stylesheet lays out direct
grid parts but gives that wrapper no header layout, while also supplying arrow
icon treatment. The observed doubled, vertical arrows are therefore a pinned
renderer/markup-and-stylesheet composition failure. The range behavior tests
remain valid; the screenshot cannot support a finished-presentation claim.

Meaningful adoption needs an explicit global-style owner, a review of existing
element and `data-slot` selectors, a pinned stylesheet plus visual regressions,
and compatibility checks against generated markup. This run makes no universal
safety or visual-parity claim.
