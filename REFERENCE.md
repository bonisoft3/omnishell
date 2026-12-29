---
type: reference
title: The binding vocabulary
description: Every data-* attribute the terminal answers or stamps, the placeholder grammar every attribute may carry, and the escape.
---

# The binding vocabulary

Every `data-*` the terminal answers, and the one rule that keeps the list from
being the whole story. How to use them is [GUIDE.md](GUIDE.md).

**A screen is interpreted, not compiled**, so the file a reviewer signs is the
file that runs ([rejected](#rejected)). `.pronto/shell/` carries no screen
semantics: every one lives in the markup where a reviewer reads it. Being
reviewed source, screen markup is not filtered by the renderer's allowlist, so
the platform's own primitives — `popover` (`popover="auto"` / `popovertarget`),
`<dialog>` (`<form method="dialog">`), `commandfor`, anchor positioning, and
W3C APG patterns — need no vocabulary here. Why native capabilities are
preferred over custom framework shims is argued in
[Native capabilities](docs/native-capabilities.md).

## Placeholders

**Any attribute may carry `{field}`, and the binder resolves it against the
row.** `data-suit`, `data-hue`, `data-done` are not vocabulary — they are an
app's own columns reflected onto an element so a stylesheet can match them.
Nothing declares them and nothing here lists them.

A placeholder names one of five things, told apart by prefix in `lookup()`
(`interpreter/screen.js`); nothing else is admitted inside the braces. A
comparison such as `aria-pressed="{mines == 10}"` is no placeholder, and
`check markup` refuses it: the answer is a [derived column](#derived-columns).

| Placeholder | Resolves to |
|---|---|
| `{col}`, `{a.b}` | a dot path into the bound row. A column the row lacks throws `binding {x} not in row`, except on a row whose write is still in flight, which carries only what was submitted; a null embed (a joined row RLS hides) binds blank |
| `{param.x}` | the route parameter `x`; an unknown name throws |
| `{msg.key}` | the message `key` in the active locale's catalogue, then the app's default catalogue; `a.b` descends into a nested catalogue. A key neither answers throws — the markup named a message nobody wrote |
| `{msg[column]}` | the message whose key the ROW carries in `column`: a writer stored a key rather than a sentence, so the reader's locale chooses the text. A column holding nothing renders nothing, and a key no catalogue answers renders as the key itself, because row data never takes a screen down (`check i18n` reports it) |
| `{.site.url}` | the address the app is mounted at, origin and path prefix, with no trailing slash: `https://app.example`, or `https://host.example/repo`. The page's own in a browser, the deployment's in a rendered document. It is for text that leaves the app, as a copied link does; a link inside it names its [route](#links). The leading dot keeps it apart from `{site.url}`, a row's own embed |

`data-machine` is a declaration: its placeholders remain intact during DOM
binding. An effect resolves them against the machine row after its transition's
assignments, so `{title}` inside `effect.values` reads the draft at submit time.

Messages are text content and attribute values, never CSS generated content:
the human, the screen reader and the test runner all read the DOM, and CSS
`content` is invisible to the accessibility tree, to find-in-page, to the
clipboard and to `getByRole`, and cannot reach a `placeholder`, an `<option>`
or a submit value. Messages are authored in standard ICU MessageFormat syntax
and compiled at build time into JSON ASTs; screens bind them with `{msg.key}`,
evaluating arguments, plurals, and selects dynamically with zero runtime
dependencies in pure SES via endowed `Intl.PluralRules` and `Intl.NumberFormat`.
An arm is text and may interpolate `{col}`, never another `{msg.…}`. `Intl`
is the interpreter's unless a module declares it — an adapter holds a guarded one
undeclared, and a handler, renderer or validation only by its `endowments` grant —
which is why plural selection and the value formats below resolve here.

The active locale is the most explicit thing the arrival carries: the
address's locale prefix, then `?lang=`, then a bound row's own `locale`
column, then `Accept-Language` negotiated against the app's declared locales,
then the app's default. The router resolves all but the row (`resolveLocale`,
`interpreter/fragment.js`); a slot's row carrying a `locale` column switches
the screen to it when the address decided nothing. At run time direction comes
from the same tag through `Intl.Locale`'s text info (`directionOf`), and an
engine that cannot answer throws rather than assume `ltr`. The entry document's pre-boot `dir`, written
before any script runs, comes from `#RtlLanguages` in `terminal.cue`, a list
`test/locale-resolver.test.ts` grades against `directionOf` for every member and
every tag an app declares.

Three exceptions, each because the empty string is not "absent":

- A **URL attribute** (`src`, `href`, `srcset`, `poster`, `action`,
  `formaction`, `data`) still carrying a placeholder is neutralised until it
  resolves — `src="{image_url}"` is a relative path the document would fetch
  the moment the tree connects, 404ing before any row exists.
- A **boolean attribute** (`disabled`, `checked`, `readonly`, `required`,
  `selected`, `hidden`, `open`, `multiple`) is absent when its bound value is
  empty or `"false"`, and otherwise carries the value as bound. `disabled=""`
  is disabled, and so is `checked="false"`, so interpolating either would pin
  a control in the state its column denies.
- A **declaration** is never interpolated in place: `REGION_ATTRS` in
  `interpreter/screen.js` and the `data-read-` family are read with their
  placeholders intact, against a row the binder is not the one holding. The
  binder consumes a placeholder on first resolve, so an order map bound once
  would answer its first key forever — a sort that never sorts again.

## Structure

| Attribute | Meaning |
|---|---|
| `data-screen="<name>"` | the screen root; the emitted CSS is scoped under it, because a screen's stylesheet assumes it owns the screen and not the page |
| `data-live="<table>"` | bind a region to a table; the region is the unit that re-binds when the table changes |
| `data-item` on `<template>` | the row template, instantiated once per result; it holds exactly one element |
| `data-name="<id>"` / `data-template="<id>"` | define a template once and reference it elsewhere in the screen; the referencing region owns the referenced template's `data-when` |
| `data-id` | the row's identity, stamped on each instantiated item |
| `data-verbatim` | the element shows braces on purpose: the [visual lint](docs/visual-lint.md) placeholder scan subtracts the braces it encloses, by count, while it is rendered. The binder does not read it |

## What a region may say

| Attribute | Meaning |
|---|---|
| `data-filter` | a PostgREST filter fragment, parsed once by `interpreter/fragment.js` and read two ways: as predicates for a snapshot, as where-clauses for a live query. A `limit=` in it is a cap applied after ordering; an embed-path filter is untranslatable and the region reads through PostgREST instead |
| `data-select` | a PostgREST select fragment — the embeds a row arrives with |
| `data-order` | the ordering. Where it varies, it is a closed map the file states and a column picks a key of; a key the map lacks is a `ProgramError` ([vary over a closed set](docs/accessibility.md#vary-over-a-closed-set-never-over-a-name)) |
| `data-when` | the same filter grammar, literals only, matched against the row itself. A template with no `data-when` admits every row |
| `data-exit-motion="none"` | rows leave at once, removed in the pass that loses them — for a list whose filter selects one row, where a leaving row beside its replacement is a layout jump. `none` is the only value, and a slot has no rows to leave; either mistake is refused |
| `data-empty` | the empty-state copy, shown when the query returns none, as an element of class `empty` the region admits: an `li` in a list, a `span` in phrasing, a `tr` whose one cell spans the table's columns in a `thead`, `tbody` or `tfoot`, a `p` elsewhere. A slot nested in another region's item has no screen state to fall back on, so it owes a declaration: copy, `data-empty=""` for a probe whose output is its presence, or `data-empty-row`; one that states none is refused at generate and by the interpreter |
| `data-empty-row` | the row a region binds when it has none, resolved against the enclosing row as `data-filter` is — a whole `{col}` keeps its type and null, so a draft nested in the row it edits starts from it. A singleton machine region without this attribute requires a filter pinning `id` and synthesizes a row from the entity's literal field defaults, its filter's equalities and `{[field]: initial}`, in that order. This attribute supplies the whole explicit row |
| `data-project` | [derived columns](#derived-columns) a region states about its own rows |
| `data-text` | text interpolation from the bound row or singleton |
| `data-reads="a,b"` | whole tables supplied as `context.rows` at each reduce step; their changes wake the region under their durability contract ([[docs/data#The fold seat]]) |
| `data-read-<name>` | a named foreign read, resolved per step against the region's current row; its source table is also a wake dependency |

A **slot** is a region with no item template; it binds at most one row. Item
templates are collected with an unscoped `querySelectorAll`, so a region
containing another region is never a slot.

## Responsive images

`<img data-image-src="{back}" sizes="auto, (max-width: 720px) 100vw, 33vw" loading="lazy" alt="">`
offers a blob plane picture (`/img/insecure/plain/…`) at 320, 640 and 960 pixels
wide, as `srcset`, with 640 as `src`. The browser chooses by the space the image
has, so a screen names no width. Any other value, such as a `data:` picture, binds
as a plain `src`, and a blank as a bound `src`'s blank.

`sizes` starts with `auto` where the image is lazy, which asks for its laid-out
width, so CSS must reserve its box. The rest of `sizes` is what a browser without
`auto` reads, so it states the real layout. Compose answers these URLs through
imgproxy. The Cloudflare release refuses a screen using this attribute unless the
app declares `edgeImages` with `plan: "paid"`, the image service above its blob
storage: the rest of an app needs no card.
A missing `sizes`, `auto` on an image that is not lazy, a literal value and any
element but `<img>` are errors.

## Derived columns

`data-project` maps an output column to a clause, as JSON:
`'{"selected":{"eq":["id","{value}"]},"posinset":"index","setsize":"count"}'`.
The clause set is closed:

| Clause | Answers |
|---|---|
| `"index"` | the row's 1-based position in the region's filter and order (`aria-posinset`) |
| `"count"` | how many rows the region holds (`aria-setsize`) |
| `{"eq": [column, value]}` | `"true"` or `"false"`; `value` may carry placeholders, resolved against the enclosing row |
| `{"at": value}` | `"true"` for the row at the zero-based position named by `value`, resolved against the enclosing row |
| `"next"`, `"prev"`, `"first"`, `"last"` | the key of the neighbouring or end row along the region's order; an end names itself, never wraps |
| `{"next": column}`, any lane kind | the same among the rows sharing `column` — a grid's minor axis |
| `{"date": [column, ...]}` | canonical `YYYY-MM-DD` from the first nonblank source in the reader's timezone; a date-only source stays unchanged, and all-blank sources answer blank |
| `{"changed": [column, ...]}` | `"true"` on the first row or when any named column differs from the previous row in the region's order; `"false"` within a consecutive group |

`eq` compares as text, so an integer column matches a literal: a choice among
buttons the markup states is one stored field and one clause per button, never
a stored flag per button kept in step by an invariant.

```html
<div data-live="game" data-filter="id=eq.game"
     data-project='{"easy":{"eq":["mines","10"]},"hard":{"eq":["mines","20"]}}'>
  <template data-item>
    <div role="group">
      <button type="button" id="easy" data-on-click="level" aria-pressed="{easy}">Easy</button>
      <button type="button" id="hard" data-on-click="level" aria-pressed="{hard}">Hard</button>
    </div>
  </template>
</div>
```

The region is a list over its one row (`data-item`), because a slot refuses a
projection. Where the options are rows, the clause compares against the
enclosing row instead, `{"eq": ["id", "{level}"]}` ([a tablist whose tabs are
rows](docs/accessibility.md#a-tablist-whose-tabs-are-rows)).

`data-display-order="reader_day.asc,competition.asc,kickoff.asc,id.asc"` orders
only the fetched window: scalar `date` clauses run first, then this order, then
boundaries, indices and lanes. `data-order` still controls the stored query and
paging. Display terms accept `column[.asc|.desc][.nullsfirst|.nullslast]`; defaults
are ascending with nulls last (descending has nulls first), and ties retain
fetched order. Missing columns, malformed terms and display order on a slot
are errors. Date sources must be a nonempty list of nonempty column names;
missing columns and invalid dates are errors, except inert fixture values.

Answers are merged into each row before binding and never into the stored
rows, so no guard or assign sees them, and a region with a projection re-binds
every row on every pass. Refused at hydration as a `ProjectionError`: an
unknown clause kind; a derived name a stored column already carries; a
projection on a slot; an `eq` naming a column no row carries (a row still in
flight excepted); a boundary naming a missing column or no columns; a spec that is not JSON or not a map of clauses. Refused by
design: a predicate over any rows but the region's and its enclosing row's; an
aggregate (`sum`, `min`, `max` — a fold is a reduce on `data-on-mutation` or a
`#Pipeline`); and an expression in markup, where the answer is another derived
column ([focus and ARIA](docs/accessibility.md)).

## Values

| Attribute | Meaning |
|---|---|
| `data-text-format="plain"` | the default spelled out: the looked-up value as text |
| `data-text-format="datetime"` | the value as a moment in the reader's language and clock — `Aug 2, 09:00` to an American, `2 de ago., 09:00` to a Brazilian. A storybook render pins UTC — the checks' frames and pronto's prerendered documents alike — since an ambient zone would make each differ by where it was rendered |
| `data-text-format="time"` | the timestamp as `HH:mm` in the reader's timezone and language, with midnight `00:00`; missing and date-only values have no clock and are blank |
| `data-text-format="date"` | numeric year, two-digit month and day in the reader's language and timezone; `YYYY-MM-DD` is a civil date and never shifts; missing values are blank |
| `data-text-format="date-medium"` | abbreviated month, numeric day and year in the reader's language and timezone (`Oct 1, 2026` in `en-US`, `1 Oct 2026` in `en-GB`, `1 de out. de 2026` in `pt-BR`); `YYYY-MM-DD` is a civil date and never shifts; missing values are blank. Bare language tags (`en`, `pt`) refine their regional format from `navigator.languages` on browser hydration while keeping SSR/storybook renders pinned |
| `data-text-format="language"` | the base language of a BCP 47 code in the reader's language (`en-US` becomes “English” in English); custom language names are preserved |
| `data-text-format="number"` | grouped and punctuated for the reader's language — `1.234,5` to a Brazilian, `1,234.5` to an American |
| `data-text-format="<name>"` | an app renderer, resolved by basename out of the route's `files.renderers` — a pure `(value) => nodes` Jessie module. `interpreter/render.js` owns the node schema, the tag and attribute allowlists, the URL-scheme check and the DOM write, so a renderer emits no markup it was not granted. Currency and fixed-decimal formatting (such as money preserving trailing zeros) is authored as an app renderer granted `Intl` via `surface.endowments` (for example `shell/renderers/money.js` bound with `data-text-format="money"`). A name colliding with a built-in is refused |
| `data-value` | bind a form control's value from the row. A control the reader has touched is left alone until its form submits or resets — regions re-bind on any change to their table, so binding through would wipe an unsent edit. Checkboxes are exempt: their value is the state, and a refused toggle must roll back where the reader can see it. In a hidden input, `{now}` is the terminal's clock and `null` is JSON null |
| `data-value-adapter="<module>"` | the [adapter](#adapters) a control's value crosses |
| `data-bind-open="{field}"` | on a component with an `open` property and an `openchange` event: the row's boolean, written when the reader opens or closes it and admitted when the row changes |
| `data-value-label="{field}"` | on a `ui-combobox` bound by `data-value`: the label of a selection its list has not loaded, or an array in step with a `multiple` value. A label the list has shown wins |

An SVG `g[role="tooltip"]` follows pointer movement over its parent group.
The terminal translates it beside the pointer, flips at the viewBox edges and
keeps an eight-unit inset. Pointer leave and keyboard focus restore its authored
position. Visibility and appearance remain CSS; pointer placement holds no row
state and grants the renderer no event or DOM authority.

### Adapters

A control is the one holder that does not keep a column's canonical spelling: a
`datetime-local` holds local wall time with no zone, and the column holds an
instant. `data-value-adapter="<module>"` names a Jessie module whose value is
`{format, parse}` — `format(value, {zone})` fills the control at bind,
`parse(text, {zone})` makes the column at serialize — one module for both
directions, because two halves that can drift are two bugs. The reader's zone
arrives as data, resolved on the first temporal binding and retained for that
screen render; an explicitly supplied zone takes precedence. Screens with no
temporal bindings do not initialize a host date formatter. The adapter role
is endowed with `Intl` undeclared, every host
default refused: a service names its locale, its `timeZone` and the instant it
formats, a locale the host lacks throws, and services are constructed with
`new` (the guard wraps each service without exposing its constructor). An adapter stores numbers — the offset `longOffset`
names — and classifier answers, never a formatter's text, which is the host's
ICU data. Which instant a daylight-saving gap or overlap means is the module's
policy. The terminal ships `wallclock.js` (`datetime-local`) from
`/omnishell/components/`; an app's own lives under `shell/handlers/`. A control
naming none forwards its text unchanged — `date` needs none — and one wanting
seconds says `step="1"`. The value is computed at the click from the control's
current text rather than materialized through a draft row and a derivation:
both inputs are in hand at that moment, so a watermark, a sink and a join
would buy nothing.

## Mutations

`<form data-entity="<table>" data-action="…">` is a command, and it goes
through the same collection layer as everything else, optimistic writes
included:

| `data-action` | Writes |
|---|---|
| `create` | a new row; the form mints its key, because every write carries one so a retry is idempotent |
| `update` | patches the enclosing item's row — a `name="id"` input does not retarget it |
| `upsert` | the row for this natural key — a declared unique, else the primary key — existing or not |
| `delete` | the enclosing item's row, or every row `data-filter` names |
| `navigate` | nothing: with `data-route`, the form's named inputs fill the route's `:params` at submit |

Each is a word of `#Machine.#MutationOp` ([`machine.cue`](machine.cue)), the
one mutation vocabulary; `create` mints its key, so a retried create carries
the same key and is a join on the wire (the gateway's
`resolution=ignore-duplicates`, mecha `docs/proxy.md`), never a duplicate;
`data-sync.js` `add` runs the entity's validations as an insert, nothing more.

A form with `method="dialog"` closes the nearest `ui-dialog`, `ui-alert-dialog`,
`ui-popover` or `ui-drawer` around it once the store accepts the write, through
that overlay's `data-bind-open`.

A file input carrying `data-upload` sends its blob to the store's object
bucket first, and the row carries only the resulting key. Validation is the
platform's: the native constraint attributes the compiler derived from the same
CEL that became the SQL check, with the message as markup beside the field.

A `<button type="button" data-file-choose="photo">` opens the same form's
`<input type="file" name="photo">` on trusted activation. The input must
declare `data-upload` or `data-image-file`. A selection, preview or cancellation
is transient. Only submission contributes a value to the mutation. Replaying a
row needs neither the picker nor the original file.

A file input carrying `data-image-file` contributes a JPEG data URL to its
named field. The form provides an image with `data-file-preview`, a button
with `data-file-remove`, and a localized `data-file-error` element. The
picker's `data-pending` supplies the validity message during conversion.
A caption input can use `data-file-caption` for the value to send with an
uncaptioned image. JPEG, PNG and WebP inputs up to 16 MiB are decoded and
re-encoded at a maximum edge of 2048 pixels and an encoded limit of 1 MiB.


## Links

An internal link names a route, never a path. The terminal composes the address
from the route table and the page's locale (`routeHref`,
`interpreter/fragment.js`), so the same markup addresses `/regras` and
`/es/reglas`.

| Attribute | Meaning |
|---|---|
| `data-route="<screen>"` | the route whose address becomes this element's `href`. A screen no route serves is a `ProgramError` |
| `data-param-<name>` | the route's `:name`. A param the route takes and the markup does not declare is a `ProgramError`; one declared and bound empty drops the `href`, because the row is saying there is nowhere to go |
| `data-route-fragment` | a section id appended to a routed link, encoded after its locale query. The full address works with an asset `<base>`, copied links, and new tabs |
| `data-locale="<tag>"` | address the link in that locale instead of the page's — a language switcher is the same link in another locale |
| `data-locale-current` | on a link naming a locale, `aria-current` (the attribute's value, or `page`) when that locale is the page's |

Blob downloads served at the origin (`capabilities.blobs: true`) use
`href="/blobs/mecha-objects/{key}"` rather than a relative path, which resolves
against the page's `<base href="/shell/">`. `check markup` admits `/blobs/`
links whenever `blobs` is enabled in `.pronto/shell/index.json`.

Set `<html data-home="scores">` in an entry to serve the `scores` screen at
`/` and each locale root. Hosts can share a shell config and choose a different
home in each entry. The browser, prerenderer and request renderers read the same
attribute. The screen keeps its original address, and links to it use the root.
The displaced root leaves the navigation strip. A home must name a screen with
a route that can be opened without parameters. Static documents are generated
only at addresses where the selected route declares `prerender`. A browser-only
entry can also pass `home` to `createShell`. If it supplies both declarations,
they must agree.

## Behaviour

| Attribute | Meaning |
|---|---|
| `data-on-<type>` | a reduce woken by a DOM event type, resolved like any Jessie module; what it receives is [the reduce contract](GUIDE.md#the-reduce-contract) |
| `data-on-mutation` | woken by a row changing rather than by a reader — the fold seat |
| `data-handler` | the handler a binding site names |
| `data-key='{…}'` | a key in APG's set submits the form it names, the way a form with no submit button submits on change. A literal form id naming nothing throws; an interpolated one resolving to nothing is a no-op |
| `data-drag-handle` | the grab point within a row template; its presence makes a region's items draggable |

### Copying

| Attribute | Meaning |
|---|---|
| `data-copy="{pix}"` | on a `<button>`, the text a press puts on the clipboard |
| `data-copy-from="<region id>"` | on a `<button>` that also sends a command, the region whose answer the press copies |
| `data-copy-answer="{ask}"` | inside that region, beside `data-copy="{value}"`: the press this row answers |
| `data-copy-state` | set by the terminal on the button: `pending`, then `copied` or `failed` for two seconds |

`data-copy-state` is for the stylesheet, as a label or a toast drawn by
`button[data-copy-state="copied"]::after`. No event reports it to a handler or a
machine: whether the browser took the text is in no row, so a row written from
it would differ when the session is replayed. For the same reason the button's
own animations and transitions reach no `data-on-animationend`. Style the state
without moving the layout: a handler that reads a pointer's or a scroller's
position would read the difference. A label drawn by `::after` is part of the
button's name; `aria-live="polite"` on the button has a screen reader say it.

A link to share is absolute, so it starts at `{.site.url}`:

```html
<button type="button" data-copy="{.site.url}/?invite={id}">Copy link</button>
```

A value the server holds until it is asked for takes one press:

```html
<form data-entity="payout_copy_ask" data-action="create">
  <input type="hidden" name="advance" data-value="{id}">
  <button data-copy-from="payout-copy">Copy</button>
</form>
<div id="payout-copy" data-live="payout_copy" hidden>
  <template data-item><data data-copy="{value}" data-copy-answer="{ask}"></data></template>
</div>
```

The press has an id. A `create` form's row takes it as its key, and a form
whose control gives the row another key is refused. A `data-on-click` handler
reads it as `event.press` to write where it likes; a machine's `click` does not
carry it. The answer row carries it
back, so a row left by an earlier press is never copied. Only the region's own
rows answer, not those of a region nested in it.

The copy fails when the answer's `data-copy` is empty, when the form's write is
refused, when the browser denies the clipboard, and after ten seconds. A write
the browser is still holding by then, as while it asks the reader, cannot be
taken back and may yet land.

The clipboard is promised the text during the click because browsers refuse a
write begun later. Under `?clock=manual` nothing is written, and an answer
shows as `copied` whatever a browser would have said. The text is in the page
while its row is: delete the row once it has served.

### Pasting

| Attribute | Meaning |
|---|---|
| `data-paste="<field name>"` | on a `<button>` inside a form, the text field of that form a press fills from the clipboard |
| `data-paste-empty` | beside it: only while the field is empty; a filled one leaves the press a plain one |
| `data-paste-state` | set by the terminal on the button: `pending`, then `pasted` or `failed` for two seconds |

```html
<form data-entity="lobby_tab" data-action="update">
  <input name="join" required>
  <button type="button" data-paste="join">Paste</button>
  <button data-paste="join" data-paste-empty>Join</button>
</form>
```

The field takes the text as it takes a reader's own paste: `input` and `change`
follow, and `maxlength` holds; `minlength` would not, so a field with one is
refused: use `pattern`. An `<input>` drops the space around it. A submit
button then submits the form, which has a `data-action` and refuses what it
always would. Only a press of the button, or its shortcut, reads the clipboard:
Enter in the field submits what it holds.

A browser may ask its reader before it lets the text be read, so the press
waits for as long as that takes, unless the form is submitted or another paste
is pressed in it first. Refused, with no text to give, or with the field no
longer the reader's to edit, the button shows `failed`, a submit button's form
shows its `.invalid` if it is, and the reader is left at the field. Under
`?clock=manual` nothing is read and every paste fails. The state reaches no
handler, as a copy's does not.

A default is cancelled only for a gesture the
markup declared; the displacing set is `contextmenu` (`DISPLACING_EVENTS`,
`screen.js`). Why each is so is [machines](docs/machines.md#gestures-and-cancels).

## Machines

A chart's grammar is `#Machine` in [`machine.cue`](machine.cue), vetted by
`cue vet` at generate and mirrored in `interpreter/lint.ts`.

- **Closed over one row.** Its state is its `field` on a row, which belongs to a
  `tab` or `device` table ([machines](docs/machines.md#the-chart)); leaves see
  `{items: [row]}` and the event, `at` included, and nothing else; every transition lands as
  one stated row. A singleton region with no `data-empty-row` requires a
  filter pinning `id` and binds
  the entity's literal field defaults, then its filter's equalities, then
  `{[field]: initial}`. An explicit `data-empty-row` supplies the whole row.
  `shell.yaml` carries literal defaults on each field's `default` under
  `schema.<table>.fields[]`. `defaulted: true` records a SQL default even
  when it is an expression, so markup lint accounts for pending rows whose
  defaulted columns have not arrived. SQL expressions supply no literal
  value, and `context` is refused. `subject: true` records a default that
  is the session's subject (`auth_uid()`): the store states the session's
  user on a row it inserts, there and in the owner column of the table's
  access, so a pending row is already its writer's.
- **Data, and value positions.** Targets, state names, `initial` and
  raised types are data. A `guard`, an `assign` value or an `after` delay is a
  literal or a Jessie module called `({context, event}, params?)` with literal
  `params`; an assign string is a module reference exactly when it names a
  declared module. `{type: "event", params: {field}}` reads the event's
  `value`, `checked`, `valueAsNumber`, `key`, `pointerX`/`pointerY` in
  integer parts per thousand of the affordance's own box, `scrollY`/`scrollX`
  in integer parts per thousand of the scroller's scrollable range (`0` when
  there is no range), or `atEnd`/`atStart` (booleans: block-axis remaining
  distance within the element's computed `--scroll-reach` plus `1px`).
  `scroll` is coalesced to one delivery per animation frame; `scrollend`
  uses native browser `scrollend` with no synthetic fallback timer.
  Both listen passively; machine regions listen in capture phase for nested
  scrollers and identify each scroller by its own `id` (`scrollLint` refuses
  `data-on-scroll`/`data-on-scrollend` without one).
- **Beyond the key sets**, `<type>@<dom-id>` narrows an arrow to one affordance
  and a target prefixed `.` resolves against the enclosing compound state.
  `raise` is delivered after the writes through the reduce's `step()`, under
  its [cap](docs/data.md#the-step-after); `after` is armed on entry, cancelled
  on exit, re-armed by a self-target and timed by the terminal's clock;
  `parallel` regions share the row over disjoint columns (`parallelLint`); a
  `final` substate takes the parent's `onDone`.
- **Refused**: `invoke`, `sendTo`/`emit`, actions naming JavaScript,
  `customElements.define`, shadow DOM. Event keys are DOM types plus the
  synthesized `refused` and `sync_ack`; `*` is not a wildcard.
- **Components** are CUE tags — `omnishell--<name>`, `<app>--<name>` — expanded
  at emit into this vocabulary; the tag survives as an inert wrapper.

### Effects

An arrow's `effect` is `{op: create | update | delete | upsert, entity?,
token?, filter?, values?}`, its `values` literals, `{now}`, the event
leaf or a module, interpolated against the post-assign row. `op` is the four
words of `#Machine.#MutationOp` ([`machine.cue`](machine.cue)) the store
performs; the whole vocabulary — a form's actions, `reduce`, and the ops a
cluster-side interpreter runs — is defined there once, each word classified by
what happens if the write happens twice, and every consumer narrows it. The terminal
performs it through the store and answers the region's charts with `sync_ack`
(carrying `token`) when the store settles it, and with `refused` if the write is
withdrawn, possibly after. An immediate store error also delivers `refused`:
`NonRetriableError` carries `kind: "refused"`, and other failures carry
`kind: "failed"`. Either aborts the rest of that batch. A chart that offers
retry should handle `refused` in every state where a pending write can fail.

| Level | Name | Guarantee | Durability |
|---|---|---|---|
| 0 | `projection` | a function of the row; changes nothing | — |
| 1 | `ephemeral` | a write to a browser-owned row; settles | `tab`, `device` |
| 2 | `compensable` | optimistic; on `refused` the speculative row is withdrawn, never undone by arithmetic | `offline`, `live` |
| 3 | `replicated` | a join-semilattice write; out-of-order CDC converges | `server` |
| 4 | `external` | at-least-once delivery, exactly once by token; compensation is explicit | outside the cluster |

The level is the entity's, never the chart's: `#DurabilityEffectLevel` in
[`machine.cue`](machine.cue) maps the durability `shell.yaml` carries to it, a
chart states none, and `machineLint` reads it off the row an effect writes —
the named entity, or the region's. A compensable write in a chart with no
`refused` arrow is refused, as is a write to a row the emitted schema does not
declare ([machines](docs/machines.md#effects)).

## What the terminal stamps

Hooks a stylesheet or a test observes and never writes:

| Attribute | On | When |
|---|---|---|
| `data-state` | the screen root | its lifecycle — `empty`, `loading`, `populated` from the query; `gone` when a top-level slot loses its row and the route declares that state; `form-submit`, `success`, `validation-error`, `network-error` from the form engine |
| `data-submitting` | a form | its write is in flight |
| `data-pending="true"` | a row's node | the row has not synced yet |
| `data-enter` | a row's node | it is arriving; removed once its entry animation settles |
| `data-exit` | a row's node | it is leaving; it is also `inert` and loses its ids, because its replacement may carry the same ones |
| `data-dragging` | a row's node | it is being dragged |
| `data-entering` | the arriving `.shell-screen` | the frame before its entry transition |
| `data-navigating` | the document's root | a navigation is under way: set as it starts, cleared once its screen is presented and its page view counted, or once a failed one has put the outgoing screen back or an aborted one has no navigation after it |

## The escape

`data-hatch` mounts a vendored unit, and `data-prop-*` are its props in —
resolved against the row by the same binder as every other attribute and
resynchronised on every refresh, so a hatch sees a current-value feed rather
than a message it has to keep up with. What comes back out is named and
request-shaped, and crosses rebuilt and frozen by the shape its raise declares (`rebuildDetail`). Both
are the unit's ports (shell.yaml `units.<name>.ports`): the region a mount
sits in must be a table the unit `reads`, and a `data-on-<event>` on the mount
must be one it `raises` — the mount refuses the rest, and `check markup`
reports it first, with any raise no mount handles. An `agent` unit also
carries a `memo`: the terminal answers a question whose row the memo table
holds without posting it, and writes the unit's answer as a row on the
question's key before the mount's `data-on-*` hears it
([the terminal](docs/terminal.md#the-seats)). This is
the only rung where code the terminal did not emit runs on a reader's device.
A unit declares its seat by its `isolation`, a `realm` (an iframe) or an
`agent` (a worker); what each seat grants and performs is `terminal.cue`'s
`hatch`, and what each buys and what an app owes an answer is
[the terminal](docs/terminal.md#the-seats).

## Rejected

- **A component per screen, bundled** — the artifact a reviewer signs would
  not be the artifact that runs, and every rung below the screen is built on
  those being one file.
- **`data-t` and `data-msg-attr` for message keys** — a message is another
  placeholder prefix in the one expression the binder already resolves, as a
  route parameter is.
- **`aria-pressed="{mines == 10}"`** — an expression grammar inside every
  attribute, where `data-project`'s `eq` already answers the comparison once
  per region, as a closed clause set a reviewer can finish reading
  ([focus and ARIA](docs/accessibility.md#what-the-projection-refuses)).
