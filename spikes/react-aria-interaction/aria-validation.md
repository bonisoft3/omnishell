# Automated ARIA contract validation

Status: component-scoped checks over the real Omnishell/SES fixture; not a complete accessibility qualification. Run `npm run test:aria`. [[aria-results.json]] records four states: closed, filtered/highlighted, selected and disabled-option. All have zero reported axe violations; incomplete checks remain visible.

`npm run test:aria-candidate` runs the same checks with [[lifecycle/README|the isolated lifecycle candidate]]. [[aria-results-candidate.json]] reports the same four passing states and incomplete rule categories. The disclosure glyph is decorative and explicitly hidden from the accessibility tree; its button has the accessible name “Show countries”. Axe still requests manual contrast/name review for the non-text glyph. Those items remain in the evidence rather than being suppressed.

After installing the sibling SSR fixture's locked dependencies, `npm run test:aria-ssr` audits [[../react-aria-ssr/README|the actual SSR handoff]] with the lifecycle candidate. [[aria-results-ssr-candidate.json]] records five states, including the server control before hydration. Explicit checks now also require every `aria-describedby` target to exist. The supported description/error-message/value slots resolve the initial dangling references; no ARIA attribute is stripped. In the paused SSR fixture, lockdown begins when interpretation starts: the pre-hydration state records that fact, and all post-hydration states require frozen application intrinsics.

[[validate-aria.mjs]] uses existing axe-core 4.14.1 and Playwright. It also checks relationships directly in the application realm: unique document IDs, accessible input names, exactly one controlled listbox while expanded, valid active-descendant references belonging to that listbox, and the disabled option's ARIA state. These checks use the actual controls and portaled popup rather than a rendered HTML snapshot.

The axe scan includes the component hosts and portaled popovers, with no rules disabled. It does not audit the entire fixture page. The recorded incomplete checks are `color-contrast` and, for closed/selected states, `label-content-name-mismatch`. They require review; zero reported violations does not turn them into passes. Native IME, assistive-technology announcements, all browser combinations and lifecycle races remain outside axe's result.

## Auditing a locked-down application

Normal `@axe-core/playwright` injection failed under SES because axe attempted to assign a method shadowing a frozen WeakMap prototype method. The auditor therefore runs in a separate Chromium execution context created through the existing DevTools protocol, with its own intrinsics but access to the same live DOM. The application remains locked down; the harness verifies frozen application intrinsics before and after the audit. No SES policy, component behavior or audit rule is weakened.

This is an explicit Chromium audit strategy, not a runtime dependency or a fallback after a failed scan. It does not cover separate frames or promise a Firefox/WebKit equivalent. The sole new package is the pinned axe engine; the small protocol bridge loads its source and returns its unmodified results. Deterministic ARIA assertions still execute in the original application realm.

The checked fixture initially uses the unpatched React Aria library. Its existing lifecycle qualification still fails as documented in [[README]]. Static and state-based ARIA checks can pass while focus ownership or obsolete announcements are wrong; the batteries are complementary.
