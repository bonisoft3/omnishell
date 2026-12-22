# omnishell

# Entry points

* [[../../pronto/docs/interaction-components|Tab interaction components]] — packaged combobox and grouped multiselect declarations, normal store ownership, styling and verification.

* [omnishell](../README.md) - concept: Pronto's frontend framework, the virtual terminal that renders a program's screens and owns every effect at the browser boundary.
* [Writing a screen](../GUIDE.md) - howto: The app author's guide to the interpreter — what a screen is, the reduce contract, time, the rules that bite, and the lineage.
* [The binding vocabulary](../REFERENCE.md) - reference: Every data-* attribute the terminal answers or stamps, the placeholder grammar every attribute may carry, and the escape.
* [Contributing to omnishell](../CONTRIBUTING.md) - howto: Changing omnishell itself — the layout, the two invariants, the commands, which suite sees which change, and where each subsystem is argued.
* [Pending](../PENDING.md) - metric: What the terminal argues for and has not built, each argued here or in the document it links, checked against this tree on the date given.

# Subsystems

* [[../spikes/interaction-effect-boundary/multiselect/README|Experimental grouped multi-select]] - prototype: Declarative authoring, native published machine and maintained projections, with an independent React Aria selection oracle.

* [[../spikes/interaction-effect-boundary/published/AUTHORING|Experimental declarative combobox]] - prototype catalog entry: `#Combobox` author examples, published machine, maintained option projections and generated browser conformance. Not a production component.

* [[zag-interaction|Zag interaction boundary]] - experiment: Trusted component-local interaction with interpreter-owned rows and declared writes.
* [[interaction-inner-loop|Tab-local interaction owners]] - comparison: Official Zag React, React Aria and remote React authoring, with explicit lifecycle and SSR qualification limits.
* [[react-aria-adoption|Direct React Aria interaction owner]] - prototype: Scoped lifecycle corrections, bounded admissions, accessible SSR handoff and reusable validation; production gates remain explicit.
* [[../spikes/react-aria-ssr/README|React Aria SSR handoff]] - experiment: Accessible SSR, admission pairing and early-input hydration with explicit lifecycle and scroll limits.

* [[release-preparation-cli|Release preparation file protocol]] - reference: Versioned requests/results and the installed Omnishell CLI used by Cloudflare.
* [[dev-release-preparation|Development and release preparation]] - proposal: Traced serving paths, tested boundaries, and a staged plan reusing direct synchronization.
* [[acquisition-release|Acquisition planning at release]] - reference: Wave batching guarantees and the remaining build/release boundary.
* [[renderer-lifecycle|Renderer lifecycle and cache admission]] - reference: Container streaming, buffered SWR, coherence admission, cache/render ownership and target boundaries.
* [[archive/2026-12-22-bound-server-reads|Bound server tables are inputs]] - record: A `data-reads`/`data-read-*` table that is not browser-local counts as an input of a server read, fixing the 0.74 stale-list regression.
* [[archive/2026-12-22-scroll-observations|Scroll observations]] - record: Scroll and scrollend carry per-mille offset and an at-end boolean against a stylesheet reach, so a pure reduce can load more with no hatch (native scrollend only; replay re-imposition deferred to session recorder).
* [[archive/2026-12-20-signed-in-reads-and-offline|Signed-in reads and offline]] - record: One wake rule for the browser's server reads, and the offline contract for a signed-in account.
* [[ssr-acquisition|SSR and browser acquisition planning]] - proposal: Dependency and presentation boundaries, future placement constraints and measurable costs.

* [The terminal and its units](terminal.md) - concept: What the terminal owns and what a unit may do — the surfaces it hands in, the unit ladder, the compartment, realm and agent seats with the agent's question and presenter roles, and the server terminal that renders documents on request.
* [Rows, reduces and writes](data.md) - concept: How a region's rows reach a reduce, what it writes back, why a refusal returns as an event, and how stored rows meet a newer program.
* [Machines](machines.md) - concept: A chart over one browser-owned row whose transitions assign columns and emit typed effects the terminal performs, times and answers.
* [Focus and ARIA](accessibility.md) - concept: ARIA state is derived columns a region projects over its own rows, and the terminal owns the tab order, moving focus only when a column moves.
* [Screen updates](screen-updates.md) - concept: How the terminal changes the page when data or state changes: rows moved by key, bodies replaced when their source changes, state stamped as attributes that stylesheets draw, and a served document taken over in place.
* [Kinetic host](kinetic.md) - concept: Fixed-step tick engine, snapshot ring buffer, and time-travel controller for high-frequency interactive simulations.
* [Visual lint](visual-lint.md) - concept: The Playwright DOM checks and vision review over a rendered app — what each check needs to be sound, where it runs, and how shared checks change.
* [Automated tests](automated-tests-battery.md) - concept: Every handler and validation module an app ships is tested automatically, with no test written by hand, for confinement, termination through fuel, and purity.
* [Native hosts](native-hosts.md) - concept: How a pronto app runs on Android, iOS, and Desktop — a headless JS/Rust engine behind native bridges, deterministic DivKit and winio projection from Omnishell screen markup, and native 3D + audio presenters.
* [Native capabilities](native-capabilities.md) - concept: Why standard HTML5 primitives and W3C APG patterns replace ad-hoc framework attributes, and how the platform owns what script used to simulate.

# Harnesses and fixtures

* [[../spikes/interaction-sessions/README|Interaction sessions and familiar drivers]] - parked: SDK integration, familiar framework adapters, capability endowments and the exact resume boundary.

* [[../spikes/remote-dom-interaction/README|Remote React interaction host]] - experiment: Worker-authored approved components, local native interaction, semantic outputs and confinement limits.
* [[../spikes/zag-react/README|Official Zag React adapter comparison]] - research: Exclusive React interaction ownership, actual SSR/SES mounting, and measured disposal/focus boundaries.

* [[../spikes/lit-frontend/README|Standalone Lit authoring spike]] - research: Caged approved-template tokens, official SSR hydration and interpreter-owned row lifecycle.

* [[../spikes/solid-frontend/README|Solid JSX authoring spike]] - research: Generation-only component composition, existing renderer adoption and the limits of a custom universal host.

* [[2026-11-19-renderer-release-candidate|Renderer release candidate]] - qualification record: Artifact provenance, target checks and remaining production gates.
* [[renderer-handover|Renderer handover]] - current branch, merge resolutions, validation commands and qualification limits.

* [[../test/engine-confidence/README|Cross-app engine confidence]] - harness: Browser-package A/B journeys, logical request instrumentation and measurement limits.
* [[native-worker-ssr|Native Worker SSR]] - reference: Fresh public database snapshots and the opt-in Cloudflare release renderer.
* [[archive/2026-10-13-native-worker-ssr-experiments|Native Worker SSR experiments]] - record: The deployment, Lighthouse, freshness-protocol, live-database and archive-storage measurements behind the renderer.
* [Visibility fixtures](../test/fixtures/visibility/README.md) - reference: Frozen copies of app stylesheets and markup that visibility.test.ts reads, each mirroring its source under apps/.
