# UI SDK date-range session

Status: isolated executable probe; viable narrow interaction contract, not production integration.

This directory runs the maintained, patch-pinned `@ui-sdk/core` and
`@ui-sdk/web` `0.1.0-beta.25` Calendar as a range control. It carries local
snapshots of those `0.1.0-beta.25` patches under `patches/` so its lockfile
remains reproducible after `../../../components/ui-sdk` moved to newer
releases. It does not change the Omnishell compiler, app runtime, or a shared
component.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm test
```

[[browser-results.json|Eight Chromium checks]] pass. [[date-range.png|The
captured page]] uses the SDK's upstream `browser/web.css`, bundled by
[[build.mjs|the probe build]], rather than locally recreated calendar or button
presentation. [[STYLESHEET|The Dispatch stylesheet experiment]] separately
shows why that baseline is not ready for product adoption.

## Narrow contract supported by this run

The application-facing value can be a JSON value of either `null` or an ordered
pair of valid Gregorian ISO plain dates:

```json
["2026-10-16", "2026-10-20"]
```

`<ui-calendar mode="range">` receives the public `value`, `month`, `locale`,
`week-starts-on`, `today`, `time-zone`, `min-days`, `max-days`, and
`unavailable` inputs documented by [UI SDK Calendar](https://ui-sdk.dev/docs/web-components/components/calendar).
The probe declares `max-days=7`, German locale, Monday week start, and an
explicit `today`; it proves the German heading and weekday label, `aria-current`
date, seven-day restriction, and the plain-date pair crossing the bridge.
`time-zone` determines the SDK's implicit *today* only; values themselves have
no clock or zone, as the [Web Components date-picker documentation](https://ui-sdk.dev/docs/web-components/components/date-picker#values)
states. A production contract should therefore persist only ISO dates and make
the business zone/`today` admission explicit.

The candidate output is the non-bubbling `valuechange` event's `detail.value`.
[[client.js|The probe bridge]] uses the maintained
[[../../../components/ui-sdk/src/binding.js|bindValue helper]] unchanged, with a
structural equality function for array values. Its acceptance boundary uses the
SDK's public ISO-date predicate, rejects anything except `null` or a sorted
two-date pair, cancels invalid events, and
commits in the helper's microtask after the SDK has accepted the change. This
is compatible with the existing bind/write/subscribe shape. This does not show
a storage limitation: the existing string-valued binding can carry the complete
pair as JSON. It shows only that there is no public calendar-range declaration
or adapter that performs that serialization and validation today.

## Interaction result and ownership

The browser checks use the public custom elements, not a copied calendar
algorithm. Two day presses produce one complete output; selecting the end
before the start normalizes the pair. Before completion the application value
remains `null`: the SDK keeps the anchor and preview transient. Keyboard
arrows move the roving tab stop; Enter begins the selection; Escape drops the
unfinished anchor. A candidate authoring contract must not publish incomplete
starts as application data. If an application needs draft range state, it must
declare a separate transient capability rather than reinterpret the committed
pair.

The test also observes a real `max-days` refusal. The public Calendar docs say
that unavailable dates, bounds, and range limits participate in selection;
this probe does not qualify every matcher, multi-month paging, forms,
screen-reader behavior, or date-input parsing. The output also carries a
native event reference in its detail, so a confined/IVM boundary must project
only the validated scalar pair and never pass that event through.

The IVM/application side owns the calendar placement (`#mount` and its stable
`data-ivm-row` marker). With an empty public `<ui-calendar>`, the SDK creates
and updates the heading, navigation and day-part subtree itself; the probe
asserts more than twenty SDK calendar slots. That is a direct-DOM inner loop,
not IVM-authored day rows. The upstream CSS is likewise an SDK-wide global
presentation layer: it styles the calendar parts and the imported `ui-button`.
Adopting it requires an explicit style ownership and collision decision; it is
not just a behavior import.

## Lifetime result

[[test.mjs|The remount check]] aborts and disposes the shared binding, replaces
the calendar root, then dispatches a retained element's synthetic
`valuechange`. It commits nothing; the new element is a different root and
focus can stay on an outside control. This establishes a small cleanup seam,
not cancellation of every vendor-scheduled effect or qualification under
screen suspension.

## Next contract, not an integration

The viable next step is one declared **calendar-range** leaf with:

- admitted `null | [startISO, endISO]`, plus explicit `month`, `locale`,
  `weekStartsOn`, `timeZone`, `min`, `max`, `minDays`, `maxDays`, and
  data-only unavailable-matchers;
- one validated complete-pair write sourced from `valuechange`, serialized into
  the existing string-field binding; and
- a screen-scoped owner that aborts the bind and removes the one vendor root.

It must specify that anchor, preview, focus, and month navigation are SDK-owned
transient state. It must also choose whether to ship and scope upstream
`web.css`, or provide an authored compatibility layer. Until that DOM and CSS
ownership decision is made, broad production adoption is blocked; no general
compiler change follows from this probe.
