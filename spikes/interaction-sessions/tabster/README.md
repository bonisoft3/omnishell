# Tabster with the Omnishell renderer

Status: bounded browser probe; no production adoption.

Tabster 8.8.1 manages focus through its existing `data-tabster` grammar while actual `interpretScreen` and `createStore` own rendering and tab-local rows. The declared host-DOM hatch initializes Mover, Groupper and Restorer and disposes Tabster with the screen. There is no custom keyboard navigation algorithm. Native inputs own draft editing; an ordinary Omnishell form commits text. A confined handler commits button selection.

## Evidence

[[results.json|Recorded Chromium results]] cover eleven passing cases:

- Derived equality updates `aria-pressed` with no stored mirror fields, both against a literal and an enclosing selection.
- Arrow/Home/End navigation and Tab exit do not commit selection.
- Enter enters an editing group; explicit form submission commits; Escape exits without committing.
- Native textarea caret movement remains native.
- Nested groups enter and exit independently.
- Store-driven option removal permits subsequent navigation after manual focus return. This case does not prove automatic restoration of a removed choice.
- Store-driven removal of a Restorer source returns focus to its prior target.
- Synthetic composition observations do not commit text.
- An unrelated selection admission preserves the native draft and focus.
- Twelve repeated disposal cycles leave focus outside and no Tabster dummy nodes after the observation interval.

[[example.png|Rendered fixture]] uses the normal renderer, not a parallel widget renderer. [[browser.js|Host setup]], [[screen.html|Markup]] and [[run.mjs|Assertions]] separate the tiny integration seam from test scaffolding.

## Reproduction

From the repository root, prepare the interpreter's normal generated dependency:

```sh
mise exec -- deno run -A plugins/omnishell/interpreter/vendor/bundle-mecha-client.ts libraries/mecha
```

Then from this directory:

```sh
npm ci --ignore-scripts --workspaces=false
npx playwright install chromium
npm test
```

The dependency versions and lockfile are pinned. The runner writes its browser version and results and fails on assertion or page errors.

## Boundary

This is a trusted focus host. DOM access reaches document/window; a subtree and `data-tabster` are behavioral scope, not a security compartment. `controlTab: false` preserves browser tab navigation with Tabster's redirects. Application state remains in Omnishell; focus and native drafts are ephemeral. Leaving a group is not a universal commit.

The evidence is bounded to Chromium, nested DOM groups and these cases. It does not qualify portals, concurrent hosts, SSR takeover, actual OS IME, screen readers, conflicting external edits, deterministic replay, or complete cancellation of all listeners/timers/animation frames. Twelve successful teardown observations do not prove general lifetime containment. Native draft preservation was tested against a selection update, not an admission replacing the text being edited.

Tabster replaces focus mechanics, not selection semantics, filtering or a combobox machine. Its familiar grammar is worth a component-level qualification; it is not evidence that arbitrary vendor components are safe. See [[../README|Session comparison]].
