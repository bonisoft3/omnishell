# Evaluation rubric

Frozen before inspecting authored pages.

## Functional checks

Each check starts from a clean browser context when isolation is needed. Use the UI, not direct store writes. Adapt locators to the authored accessible labels, but keep the action and expected data the same. Record unreachable controls as failures rather than repairing them.

1. Initial discovery: all eight supplied events are available.
2. Text search: Nina finds Nina Sol; a nonsense string yields an explicit empty state; reset restores all eight.
3. City selector: keyboard search/select Berlin; the two Berlin events remain. A fixed nonsearchable select does not satisfy the searchable-selector requirement.
4. Genres: Jazz and Global together expose their four events; clearing restores all eight. Genre alternatives combine as a union.
5. Save: save Midnight Orbit; visible saved state/count agrees; saved-only contains that event; unsave removes it from saved-only and updates the count/empty state.
6. Detail: open Nina Sol's details, inspect artist/venue/date/time/price, save through the dialog, Escape closes, focus returns to a sensible invoking control.
7. Mobile: at 390×844, no horizontal page overflow; filters, details and saving remain operable.

Report individual outcomes, not a single blended visual/functionality score. Also record console/page errors and missing/inert controls. This is not assistive-technology or exhaustive ARIA qualification.

## Visual review

Capture clean initial pages at 1440×1000 and 390×844, plus a detail dialog. Give a fresh reviewer neutral filenames and no framework/source information. Score each 0–5, with concrete visual evidence:
- Composition and hierarchy.
- Typography and editorial confidence.
- Color/art direction and distinctiveness.
- Craft: spacing, alignment, density, affordances.
- Responsive adaptation.

This is a subjective single-reviewer judgment. The user can inspect the same images; do not treat the scores as an objective quality benchmark.

## Authoring / compliance

Record author elapsed time, chosen components, docs consulted, dead ends, build/runtime errors and manual interaction code. Distinguish author effort from coordinator assistance and pre-existing integration infrastructure. Verify use of the assigned renderer and effects boundary. A beautiful page that bypasses Omnishell with arbitrary DOM application logic does not establish the proposed strategy.

Do not modify author outputs until the unassisted result is captured. Record any infrastructure intervention. No production, native DivKit, M-SSR, Lighthouse, full Pronto generation/Sayt, or cross-browser claim follows from this terminal-layer pilot.
