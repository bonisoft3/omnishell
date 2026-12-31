---
type: concept
title: Screen updates
description: "How the terminal changes the page when data or state changes: rows moved by key, bodies replaced when their source changes, state stamped as attributes that stylesheets draw, and a served document taken over in place."
---

# Screen updates

A screen is rendered once from its markup; after that the terminal changes the
page in place. **When data changes**, rows are moved by key and a body is
replaced when its source changes — there is no virtual DOM to diff. **When state
changes**, the terminal stamps it as attributes and a stylesheet draws them.
Where and how nodes are created at all — the renderer's allowlist, the security
boundary — is [the terminal's](terminal.md#where-nodes-are-created).

Navigation keeps the outgoing screen visible while the destination loads in a
hidden mount. Its subscriptions and automatic writes pause, but its presentation
stays in place. Preparation includes settling derived writes and navigation intents, so a
resolver route does not flash between the source and its final destination.
Once the destination is ready, the shell switches its stylesheet
and visible mount together; a superseded navigation cannot take the screen.
Host-DOM hatches start after the destination is visible, so they can measure its
layout, and the outgoing hatches stop at that handoff. A failed load keeps the
outgoing screen and restores its interaction while reporting the error.

## When data changes

The terminal never diffs a virtual tree; keyed reconciliation is the bill for
that. Three mechanisms, each owning one kind of change:

- **Rows** reconcile in `screen.js`'s keyed loop: the `live` Map keyed on
  `row.id`, surviving nodes moved with `Element.moveBefore()`, or with
  `insertBefore` for a node not yet connected or on an engine without
  `moveBefore`.
- **Bodies** — a renderer's output — reconcile by `render.js`'s memo on the
  renderer identity and interpolated source string, compared before anything is
  parsed. Changed descriptions rebuild the body. Within a region's refresh pass,
  equal inputs to the same pure renderer share one description; each target
  still gets its own DOM nodes and scoped SVG identities. The pass discards
  these descriptions on completion, so no cache invalidation spans data updates.
  First adoption keeps an identical served tree only after building the
  renderer's sanitized nodes and comparing native node equality, including
  attributes and sibling count. A sole identical text node uses a fast path.
  Matching text inside different markup does not qualify; stale or unsafe
  attributes force replacement. Scoped SVG gradient IDs can also differ and
  force replacement. SVG tooltip behavior is attached once to the selected
  tree, whether adopted or newly built.
- **The static skeleton** has morphlex (`morphScreen`), which never enters a
  list or a hatch and keeps what the reader typed (`preserveChanges: true`);
  it brings a screen to a newer template, served or running, and its rows to
  the newer item ([a pre-rendered page](#a-pre-rendered-page)).

Browser regions share a four-millisecond work budget, checked before binding
and between list rows. An exhausted budget yields through the browser scheduler
(a timer on browsers without that API). This is cooperative: an individual row
can exceed the budget. A resumed pass checks region ownership before proceeding;
new data queues behind the pass, and settlement includes the pending work.
SSR and fixture rendering do not yield. This changes scheduling, not the rows
queried or the conditions for admitting a coherent cached document.

Browser startup uses the same budget around store creation. SES installation
yields before atomic lockdown, and module evaluation yields after sealing,
before opening its trusted evaluation window. Application code always awaits
the shared sealed-realm promise; these task boundaries do not expose a partly
locked-down realm to a Jessie module.

Linked-screen prefetch insertion uses the shell's budget after presentation.
Adding hints starts native browser acquisition, so insertion itself yields;
the hint set and order remain unchanged. The shell awaits completion, and a
resumed insertion checks its navigation still owns the work. Critical preloads
remain synchronous.

## When a deployment lands

A release is its entry. The door serves every file a page runs or fetches at
its content address, `_immutable-<sha256>-<name>` beside the file, and every
entry document carries the map from logical path to address
(`#pronto-assets`, written by `server/release-addresses.ts`, which bundles and
code-splits JS modules into content-addressed chunks while keeping logical entry
paths in the map): native imports
resolve through it as an import map, and everything the terminal fetches —
templates, stylesheets, handlers, renderers, adapters, validations,
catalogues — through `assetURL` (`preloads.js`). The map pins the names a page requests to the release it loaded. The worker checks immutable bytes against the address on both cache hits and network fills. If the origin retires an address, the worker drops entries that name it so the next navigation can boot the repaired release.

The service worker keeps immutable assets as it serves them. On a document
navigation it can paint the entry it previously kept for that URL and
revalidate it in the background. In-app navigation makes no document request,
so once the shell presents a different path or query it asks the worker to
fetch that entry under the same cache rules. A visited URL can reopen offline
once its entry and the assets it needs are available locally. On an uncontrolled
first visit the shell hands the worker the release assets observed during boot
and the declared module preloads. The worker fills missing copies before
keeping the initial entry, and never rewrites a copy it has verified: a browser
closed while one is replaced loses it. A module-preload hint that the origin reports missing can be skipped if the boot did not use it.

An open page learns of a deployment by asking its own address past the worker,
when it is shown again and every five minutes, and reads the map the answer
carries. The difference between the two maps decides what it does
(`release-plan.js`):

- **what the page only links to** — `/docs/`, images and text — changes nothing
  it runs, so the page only swaps the map `assetURL` reads.
- **a screen's template or stylesheet, a catalogue, or a handler**: taken in
  place. The page takes the new catalogues and swaps the map `assetURL` reads in
  one task, before any template is fetched, so neither a morph nor a screen
  mounted meanwhile reads one release's markup against the other's words; a
  catalogue asked at the older address and answered after is asked again at the
  newer. Each held screen whose files moved is then morphed to its new
  template, carrying what the reader typed through the morph, and its
  stylesheet swapped once the new one has loaded what it imports; the screen on
  show and the strip are written in the new words at once, and a held screen as
  it is shown again. A handler is a pure function looked up as it is called, so
  a held screen's next event takes the new one and a chain already running ends
  on the one it began on.
- **a catalogue that drops a key** cannot be taken in place: a held screen
  names the key until its morph lands, and its newer template names the newer
  keys from the first word it localizes, so neither order is safe. The page
  restarts, as below.
- **anything else** — a renderer, a validation, the config, a shared
  stylesheet, the interpreter — is code the page runs: it restarts into
  the new entry. It waits while an editable control is focused, a file is
  selected or a form submits; before the reload it records edited identifiable
  controls and `tab` rows, and drops the entries the worker kept, each of
  which names the older release. Rows return only when their schema is
  identical. Recovery belongs to the account that saved it; signing out or
  switching accounts discards it. A plain-text draft stays text when its
  control becomes a rich editor. Passwords and file contents are never
  serialized.

A template that cannot be taken is a deploy that broke the screen, and the
shell's banner takes its place, as a boot's that failed does; one the network
failed to answer is an outage, and the screen on show says `network-error`.
Templates are taken one at a time in the order they arrive: a later one
landing first would be morphed back to the earlier.

On a table read lazily a view is a subset still loading until its rows and its
embeds' have arrived; the store holds its wakes until then, so the keyed loop
never binds a row whose embed is missing ([data](data.md#a-table-read-lazily)).

A list's first rows are painted as soon as they are read, each region nested
in them hidden until its own row or rows are bound. A row the document already
draws is kept, with the regions nested in it on screen while they are read. A
row that arrives in a later pass is painted once the regions nested in it have
made their first attempt. The screen says `populated` once its top regions' rows are
painted and no region says an outage. A nested
region whose first read fails lets its row in standing empty and says
`network-error`, retrying on its backoff; whichever region in outage reads
again last puts the state back, however deep it is. A read that never answers
thus holds neither its row nor its list's later passes. What a
`data-on-mutation` handler reads as it starts is read for its region: the rows
are painted without waiting for it, and a read nothing answered is the region's
outage, retried by a pass that folds again. A refused one is an error, and is
not retried. A render that throws
once the store has answered is said on the console and retried on the region's
backoff, as an outage is.

Every number below was measured in Playwright's Chromium.

### Node state must survive a move

The metric is node-state survival, not operation count. Swapping two distant
rows of a 20-row list, each holding a sandboxed iframe:

| strategy | DOM ops | iframe reloads |
|---|---|---|
| keyed loop + `insertBefore` | 13 | 13 |
| keyed loop + `moveBefore` | 13 | 0 |
| udomdiff | 2 | 2 |

A library that creates nodes is out before any measurement, because node
creation is [the security boundary](terminal.md#where-nodes-are-created); morphdom
and morphlex pass that test, handed two real trees they create none. A keyed
differ cuts operations sixfold and still reloads frames; `moveBefore`
performs the same moves and reloads nothing, and udomdiff calls `insertBefore`
with no injection point, so the two cannot be combined. The cursor cascade the
loop pays — 997 moves to exchange two rows of 1000 — is linear, sub-millisecond
at every size a screen renders, and free once each move keeps its state.

**The body memo covers the case that arises.** An unchanged 180-block article
costs 0.0003 ms to compare, against 2.0 ms for morphdom to find the same
nothing. When a body does change, morphdom keeps every node and the reader's
selection where `replaceChildren` keeps none — but that is a body changing
under a reader's eyes, which an article read here and edited elsewhere never
does.

### On a feed, the libraries lose on their own terms

Against morphlex, idiomorph and morphdom, with each post a row holding ticking
counters, an unsent draft, a sandboxed embed, a running animation and a nested
comment region:

- **They key on `id`; a region's rows carry `data-id`.** Without a real `id`
  all three morph rows by position: the order looks right, every survival check
  passes, and the node holding a reader's half-written reply now sits under a
  different post. The loop's `row.id` is a stronger key than any library derives
  from the DOM.
- **A DOM-to-DOM morph needs a throwaway target list** of N bound rows before it
  can compare. At 200 rows a ticking counter costs 1.0 ms in the loop against
  7.0 ms in morphlex and 7.7 ms in idiomorph.
- **morphdom does not use `moveBefore`**: one post arriving at the head of a
  200-row feed reloads 201 iframes and drops focus.
- **Five behaviours would have to be re-taught through callbacks**: exit
  animations (`playExit`), nested regions (another hydrator's output, absent
  from any target tree), unsent input (`_prontoDirty` — idiomorph's
  `ignoreActiveValue` clobbered a draft in a row the reader had left), hatch
  lifetime, and once-per-node form wiring. No library offers an order-only API.

### What would reopen it

- **A body that changes under a reader's eyes** — a live preview, a streamed or
  generated body, comments appended while reading — makes morphdom right for
  `render.js`: it creates no nodes, so the allowlist keeps owning them, and no
  keying is involved.
- **The cursor cascade showing in a profile** wants a longest-increasing-
  subsequence pass over `screen.js`'s own `order` array: about fifteen lines,
  no dependency, no target tree, no `id` invariant.
- **Grafting server HTML into a live screen** is morphlex's
  `morphInner(parent, target)`. It re-inserts inter-element whitespace it
  refuses to match, so pretty-printed item markup costs extra operations per row
  per pass.

## Reopening a route offline

Closing the browser and opening the same URL in airplane mode has no general
same-page, same-data guarantee today. Three different things can survive a visit.

| What survives | Current browser behavior |
| --- | --- |
| Route and shell | A cacheable entry and locally available dependencies can boot the visited path and query. The [[../playwright-tests/recovery.pw.ts|offline route regression]] closes the tab, stops the origin and opens a fresh tab in the same browser context. It checks the screen and runtime release. The offline expense regression below also closes and relaunches the browser with the same profile. |
| Data shown | A kept M-SSR document can paint its last buffered rows. The worker strips request-only reads. Adoption queries the store again. `device` rows persist locally; `tab` state normally ends with the tab. Server reads require connectivity. Cached HTML can therefore show a value that the reopened interactive query cannot reconstruct. |
| Edits | The browser's IndexedDB outbox retains queued replicated mutations for replay. A queued edit records an intent; reconstructing a list also requires its base rows, membership and ordering. Text typed into an ordinary form has no general close-and-reopen persistence contract. |

An `offline` entity gets eager acquisition. On a replicated route,
[[../interpreter/data-sync.js|the browser shell]] can checkpoint the collections
a visit acquired for the installed release, including the subsets acquired from
a lazy `live` collection: public ones, and with a session the subject's own.
A visit is kept under the subject it was read as and restored for that subject
only; each account keeps its own visit of a path. Signing out or deleting the
account removes the visits and eager snapshots any release kept for it; the
writes it queued stay in the outbox and replay when it signs in again. The [[../../../libraries/mecha/packages/client/src/mecha-client.ts|Mecha client]]
also supports eager, subject-scoped shape snapshots through a SQLite bridge
or an explicit snapshot store. The browser host supplies an IndexedDB snapshot store for eager `offline` tables.
Each complete acquisition replaces the stored base for that app, shell configuration,
table and subject. A browser reporting offline can reopen a retained entry, query
those rows, and overlay pending edits from the existing outbox. A reconnect resumes
live acquisition and replays the edits. The [[../playwright-tests/recovery.pw.ts|offline expense regression]]
reloads a private list with a pending insert, relaunches the same profile offline, and checks replay and account isolation after reconnect.
Its signed-in lazy regression reopens a visited private subset offline for its
account, shows nothing of it to another account on the same profile, and
checks that signing out forgets it.
The entry still has to be cacheable. Account-private HTTP responses stay out of the worker cache.
Revocation has a window: a revoked account's rows stay on the device until
reconnect, when the gate refuses the shape and a move-out removes them at the
first poll. Only a `replicated` route reopens offline, for every reader; a
`server` table, a server aggregate or an offset page stays online.
See [[data#A region's rows]] and [[data#Stored rows and a newer program]].

### Which routes can work offline

Pronto emits `offlineReads` from the screen's derived reads, embeds, writes
and forms. It describes collection access. The installer still needs evidence
for the exact URL, locale, account, assets and actions before it can promise
an offline workflow.

| Emitted value | Rule | Offline adoption today |
| --- | --- | --- |
| `local` | No remote collections in the screen projection, including zero reads, subject to the app-wide exception below. | Adopt a kept document immediately. Device rows can restore personalization and tab rows start fresh. |
| `replicated` | Remote collection access is limited to `offline` and `live`, with no server-computed read. | Adopt a retained entry offline when the release has a collection checkpoint for its address under the current subject. Each lazy read requires a matching acquisition receipt. |
| `online` | A required collection has server durability, a read is server-computed, or every registered collection in a nonempty app is server-only. | The screen has no offline workflow guarantee. |

An app with zero registered collections can have local routes. Older releases
without the projection keep the previous wait-for-network behavior. The
proposed author opt-in would require the compiler to check an offline
workflow's dependencies. A mixed app can retain online-only destinations. Its
offline navigation should identify them as “Requires connection”; a direct
link should keep its URL and offer a way back to available work. An app-wide
opt-in cannot make a server read local.

### Snapcards as a testbed

The four landing screens (About, Kids, Printed and Teachers) project local
collection access. The other six screens project replicated access. Reading
a saved deck at `/explore/:deck/:card` also needs that deck's flashcards,
pictures and the text used for the selected language. Other languages can be separate groups. Starting a
new generation and paying for a print order involve external services.
Generation drafts and local print preparation can have their own guarantees;
the route's collection classification cannot authorize those external steps.

The [[../test/engine-confidence/offline-snapcards.ts|Snapcards restart probe]]
visits `/en/about`, changes the device theme, closes Chromium, reopens the
same profile offline and changes the theme again. It waits for adoption
before testing interaction and reports image load state separately. A
staged release restored the dark theme and accepted the offline switch to
light. Its three illustrated cards were missing with an uncached seed-image
endpoint. That fixture establishes no result about reuse under the production
image cache headers.

#### What the card screen tells the compiler

The [[../../../apps/snapcards/tests/handlers.test.ts|three-card study test]]
runs the emitted flip chart and the selection and navigation handlers over
acquired rows. With the three English words present it can flip every card,
advance and finish. With a Spanish deck title and only two Spanish words,
selecting the third card keeps its original English word. The background
observer asks for a translation. Supplying the third word lets the same card
display Spanish and silences the request. This exercises the interaction with
in-memory rows. Browser restart still requires durable query coverage.

The [[../../../apps/snapcards/screens/card.html|card screen]] already binds the
deck parameter, orders its cards, binds their pictures and links to each
locale. Those declarations give the compiler a deck-scoped query and identify
the locale change as navigation. Row values supply the actual picture URLs.
The translation read is scoped to the deck and includes every language.
Neither it nor the presence of a translated deck title says that every card
has a usable word in the selected language. Snapcards tests that condition in
its selection handler. Its immediate card view permits original text while
the background observer acquires missing words.

Start with zero new author fields. Infer the conservative read set and reuse
it for prefetch. If an app needs to advertise a complete translated deck,
expose that existing completeness condition as a derived query over the
deck and language. A predicate over the acquired rows can invalidate readiness
when a fourth card arrives. Adding an offline flag to the translation entity
would convey none of this. If an author needs to distinguish independently
usable parts of one screen, attach the query to the screen region or action
that needs it. The same result can control a language link, a retry affordance
or a loading state. Error recovery also needs the cause of failure and an
action that can resolve it.

#### Cold restart in Chromium

The [[../test/engine-confidence/offline-study.ts|restart probe]] visits an
isolated release online, closes Chromium, then opens the same profile with
networking disabled. These results used staged app assets, fixture rows and
cacheable public documents. Snapcards and Truco Arena used a fixture Electric
endpoint. The offline launches retained the profile and received no injected
rows. The [[../test/engine-confidence/README|runner instructions]] also apply
to a local host with its normal serving policy.

| Workflow | Online control | Cold offline result |
| --- | --- | --- |
| Snapcards, three English cards from Ocean Animals | Opening the deck selected starfish. Flip and Next worked, and starfish, sea turtle and clownfish each decoded its picture. | Both the deck URL and the first card’s own URL adopted after a full browser restart. Flip and Next reproduced the three words, card URLs and decoded pictures in order. |
| Truco, rules | Opened the rules and selected the Argentino panel. | The local screen adopted and the same control worked. |
| Truco, Arena | The local match dealt three identifiable cards from one round. | The SPA rendered its arena screen with zero hand cards. The match entity is device-scoped. The screen also reads live multiplayer collections, while the hand projection uses tab rows. The experiment did not isolate which missing input held up that projection. |
| Golaberto, stadium | A public fixture venue rendered and hydrated. | The saved stadium name painted. Its online-classified screen remained server-rendered. Hosts that decline to cache the document may also lose that initial paint. |

The current CUE projection gives Truco one local route and one replicated
route. A local opponent and a remote table share the arena URL. An offline
promise for solo play would need the local match to rebuild its hand without
waiting for online play or presence. Golaberto has 41 online routes. Even the
chances screen joins live odds to a server-backed group. Within the current
scope its screens have no offline workflow guarantee.

The Deck implementation checkpoints committed public TanStack rows and their
Electric acquisition receipts together in IndexedDB. A redirecting deck entry
and its visited card addresses share those updates. The shell accepts the
checkpoint only for its release manifest. The current and previous release
can each reopen their own entries during an update. Once an address has a
checkpoint, a visitor's or an account's, background revalidation retains its
HTML until the candidate release has a checkpoint for that address. Publication waits for subscribed public
collections and their active query views to finish acquisition. Committing a checkpoint and presenting a route that needs none both acknowledge the URL and its ready release. A release
change marks the retained addresses for online boot, including redirect
sources. They keep serving the previous HTML offline. A candidate that has
presented a route without checkpointed reads can retire its older entry. An offline navigation
to another saved visit reopens that address with its own collection rows.
Card lookups include the deck ID, so
the acquired deck list also answers a lookup before the new tab has selected
a card. The browser HTTP cache supplies the pictures. Reconnecting reopens
the current address against live sync. This covers acquired English study;
requesting a missing translation or making a server-backed edit still needs
connectivity. The Deck visit checkpoint contains public rows. Eager private offline tables use the account-scoped store described above.

### Proposed offline contract

For a declared workflow, “ready offline” should mean that the same account
can close the browser, disconnect, and reopen a supported URL from the same
retained profile. The route must boot a complete installed release and
reproduce its last durably checkpointed query results, including locally
accepted edits. Reopen the route parameters from its URL. A new tab starts
with fresh tab-scoped state. An author can declare a draft as a device entity
when it should survive closing the tab. Pixel geometry, focus and unsaved form text
are separate promises. A missing dependency, incomplete acquisition or
evicted checkpoint withdraws readiness; a partial list must never appear
as a complete empty result.
It holds for a signed-in account as for a visitor
([[archive/2026-12-20-signed-in-reads-and-offline|record]]).

* **Pin the render.** Bind each M-SSR request to one release manifest before
  emitting its head. Resolve its entry, config, catalogues, templates, code
  and matching CSP through that release until the stream finishes. The
  [[../server/worker-document.ts|native Worker]] already renders from one
  packaged asset set. The [[../server/render.ts|container renderer]] reads
  the entry from its image and config and catalogues through the serving
  endpoint, so it currently depends on a matched deployment. The data read
  by the render has its own acquisition and authorization boundary.
* **Publish addresses through sync.** Prepare and retain immutable HTTP assets
  before the database transaction publishes their manifest and advances the
  deployment generation. The release subscription carries logical names,
  content-addressed URLs, integrity digests and workflow membership. An M-SSR
  response can emit hints immediately from its pinned manifest.
* **Use one acquisition group online and offline.** Define the unit by the
  interaction that must keep working, bound to its route parameters, account
  and language. Derive the necessary templates, modules, styles, query
  predicates and media references from release and screen declarations.
  For deck study, flipping and advancing through the selected deck belong to
  the same group. Switching language can activate another group. If a hidden
  observer requires translations on mount, defer it until that interaction
  or include its actual reads. Omitting a prefetch hint cannot remove a
  runtime dependency.
* **Use the browser's asset cache.** Drive ordinary loads and native prefetch
  from the group. Row results can reveal additional media URLs. Speculative
  links can warm other groups without enlarging the current one. The promise
  applies once required resources have been acquired and while their
  responses remain reusable offline and the corresponding data is retained.
  Use compatible cache headers and matching request variants. A prefetch
  hint can be skipped; a manifest or an earlier successful fetch cannot
  certify continued HTTP-cache residency. Keep one copy of the asset bytes.
* **Keep a consistent release.** Pin each running group's addresses to its
  manifest. A reconnect wakes acquisition of missing dependencies for the
  current desired generation. A rollback can supersede unfinished work.
  Retain old addresses at the origin for clients returning online. Browser
  eviction can interrupt an offline interaction even after a successful
  release handoff.
* **Persist the offline collections.** Wrap the existing Electric-backed
  TanStack collections for `offline` entities with TanStack DB's browser
  persistence adapter. Scope storage by account and compatible schema.
  Rerun the ordinary live queries over restored collections so filtering,
  joins and ordering keep their existing semantics. The outbox owns pending
  intent. Readiness requires all inputs for the route to have finished
  acquisition and persisted, including a successfully acquired empty
  collection. A fresh tab must recover the optimistic edit exactly once.
  The [[../../../libraries/mecha/packages/client/test/persistence.test.ts|SQLite reopen tests]]
  exercise the Node adapter. The browser reload regression covers the eager shape snapshot contract.
* **Update the running page.** Serve the installed entry immediately while
  revalidating. After a committed installation the worker wakes the page;
  a resumed tab reads the installed generation even if it missed that wake.
  The existing release planner decides which changes can be adopted in place.
  Row changes continue through live queries while the next release downloads.
  The stable worker URL remains the repair path if the installed shell cannot
  boot. Repair must preserve queued writes.

A Postgres LSN can describe replication progress within its source history.
A release also needs to know whether it can decode the stored rows and replay
the pending commands. An LSN alone establishes neither, and independent
shapes can have different coverage. Record progress with the checkpoint;
use an explicit schema or capability requirement for compatibility. Defining
minimum or maximum supported LSNs and changing migration admission are
separate decisions under [[../../pronto/docs/schema-change-admission]].

The acceptance test uses a persistent browser profile. Open a parameterized
route on A, acquire an ordered list and its embeds, queue an edit, and record
the displayed row IDs and values. Publish B during an A render, interrupt B's
asset download, terminate the browser, and relaunch it with the origin
unreachable. Check the URL, release, row order, values and pending edit.
Reconnect and verify the edit settles once. Repeat with a rollback arriving
before B's last asset, then with a broken boot repaired by a replacement worker.
These are acceptance criteria for the proposed contract.

## A pre-rendered page

Regions, items, text and filters over collections, styled by CSS, render
wherever a DOM exists. [`interpreter/document.js`](../interpreter/document.js) renders a
route's whole document in linkedom with the interpreter itself: the app's entry
page with the screen in its mount (marked `data-served`), the strip a guest
sees beside it and the head the shell would write (`describe` and the strip are
pure functions over any document, in `chrome.js`, which the shell calls too),
with its canonical, `hreflang` alternates and `og:url` spelled after the origin
it is handed. The head also names the template the screen was rendered from:
`<meta name="pronto-cas">`, `templateHash` of the template's text, which the
shell recomputes from the template it fetches. A document asks for the
terminal's modules after its first contentful paint, observed with a
`PerformanceObserver`, so the page's own bytes have the link until it has
painted. The async loader is in the head, after the release import map, so
acquisition can overlap a still-open HTML stream. Shell activation waits for
both first paint and document parsing to finish. No unit is mounted and no screen script is kept: both are the shell's
to start, on the screen it takes over.

The selected route's existing `files` declarations also supply hydration
preloads. Templates, stylesheets read by the interpreter, and Jessie sources
use fetch preloads; shared stylesheet dependencies use style preloads. These
start alongside the boot modules after first contentful paint, with duplicate
URLs removed. A SPA starts the selected route's source and shared-style hints
as soon as its initial route is resolved, beside its existing template fetch.
Neither path speculates about other routes, data, or images.

[[renderer-lifecycle]] specifies finite render settlement, streaming boundaries
and cache admission. Browser mounting hides children inside an unsettled region
(`[data-hydrating] > *`) so progressive hydration paints without placeholder
flicker. Early streamed paint does not independently hydrate that region: the
shell activation still waits for document parsing. The streaming browser check
holds the response tail open and verifies acquisition without activation
(`streaming-boot.pw.ts`).

Two callers render one:

- **During [[release-preparation-cli|release preparation]]**, `render-documents.ts`
  renders each opted-in route once per locale with an empty store. The screen
  stays in `data-state="loading"`. A slot may show its authored `data-empty-row`.
  Lists have no empty note until a read confirms they are empty. When sign-in
  is required, the document hides the navigation and screen until the session
  and entry role are confirmed. All static text is public.
- **On request**, the server terminal renders one with its rows, against the
  deployment's origin ([the terminal](terminal.md#the-server-terminal)).

The service worker paints a navigation from the entry it kept and revalidates
behind it, so a document on show can be a deploy and any number of row changes
old; it names its own release, so the files the shell fetches to take it over
are the ones it was drawn from ([when a deployment lands](#when-a-deployment-lands)).
The shell takes it over where it stands, by the mechanisms that let a live
screen own markup it did not render
([`served-adoption.test.ts`](../test/served-adoption.test.ts)):

- **The skeleton is kept, or morphed.** The first `show()` hands the served
  screen to `interpretScreen`, which prepares the screen's template as a mount
  would and reads the served tree against it (`adoptTree`): what a render holds
  only in memory — a placeholder attribute's template, a list's item templates
  — is set on the served node it became, the route's declared host-DOM hatches
  mount in place, and the words are rewritten only where the catalogue says
  otherwise. Where `pronto-cas` is not the fetched template's hash,
  `morphScreen` brings the skeleton to the template, entering slots, which
  nothing has bound yet, but no list or hatch, and leaving every bound text and
  attribute as served until its binding writes it; a region's own attributes
  are its read, and take the template's. A served tree that is not its
  template's render is a `ProgramError`, not a partial adoption.
- **Rows are adopted by key.** On a region's first pass, a child already
  carrying a row's `data-id` becomes that row's node instead of a fresh clone
  (`stamp` in `screen.js`), its bindings read off the item template, and the
  pass binds it to the row as the store holds it now; a row the store no longer
  holds goes with the sweep. A row an older template drew is morphed to the
  current item first, as the skeleton was. What a region renders must survive a parser: its empty note
  in a table section is a row, since a `<p>` there is moved out of the table
  when the served page is read
  ([`m-ssr-hydration.test.ts`](../test/m-ssr-hydration.test.ts)).

A link answers its click at once (`nav-feedback.js`), pulsing and `aria-busy`
until the screen it asked for is on show, which can take seconds on a cold route.

Nothing on show is replaced, so the reader's focus, scroll, selection and
anything typed stay where they are; a control typed into before the shell
arrived is held as edited, as one typed into after is. A document asks for
`early-gestures.js` from its `<head>`, apart from the modules that wait for
first paint, and what a reader does until the screen is live goes to it and to
nothing else: a half-wired screen could answer a gesture and then hear it again.
The shell replays held gestures in order once it has the screen (`early-replay.js`),
without repeating native defaults that already happened. Forms with declared
writes retain their separate readiness gate; early submission is not queued.

For contenteditable controls, native editing owns the draft until handoff.
`beforeinput`, composition notifications and editing keys do not reach a partly
bound editor. Each held input captures the edited nodes and selection; adjacent
inputs coalesce to the latest draft. Adoption restores that draft with node APIs
and delivers an `InputEvent` with its input type, data and composition flag.
Selection is restored only while the editor still has focus. Escape and
Ctrl/Meta+Enter remain ordered commands; other editing keys are not replayed.
This preserves draft content and selection, not pre-hydration undo history or
an event-by-event editing log. The draft belongs to the browser session and is
not admitted into a cached SSR capture.

There is no fade and no jump to the top, and `data-served` comes off once the screen is bound. A
served strip naming the strip's routes is kept, its words and addresses
rewritten in place, and its guest box bound; one naming others is another
deploy's and is drawn again. A kept document that names no template, or draws a
screen its address no longer maps to, is a deploy the shell is not, and gives
way to a fresh mount. A tab opened without a session renders public content as a
subjectless visitor (`anon`), holding no guest identity until a remote write
mints one ([`nav-smoke.js`](../interpreter/nav-smoke.js)).

Forms with `data-action` are inert and marked busy before the screen or a new
row is connected. A screen-level form becomes usable once its handlers are
wired; a region's forms wait for its initial values, locale catalogue, and
nested controls to finish binding. Other ready forms and the rest of the page
remain usable. Template refreshes preserve the readiness and focus of existing
forms, while still applying changes to authored `inert` attributes. Failed
nested reads keep a new parent form inactive until they recover.
The loading animation's timeout does not enable pending forms.

There is no early-submit queue. A failed read leaves its form inactive and
reports through settlement; a programmatic submit before readiness is a
`ProgramError`. Served documents carry the same inactive forms until the
browser wires them.

A newer template taken in place ([when a deployment
lands](#when-a-deployment-lands)) reaches a screen through the handle's
`morph`, once the screen is mounted, and ends where a mount of the newer
template would, keeping every node it leaves standing with the reader's focus
and anything typed in it. The skeleton is morphed as above, and each region
still reading what it read follows: a list takes its items from the newer
template and morphs the rows it holds to them, so a row drawn before and a row
stamped after are the newer item's, and a slot morphs its own markup down to
the regions under it; the regions under either follow in turn, and the pass
after binds what changed and wires what arrived. A region the newer template
adds, or whose read (`data-live`, `data-filter`, `data-order` and the rest a
region reads once) it changes, stands as a fresh copy of its markup and is
hydrated as a mount would hydrate it; one it drops is stopped. The hatches and
named templates the newer markup names are resolved before the screen or
anything it reads by name is touched, so a template that cannot be taken is not
partly taken. A screen the reader leaves meanwhile is stopped and morphs no
further; one held for a back press takes the newer template and listens again
as it resumes. Its ordinary markup never runs scripts. Declared host-DOM
hatches stop before a morph and mount again after its regions are ready; a
paused screen waits until resume.

The document names no position in the change log to resume its rows from:
they become current through the regions' first reads and the live stream, and
Electric resumes a shape only from a handle of its own
([pending](../PENDING.md#the-terminal)).

## When state changes

The terminal ships no style. It stamps state as attributes at moments no screen
could observe — a screen's lifecycle in `data-state`, a form in flight, a row
not yet synced, arriving (`data-enter`) or leaving (`data-exit`) — and the
design layer (`shell/design.css`, emitted from the program)
owns every rule, motion tokens included. The stamps are
[REFERENCE's table](../REFERENCE.md#what-the-terminal-stamps); a stylesheet and
a test read them and never write them. An app that styles nothing still works.

**Motion lives in stylesheets.** A stamp drives whatever keyframes the design
binds, and the terminal waits on the animations that actually start
(`getAnimations`) before it releases the slot: a leaving row stays in the list,
`inert` and stripped of its ids, until its exit finishes, capped at 1 s so an
animation that never settles cannot strand it. Where none run — a
reduced-motion reader, an engine without the Animations API — release is
immediate. Past 32 rows arriving or leaving in one pass, the pass is a load and
plays no motion: each animated node costs a frame and a style resolution.
Preparatory updates while the mount is inert, hidden or detached also skip
arrival and exit motion; gestures resume when the mount becomes active.

**A reduce may wake on motion.** An `animationend`, `animationiteration` or
`transitionend` is a DOM event like any other, so `data-on-<type>` names a
reduce for it, and the event carries `animationName` so a reduce can tell its
own animation from the terminal's arrivals bubbling to the same region. Time
itself is the terminal's clock — `then` and `after` ([machines](machines.md)).

## Rejected

- **A virtual DOM** — a pure `view` diffed each pass would make the served
  artifact code rather than data a reviewer signs and a lint reads
  ([the terminal](terminal.md)).
- **Computing presentation in the terminal** — inline styles or classes the
  binder picks would put design in the runtime and the app's styling out of
  the stylesheet a reviewer reads; the terminal stamps state and stops.
- **Template-literal renderers and snabbdom** — they create nodes, moving the
  security boundary out of the terminal ([terminal](terminal.md#where-nodes-are-created)).
- **udomdiff for rows** — fewer operations, but `insertBefore` reloads every
  moved frame.
- **morphdom, idiomorph or morphlex for rows** — keyed on `id`, a throwaway
  target list per pass, and (morphdom) no `moveBefore`: disqualified, not
  deferred.
- **incremental-dom** — out on maintenance alone.

## Controlled time at the host boundary

A declared host-DOM mount receives `time` alongside its store and abort signal:
`now()` returns the current instant; `after(ms, fire, label?)` returns cancellation.
Under `?clock=manual` it uses the terminal's held clock, so `__prontoClock.due()`
exposes its labelled waits and `advance(ms)` delivers them with machine deadlines.
The default label is `host-dom`; a hatch can identify its own wait kinds. The hatch
owns cancellation when it unmounts. Raw host timers inside an external realm or
worker do not become controlled merely because the parent URL is manual.

The dependency-free `interpreter/time.js` core also serves isolated hatch fixtures.
An advance delivers a snapshot of owed callbacks once; newly armed waits require
another advance. A reset refuses outstanding waits. Real timers remain the normal
production adapter. Logical time does not manufacture external responses: the
driver must deliver their observed results in its selected history.
