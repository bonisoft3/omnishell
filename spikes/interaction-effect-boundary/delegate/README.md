# List navigation through layout observations

Status: bounded source-patch experiment; no package installation or production code changed. The [[../README|effect-boundary investigation]] found that `ListKeyboardDelegate` already accepts a layout delegate, but directional and page navigation still reach DOM directly. This experiment closes those two holes rather than implementing keyboard algorithms again.

Run `node delegate/run.mjs` from the parent spike directory after `npm ci --ignore-scripts --workspaces=false`.

## Small boundary change

[[patch.mjs|The in-memory patch]] accepts exactly the pinned React Aria 3.53.1 implementation hash and changes:

- `isReversed`: use existing `layoutDelegate.getItemRect(key).y` observations instead of querying elements and reading bounding-box `.top`. Missing current/adjacent rectangles retain the original false result.
- PageUp/PageDown: read optional `layoutDelegate.isScrollable()`. If absent, the existing ref/DOM scrollability behavior remains. `false` is an explicit observation, not inferred from item/content size; overflow style matters.

No selection, traversal, disabled-item, grid, page-distance, RTL or typeahead algorithm is replaced. The optional method is a proposed API extension, not an existing supported upstream capability contract. Types and upstream source tests would need corresponding changes before an actual contribution. This harness patches published compiled source only; it is not a maintainable shipping patch.

## Evidence

[[browser.js|The browser fixture]] creates actual DOM layouts, runs the untouched public `ListKeyboardDelegate`, and captures observations with the package's original DOMLayoutDelegate and scrollability helper. Those latter imports are private test instrumentation. [[candidate.js|The confined runner]] supplies the captured rectangles, viewport, content size, disabled keys and scrollability to the patched original delegate.

[[results.json|Recorded results]] cover eleven cases: vertical, scrolled vertical, reverse, scrolled reverse, grid, horizontal, horizontal RTL, non-overflowing, overflow-visible, missing current element, and disabled-for-selection-only. Each compares next/previous, above/below, left/right when present, PageUp/PageDown, first/last and typeahead for the fixture keys. The patched ordinary browser/default-delegate path also matches untouched behavior across all eleven cases, without supplying the optional method.

The SES execution has no document, window, CSS or requestAnimationFrame. Its only endowment is a hardened comparison function from an explicitly configured English collator. Locale-aware comparison is an explicit capability because Intl is absent in the repository's SES compartment. These ASCII fixtures do not establish cross-engine/locale collation equivalence. The same unpatched snapshot-driven invocation is asserted to refuse at `CSS.escape`, retaining evidence that merely supplying the existing layout delegate was insufficient.

The browser's original `.top` and the layout delegate's `.y` differ by the same container offset for the compared items; reversed and scrolled fixtures check that transformation. Snapshots include null rectangles and explicit scrollability, rather than filling missing geometry or assuming a list is scrollable. Snapshots must be refreshed after relevant layout/scroll/collection changes; this probe does not implement their invalidation or incremental maintenance.

## Meaning and limits

This is a concrete path to reusing upstream navigation decisions without granting DOM authority or writing our own keyboard reducer. It does not make the whole React Aria widget untrusted. Mapping native keyboard/IME events, applying focus/scroll, selection effects, announcements, popup dismissal and ARIA relationships still belong to the remaining behavior layer. `useSelectableCollection` and `useComboBox` are not ported or confined here.

No gallery runtime uses this patch. The [[../../../../../apps/react-aria/probe/README|comparison gallery]] continues to display its keyboard gaps. Completing an accessible widget would require a separate, measured effect seam around those remaining operations, preferably supported upstream. The experiment establishes bounded decision equivalence, not accessibility certification, hostile-code safety, CPU bounds or complete browser compatibility.
