# TanStack Table session spike

Status: executable, bounded integration experiment.

This tests the current stable [`@tanstack/table-core` 9.3.1](https://www.npmjs.com/package/@tanstack/table-core), which was the `latest` npm tag when pinned. The [official installation guide](https://tanstack.com/table/latest/docs/installation) explicitly permits `@tanstack/table-core` for a custom, non-framework adapter.

```sh
npm ci --ignore-scripts
npm test
```

`core.test.mjs` establishes these facts with the real core APIs:

- `column.toggleSorting`, `column.setFilterValue`, `row.toggleSelected`, `table.nextPage`, and `table.previousPage` drive a 41-row client-side table with five-row pages; the final page has one row and an unmatched filter has none.
- A command first returns an inert plain state proposal. Only `commit(proposal)` writes the session atoms and makes the new row model observable.
- `getRowModel().rows` is the sole source of renderer input. The adapter projects values and `row.getIsSelected()` only; it does not repeat sorting, filtering, pagination, or selection logic. The item template binds that projection directly to `aria-pressed`.
- Replacing source rows with the same IDs retains selection. Removing a selected source row retains its ID in Table selection state, as Table documents; a product must explicitly choose a pruning policy.

`browser.test.mjs` starts a rendered document with `renderDocument`, adopts it using `interpretScreen`, and drives it in an isolated pinned Playwright installation. It checks initial SSR/adoption retention, page navigation, selection ARIA, source replacement, the empty filtered row, and that `dispose()` releases the renderer subscription and command listeners.

## Boundary

The fixture holds all 41 source rows in memory. `fixtureStore.query("table_row")` projects `session.view().rows`, whose order and membership already come from `table.getRowModel()`. A source owner must call `updateSource(next)` and publish its store subscription after a source update. This is explicit glue, not automatic database or db-ivm view maintenance, and it introduces no general planner.

Table itself owns row-model state. Application glue owns only the source reference, the proposal-to-commit decision, publishing, DOM event routing, and teardown. The static Omnishell template owns the table markup and row bindings.

## SES result

The stock `storeReactivityBindings()` is not zero-endowment SES-safe: it reads ambient `queueMicrotask`. `ses-entry.js` therefore supplies a small explicit reactivity implementation whose scheduler runs synchronously for this probe. Under `lockdown()` and a `Compartment` with no `document`, `fetch`, or `window`, the pinned core performs data, sorting, controlled commit, and row-model evaluation. This qualifies the data pipeline with a scheduler seam; it does not claim the unchanged upstream vanilla binding works in a zero-endowment compartment, or establish CPU/memory bounds, async scheduling equivalence, server pagination, virtualization, or database-wide selection.
