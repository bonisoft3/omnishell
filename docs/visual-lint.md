---
type: concept
title: Visual lint
description: The Playwright DOM checks and vision review over a rendered app — what each check needs to be sound, where it runs, and how shared checks change.
---

# Visual lint

Visual lint is the Playwright DOM checks and the vision review run over a
rendered page; [automated tests](automated-tests-battery.md) are the other
suite, running an app's Jessie modules with no page at all.

## What it checks

[`check-visual.ts`](../check-visual.ts) opens every route in `.pronto/shell/`
against the running app at phone, tablet, laptop and desktop sizes, waits for each to settle, and
runs the shared checks in [`src/lint/playwright/checks/`](../src/lint/playwright/checks/)
plus a placeholder scan of its own. Findings are `{severity, path, message}`,
and only `critical` fails the verb.

`SCREEN_GENERATED_FUEL` budgets additional route and viewport pairs.
Zero keeps phone and laptop on every resolved route and all sizes on the
first route. A positive integer adds that many pairs across the suite,
ranked by `BATTERY_SEED`. Increasing the budget preserves earlier pairs.
Unset or `max` covers the full matrix. Custom viewport lists and `--viewports=all` run in full.

`VISUAL_LANES` sets the positive integer limit on live pages (default four).
Use one when competing pages overload a shared test backend. This changes
scheduling only: routes, viewports, assertions and readiness deadlines stay
the same. Visual lint is not a load qualification.

| Severity | Checks |
|---|---|
| critical | `interactive-overlap`, `clipped-controls`, `horizontal-overflow`, `contrast` under the WCAG floor in each appearance `color-scheme` claims, console errors, placeholder leaks, a page that cannot open |
| major, minor | `touch-targets`, `clipped-content`, `focusable-invisible`, `constrained-images`, `viewport-bounds`, `focus-order`, `cls`, console warnings |

When a control is covered by a `fixed` or `sticky` bar docked to a viewport or
scrollport edge, `interactive-overlap` calls `scrollIntoView` (which honours CSS
`scroll-padding-*`), re-checks hit testing, and restores scroll positions; it
fails only if scrolling cannot uncover the control.

A placeholder leak is binding text (`{col}`) painted on screen, sampled every
frame from first paint and again once settled — the runtime twin of a static
placeholder rule that is [not built](../../pronto/PENDING.md#screens). A region
that shows braces on purpose says so with
[`data-verbatim`](../REFERENCE.md#structure).

Coverage is reported, not assumed. A route param no read filters on, or one no
row can fill, is a `critical` finding. A param comes from the seed for a local
table and from `/crud` for a server table. A route that renders `gone` or keeps
moving at the settle cap gets a `major` finding.

For viewer-owned rows, include `tests/visual-fixtures.json` in the integration
image with this declaration in `program.cue`.

```cue
build: project: targets: integrate: srcs: defaultGlobs: "visual-fixtures": glob: "tests/visual-fixtures.json"
```

The runner posts each write to `/crud` in order before resolving route
parameters. A named UUID is fresh per run and shared across rows. The runner
validates the entire file before writing and stops on the first refusal.
Earlier accepted rows remain in the test cluster.

```json
{
  "session": "passkey",
  "writes": [
    {"table": "add_target", "row": {"id": "{uuid:target}", "value": "example.invalid"}},
    {"table": "attestation", "row": {"id": "{uuid:proof}", "target_id": "{uuid:target}"}}
  ]
}
```

Use `"passkey"` to register a fresh member through `/auth/register/*`, or
`"guest"` for a new guest. Omit `session` to use the app’s
`tests/visual-session.ts` when present, otherwise the default guest. Apps
that disable guests require a passkey or a custom session. Include the
TypeScript file explicitly alongside the JSON for custom onboarding. Choosing
a session in both files is an error. The writes, param reads and browser
share one identity.

**Settled** means no DOM mutation, no moved box, no image loading and no finite
animation running for 100 ms, capped at 2.5 s. So a perpetual animation never
settles and nothing is ever hovered
([what it cannot see](../../pronto/PENDING.md#visual-lint)).
It never waits for `networkidle`, which Electric's open shape connections never
reach.

`theme-stability` is not run: it toggles a `.dark` class, pronto themes through
`prefers-color-scheme` and `-dark` states, and the toggle changes no computed
colour, so it would pass without measuring. `touch-targets` returns nothing
above 768px, so only the narrow viewport measures it.

## What a check needs

A check's need decides where it can run.

- **A rendered page only** — computed style or a box's own overflow: console,
  placeholder leaks, `constrained-images`, `contrast`, `focusable-invisible`,
  `clipped-content`, `clipped-controls`.
- **The viewport to be the screen** — measured against `window`:
  `touch-targets`, `focus-order`, `interactive-overlap`, `viewport-bounds`,
  `horizontal-overflow`, `cls`.
- **A cluster** — real rows rather than fixture text; shell chrome over content,
  `interactive-overlap`'s best target; anything a handler or unit opens; param
  values a server table holds.

## The container is not the viewport

The storybook (`?storybook`) needs no cluster: it renders every state of a route
against fixtures, ahead of the auth gate and the store, with no handler
evaluated and no unit mounted. But each state is a 360px `.frame` with
`overflow: hidden` on a flex-wrap board, and every geometry check resolves
against `window`, which is the board.

Width: a frame is a flex item that may shrink, coupled to the viewport and never
equal to it. `touch-targets` switches off exactly when frames are phone-shaped;
a frame's overflow never widens the document, so `horizontal-overflow` and
`viewport-bounds` cannot fire; `focus-order` reads each frame boundary as a
backward jump; `cls` measures the harness appending frames. Pronto emits no
`container-type`, so a frame is honest about width only where an app declares
`container-type: inline-size` on a screen and answers width with container
queries, which two apps do.

Height has no answer even there: `inline-size` sets no block axis, so `vh`
inside a frame resolves against the board, and a frame as tall as its content
has no fold. The storybook is at best sound for width-driven layout, and
unsound for anything height- or viewport-anchored — the fold, sticky and fixed
positioning, scroll containment, `vh` spacing. So `check-visual.ts` measures
the served app. A root option per check, `window` by default, would let the
width-driven checks run on the storybook below `integrate` with no cluster.

## Where it hooks

[`terminal.cue`](../terminal.cue) declares `checks: visual` at `integrate`, which
emits it into every app's `.say.yaml`: `docker compose up --build launch`, then
`check-visual.ts` in a container beside the app (bayt's integrate closure, with
`APP_URL` at caddy), so an app's own toolchain needs no Node and no Playwright.
`--build` because compose reuses any image it has and would lint the previous
build; not `--force-recreate`, which recreates the dependencies and empties the
database a rows-first screen needs to settle. It cannot be `lint`, which
promises to do no work.

`floors.touch` is one declaration in `terminal.cue`: the `--min-touch` rung the
design scale publishes and the size `touch-targets` holds a control to. A
default in the checker would be a second number.

The vision review (`vision-review.ts`) sends a full-page screenshot and a
context prompt to a model and fails at a chosen severity. No app calls it. Its
home is `verify`: non-deterministic and paid, it lands after the deterministic
half, and a storybook board of every state is a better prompt than one screen.
Without `@anthropic-ai/sdk` or
`ANTHROPIC_API_KEY` it warns and passes, so a green run may have reviewed
nothing; it should throw.

## Touching shared code

`src/lint/playwright/` reaches omnishell's own `playwright-tests/` — where
`visual-lint.pw.ts` asserts on `visualLint`'s output — `check-visual.ts`, and
whoever imports `@omnishell/core/playwright/visual-lint`. So **no check's default
behaviour changes**: what one consumer needs arrives as an optional parameter
defaulting to the shared behaviour, as `touch-targets`' `minSize` (44 unless
told) does. A check shaped to one consumer lives with it, as the placeholder
scan lives in `check-visual.ts`.

Emitted screens carry no `data-testid`, so a finding names its element by
`aria-label` or text: not unique, and not addressable back to `program.cue`.
An identity the emitter stamps would make a finding actionable.

## Rejected

- **The storybook as the host.** No cluster to boot, but half the checks answer
  about the board, and no fold, shell chrome or opened surface exists there.
- **Failing on `major` or `minor`.** A gate that fails on advice is muted within
  a week, taking the criticals with it.
- **Appearance through `.dark`.** `theme-stability` passes on pronto without
  measuring; `contrast` reads each claimed `color-scheme` instead.
- **The `route-coverage` crawler.** It reads `*.tsx` routes and crawls path URLs
  from `/login`; pronto's routes are `shell.yaml`'s, derived rather than
  discovered.
- **A constant wait instead of settling.** Sized for the slowest screen, paid by
  every screen, and still a guess on the slowest.
- **A shared default changed for pronto.** Two shipped apps and omnishell's own
  tests read the shared default.
