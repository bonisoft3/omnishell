# Scroll observations

Status: built (native `scrollend` + rAF-coalesced `scroll`; replay re-imposition deferred to session recorder).

Changes settled from the initial proposal:
- **Native `scrollend` only.** No synthetic quiet-interval fallback timer is added; `scroll` remains available with per-frame coalescing.
- **Replay re-imposition deferred.** No session recorder/replayer exists yet ([[../../PENDING#Sessions|PENDING]]), so setting offsets from recorded per-mille values waits until that lands.
- **Pronto `sdk-combobox` / `token-editor`.** Added optional `where` filter forwarding in `interaction-components.cue` and `sdk-components.ts` alongside progressive-loading guidance in `plugins/pronto/docs/interaction-components.md`.
- **Current contract:** [[../machines#Scroll observations]] and [[../../REFERENCE|REFERENCE]].

A list that loads more as its reader nears the end (an infinite select, a
feed, a long history) needs to know where the reader is in it. The terminal
already hands a reduce or a machine what a keyboard or a pointer did as
copied scalar observations ([[../machines#Keyboard observations]],
[[../../REFERENCE|REFERENCE]], "value positions"). It hands nothing for scroll: a
`data-on-scroll` hears that a scroll happened, not where. Today an app reaches
the position only through a `host-dom` hatch, as onfly's infinite select does,
and a hatch is where replay stops.

The UI SDK's `onLoadMore` (`autocomplete`, `select`, `command`) shows the
behaviour wanted. A passive scroll listener fires within 40 px of the end, once
per row count and query, and never while a page is loading. It reads
`scrollTop` and `scrollHeight` as trusted code. This record gives an author the
same decision as a pure reduce or machine guard, with no hatch, and keeps the
session replayable.

## Constraints

- **Replay.** A session is its initial rows, every input that crosses inward,
  the seed and the clock; everything else re-derives
  ([[../../PENDING#Sessions|Sessions]]). A scroll that changes rows must therefore
  cross as an input, a recorded value, and the rows it causes must be a pure
  function of that value.
- **No geometry in the app.** A value that depends on viewport pixels means
  nothing in a replay at another size. The pointer precedent settles this:
  `pointerX`/`pointerY` are integer parts per thousand of the affordance's own
  box, so "the app sees the quotient and never the divisor" (`screen.js`,
  `pointerIn`). Pixels belong in the stylesheet.
- **One writer.** The browser owns the scroll offset. The app must never write
  it through a binding; that is the two-writer problem that removed
  `data-focus` ([[../native-capabilities]]). The app observes, and only the
  terminal writes the offset, and only when replaying a recorded observation.
- **Native first.** An event the platform already names is preferred to a new
  framework attribute ([[../native-capabilities]]).
- **Bounded traffic.** Scrolling must not put one reduce through the funnel per
  frame unless the author asks for it.

## Decision

**Scroll events carry copied observations of the scroller, as keyboard events
carry the key.** On a `scroll` or `scrollend` event the terminal adds, for the
element whose `data-on-<type>` or machine arrow hears it:

| field | value |
|---|---|
| `scrollY`, `scrollX` | the offset as integer parts per thousand of the scrollable range (`scrollTop / (scrollHeight - clientHeight)`), 0 when there is no range |
| `atEnd`, `atStart` | booleans: the remaining distance to the end (start) of the block axis is within the element's reach plus one pixel |

The **reach** is the stylesheet's: the computed `--scroll-reach` custom
property of the scroller, a length, `0px` when unset. The terminal registers
the property (`CSS.registerProperty`, syntax `<length>`, not inherited), so its
computed value is pixels whatever unit or `calc()` the stylesheet used; an
unregistered custom property would come back as the authored text. The extra
pixel absorbs a fractional `scrollTop` against the integer `scrollHeight` and
`clientHeight`, which otherwise leaves a reader at the bottom short of a zero
reach. The app reads only the boolean. A 24 px "near
the end" is `.tp-menu { --scroll-reach: 24px }`; the threshold lives with the
geometry it is measured against, as the pointer's divisor does.

The gate is the declaration, not the field. A `scroll` or `scrollend` that
something hears carries all four fields, because the replay below needs the
offsets even when the app reads only `atEnd`. Nothing is measured for an
undeclared scroll. A machine reads the fields as event value positions
(`{type: "event", params: {field: "atEnd"}}`), which widens the closed
`#EventRef` in `machine.cue` and `EVENT_FIELDS` in `screen.js`.

**`scrollend` is the load-more event.** It is native, fires once when a scroll
gesture settles (momentum included), and needs no throttling. `scroll` remains
available for authors who want progress (a reading bar). The terminal
coalesces it to one delivery per animation frame, on its own clock, and
delivers nothing unless something declares it. Where an engine lacks
`scrollend`, the terminal synthesizes it from `scroll` after a quiet interval
on its clock, so the author writes one event name everywhere. The fallback is
an approximation: a reader who pauses with a thumb on the scrollbar or a finger
on the screen gets a `scrollend` mid-gesture, and may get another when the
gesture resumes. A load-more reduce tolerates this, since a second `atEnd`
with nothing new to mark writes nothing.

**Scroll does not bubble.** Element `scroll` and `scrollend` reach only the
scroller. A `data-on-scrollend` sits on the scroller itself. A machine region
that wraps a separate scroller (a combobox around its listbox) hears them by a
capture-phase listener on the region that takes only events whose target lies
inside it, and the fields describe that target. A scroller whose scroll is
heard carries its own `id`, and markup lint refuses one without it: `from`
names the nearest ancestor with an ID, which two scrollers in one machine
region would share, and replay needs to know which one to move.

**Replay re-imposes the observation.** A scroll event crosses into the session
like any gesture, with its fields. A replay dispatches the recorded event, and
before delivering it sets the source element's offset from `scrollY`/`scrollX`
against the replay's own geometry, clamped to the nearest attainable offset
(none, when the replay's content fits). That restores the same progress through
the range, not the same visible row: half of a range sits at another row in a
taller viewport, and more so where rows reflow. The guarantee is identical
reduce inputs and so identical rows. The reduce receives the recorded `atEnd`, not one
recomputed from the replay's geometry, so its writes are identical. During a
replay the terminal observes no live scroll, as it observes no live gesture.

**Nothing new in markup.** The author writes `data-on-scrollend="more"` on the
scroller, or an arrow on `scrollend` in a machine, and the CSS custom
property. No `data-*` vocabulary is added.

## The infinite select under this design

```html
<ul id="tags-menu" class="tp-menu" data-live="expense_draft_tag" data-filter="hit=eq.true"
    data-reads="expense_draft_tag" data-on-scrollend="tagsMore">…</ul>
```

```css
.tp-menu { --scroll-reach: 24px; overflow-y: auto; }
```

```js
// shell/handlers/tagsMore.js: a reduce, as every handler
({context, event}) => event.atEnd ? {updates: markNextTen(context.rows.expense_draft_tag)} : {updates: []}
```

The menu lists `expense_draft_tag` in its `data-reads` as well, so its rows
reach `context.rows` (a region's own `data-live` table does not otherwise).
The once-per-count-and-query rule the SDK keeps falls out of the rows: the
reduce marks the next ten matches of the stored query, and a second `atEnd`
with nothing left to mark writes nothing.

## Rejected

- **A `host-dom` hatch** (what onfly ships for its launch). It works, but it is
  trusted ambient code the app must test, and replay stops at it.
- **A scroll-driven CSS animation on a sentinel, heard as `animationstart`.**
  It needs no framework change and replays as an animation event, but it
  depends on `animation-timeline` (not in every engine), dies under a
  reduced-motion reset, and encodes a scroll fact as a motion fact.
- **Raw pixels (`scrollTop`, `scrollHeight`, `clientHeight`) in the event.**
  This is the SDK's choice, and it ties every reduce to the recording's
  viewport. The quotient and the boolean carry the same decisions without it.
- **A two-way binding of the offset to a row** (`data-scroll="{field}"`). The
  browser and the store would both write the offset: the two-writer problem.
- **A framework event such as `data-on-reach` or `data-on-visible`
  (IntersectionObserver on a sentinel).** These are new vocabulary for what
  `scrollend` plus a boolean already says, and a visibility event fires on
  layout changes the reader did not make. That makes it an input whose cause
  is geometry, not a gesture.

## Open questions

- **Content that does not overflow.** If the first page fits the scroller,
  there is no scroll and no `scrollend`, so nothing asks for more. The SDK
  has the same gap on scroll (its count and query only suppress repeats) and
  covers it from the keyboard: `onLastReached` fires when the last enabled item
  is highlighted. A Pronto app already has that path without this record, since
  a machine hears the arrow that highlights the last row. The terminal could
  also deliver a synthetic
  `scrollend` after a region patch inside a scroller whose last observation was
  `atEnd`; that event would be geometry-caused, so it must be recorded like any
  other. Until decided, a page must overflow its scroller (ten rows in a menu
  do).
- **The horizontal axis.** `atEnd`/`atStart` name the block axis. An inline-axis
  pair (`atInlineEnd`) waits for a use.
- **Machine walks.** The walker synthesizes events. It should synthesize
  `scrollend` with `atEnd` true and false wherever a chart hears it, so arrow
  coverage includes both.

- **Restoring the visible row.** Replay at another size restores progress, not
  the row at the top. If time travel needs the same row on screen, the
  observation would also record an anchor (the first visible
  row's `data-id` and its offset), as browsers do for scroll anchoring.

## Building it

1. In `screen.js`, compute the scroll fields beside `pointerIn` on both event
   paths (the generic `data-on-<type>` listener and the machine region
   listener, in capture phase with the target inside the region), for every
   declared `scroll` or `scrollend`. Resolve
   `--scroll-reach` with `getComputedStyle`. Add the four fields to
   `EVENT_FIELDS` and to `#EventRef` in `machine.cue`.
2. Add `scroll` per-frame coalescing and the `scrollend` fallback on the
   terminal's clock.
3. In the replay and fixture driver, set the offset from the recorded per-mille
   before dispatch.
4. Document the fields in REFERENCE (value positions) and in
   [[../machines#Keyboard observations]] as a sibling section.
5. Tests:
   - a reduce receives `atEnd` at the reach and not before, including at a
     fractional bottom offset with a zero reach;
   - a `rem` and a `calc()` reach resolve to the same pixels the layout uses;
   - one `scrollend` per settled gesture where the engine has it, and at most
     one per quiet interval from the fallback;
   - a machine region around a nested listbox hears its `scrollend`;
   - nothing is delivered without a declaration;
   - a replay at another viewport size restores the same per-mille offset and
     writes the same rows, with the event fields as recorded and the offset
     at the nearest attainable position, none when the content fits;
   - two scrollers in one machine region replay each to its own offset;
   - a Playwright journey on a load-more list.
6. Pronto: let the packaged interactions (`sdk-combobox`, `token-editor`) and
   the idioms app show the pattern. Pronto's schema needs no change beyond the
   machine `#EventRef` it takes from omnishell.
