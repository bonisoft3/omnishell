---
type: concept
title: The terminal and its units
description: What the terminal owns and what a unit may do — the surfaces it hands in, the unit ladder, the compartment, realm and agent seats with the agent's question and presenter roles, and the server terminal that renders documents on request.
---

# The terminal and its units

The terminal is a host. It owns what cannot be federated and mounts units into
boxes; every unit receives collections, returns requests, and reaches nothing
else. The cluster can stay small because its escape is unbounded — "add a
container" absorbs whatever mecha declines to be — and a terminal without one
turns every unmet need into a core feature, so the hatch comes before
vocabulary.

## What the terminal owns

**Four surfaces.** *Collections* — all state, the session and the route
included, read-only where a unit should not write; the one data interface
every unit receives. *Markup* — slots; the element carrying `data-hatch` is the
slot. *Returned requests* — a unit describes and the host performs: a reduce
returns `{updates, then}`, a machine transition effects and a `raise`, a hatch
posts named events. *Ports* — hatches only (ports and adapters, Cockburn
2005): `reads`, the tables whose row a mount's `data-prop-*` are read off,
and `raises`, the events a mount's `data-on-*` may hear. The terminal is the
adapter on both and grants nothing else at either seat: a mount fed a region
outside `reads` is refused (`screen.js`), an event outside `raises` is refused
where it would become a DOM event (`hatch.js`), and `check markup` says both
before any mount and that every raise is handled somewhere.

**What cannot be handed to a unit.** The durable outbox is leader-elected per
origin through Web Locks, so two of them means one wins and the other's writes
silently stop being durable; the shape connections share one connection budget
per origin. Everything else is handed in.

**The host is one interface with three adapters**: *fixture* over fixture
collections, *local* over PGlite collections in the page, and *synced* over
Electric collections.

## The markup boundary

Screen HTML is parsed in an inert template and checked before its nodes are
mounted. Scripts, inline handlers, executable URLs, `srcdoc` and embedded
objects are refused, including inside nested templates. The compiler's markup
check uses the same refusal. The terminal never executes a screen's scripts. A route may explicitly name a
`host-dom` hatch in its manifest: trusted ES modules with ambient host access,
served and versioned with the release. Their mount receives the screen,
messages, params and an abort signal and returns cleanup. Pause, stop and morph
abort and clean up; resume and a visible morph mount again. See the
[[../../pronto/SPEC|artifact contract]] for declarations and obligations.

A retained screen paints before its reads revalidate. It stays inert through
that paint handoff, then resumes existing machine routing against local rows
before exposing controls or mounting host modules. Revalidation continues
without holding interaction readiness; disposal and row-attachment gates still
bound each machine's lifetime.

A button wired by that module declares `data-host-dom="hatch-name"` on the
control itself. Markup lint admits it only when the manifest declares the hatch
and every route rendering that screen selects it. This witnesses ownership,
not correct behavior: the hatch's tests must exercise the listener. An ancestor
marker does not cover child controls, and unmarked controls still require the
ordinary terminal wiring.

A host-managed modal declares `data-host-modal="hatch-name"` on its dialog
content. The same selected-hatch validation applies. The shell leaves its
modal inert management to that host, avoiding competing ownership of focus
restrictions. This does not witness child controls or replace their wiring.
Unmarked ARIA modals retain the shell’s normal inert management.

### Declared host DOM ownership

A trusted host module can declare a `dom` contract in the manifest. Pronto's
packaged SDK controls instantiate this contract from a maintained vendor
profile and the component's existing element IDs. Authored markup alone
cannot grant structural ownership.

An opaque root delegates its **descendants**, not its placement or lifetime.
Omnishell preserves those descendants during adoption and screen updates;
the host may create, remove or reconcile them. The surrounding screen and
ordinary IVM regions remain Omnishell-owned. Competing owners and declarative
bindings inside an opaque subtree, or ancestor bindings that replace it, are
refused. Explicit template rendering
requested by the adapter remains a separate entry point: a token template can
bind a token without admitting general traversal into the editing surface.

Component roots must be unique and static, outside repeated templates and
`data-live` regions. An opaque part may declare `optional: true` to permit no matching part; its
static component root remains required and every matching part retains all
ownership checks. `many: true` allows repeated
static leaves; at least one must exist unless the part is optional. A `templates: "static"` grant admits
native vendor templates inside an opaque subtree, but still refuses Omnishell
bindings within their contents. Neither grant admits dynamically repeated
component roots. Generic draft restoration excludes host-owned editing
targets; the adapter admits their values through its declared input/output
contract instead of having the shell replace their DOM or search text.
Removing a declaration releases its ownership. Component roots may nest when
concrete attribute, editing and scroll claims are disjoint. Claiming the same
operation for two owners is refused before any existing metadata is replaced.
A parent cannot claim writes inside a child's opaque descendants.

A part target may declare a `scope` selector matching its component root. Only
parts whose nearest matching ancestor is that root belong to the target. This
models vendor context boundaries, including nested dialogs of the same family;
unscoped targets can still claim disjoint effects on a nested component's nodes.
The same scope applies during validation, ownership lookup and morph retention.

Presentation profiles may enumerate `styles` as inline CSS properties separately
from whole attributes. Their footprint must include affected longhands for a
shorthand. Authored inline values for those properties are refused; unrelated
inline geometry remains editable. Morphing merges the owned properties into
the new template, including their priority, instead of replacing the whole style
attribute. Declared `scroll` targets retain their position when their nodes
survive a morph; browser clamping still applies if content shrinks.

Presentation profiles enumerate
vendor-maintained attributes separately: a screen update preserves their live
values while the authored template value remains unchanged. An authored edit
or removal takes precedence and becomes the baseline for subsequent updates.
Dynamic bindings to those attributes are refused.

Structural ownership and effects are separate facts. Presentation writes,
focus, caret/selection, output-row commits and named document effects belong
in the profile. Focus changes the document's active element, may scroll, and
can legitimately restore a previously focused element outside the content
root. It does not grant permission to move or replace that element. Modal
isolation and shared SDK document services must be declared rather than
hidden behind a generic claim of subtree-only mutation.

These are coordination contracts for trusted vendored code, not a DOM
sandbox. The renderer respects declared ownership; conformance tests check
vendor behavior. They do not make arbitrary JavaScript safe or prove every
vendor path obeys its declarations. Airlock provides the precedent of explicit
effects, but its durable ledger and retry machinery do not apply to these
transient browser sessions.

Pronto emits the terminal's CSP at the door and in the entry page; verified
release caching retains it. The only Trusted Types policies are the inert
parser, same-origin script URLs, and SES's eval/Function crossing while the
platform evaluates a compartment. The eval policy never accepts HTML or
script elements. These are the reviewed sinks in the
[Trusted Types model](https://www.w3.org/TR/trusted-types/#dom-xss-injection-sinks).
Remote presentation resources require the app's explicit declaration
([[../../pronto/SPEC|artifact spec]]); scripts cannot be added that way. A
Google Ads tag runs outside the terminal, in a frame of the app's origin with
a policy and a realm of its own; the entry admits only the inline bridge that
mounts it
([[../../pronto/docs/component-contracts#google-ads-tag-metaadsbuygoogle|component contracts]]).
The terminal draws the reader's consent bar itself, as it draws the login
gate, on every host, reopened from Privacy choices in the nav, and states the
choice to that bridge, where the app has a tag, before any screen mounts
([[../../pronto/docs/component-contracts#privacy-metaprivacy|component contracts]]).
Through the same bridge it reports the conversions the app declares, a guest
becoming a person among them, since only the terminal sees that moment.

## Units

| unit | receives | brings its own build |
|---|---|---|
| handler | its arguments, nothing else | no |
| region | collections, its filter | no |
| screen | collections, params | no |
| hatch | props off the row of a table its ports read, a channel for the events its ports raise | yes |

CUE declares what exists — entities, screens, routes, access, design. Jessie
maps between vocabularies, one role per shape of answer (`interpreter/jessie.js`):
a handler's reduce, a renderer's node description, a validation's boolean, an
adapter's `format`/`parse`, a fold's `empty`/`step`/`combine`/`result`.
Everything else is assembly, the HTML and CSS a unit renders.

**Returned requests are Elm's `Cmd`**: not a workaround for a sandbox but what
lets a unit stay a function of its inputs. The cure for a reduce feeling
Redux-ish is the command in the return, not abandoning reduction. Subscriptions
are declared in markup (`data-live`, `data-on-<type>`), and time is the
terminal's — a reduce asks for a beat with `then`, a machine with `after`
([machines](machines.md)) — so no role reads a clock. The deliberate fork from
Elm is the view: assembly rather than a pure `view`, so the artifact is data
that can be served and linted, and keyed reconciliation is the bill
([screen updates](screen-updates.md)). Elm has the same bounded core and narrow hatch,
and ports are its community's most persistent complaint: it validates the shape
and shows the failure mode.

Screens are app source reviewed at the ir, so they are not filtered by the
renderer's allowlist ([REFERENCE](../REFERENCE.md)), and the browser
supplies the widget runtime they need. Checked by launching each engine
(Chromium 147.0.7727.15, Firefox 148.0.2, WebKit 26.4): `popover`,
`<dialog>`/`inert`, anchor positioning (`anchor-name`, `position-area`,
`position-try`) and `command`/`commandfor` work in all three; `interestfor` in
none. A date picker and a combobox driven through the real dispatcher touched 58
DOM members between them, 49 shared, every upward-escaping one for measurement,
placement, dismissal or focus: one shared runtime, which the platform is.

## Where nodes are created

The allowlist, the URL-scheme check and `createElement`/`textContent` are the
only way the terminal makes a node, which is what a renderer's output is held
to (`render.js`'s node schema, [REFERENCE](../REFERENCE.md)); screen markup, as
reviewed source, is not. A library that creates nodes would move that boundary
into code every upgrade needs audited, which rules out every template-literal
renderer (lit-html and kin) without measurement — the guarantee is that there
are no HTML strings — and snabbdom, whose `props` module assigns DOM properties
directly. How existing nodes are changed afterwards is
[screen updates](screen-updates.md).

## The seats

A sandboxed iframe buys containment and no thread. A 1.5 s busy loop, the
parent's main thread sampled every 20 ms in headless Chromium: 1500 ms worst
gap inline, 1501 ms in a sandboxed `allow-scripts` frame, 24 ms in a Web
Worker. A hatch's `src` resolves against the app, so the frame is same-site,
shares the renderer process and blocks the parent as completely as inline code.

- **compartment** (`jessie.js`) — no ambient authority, same thread. Every
  app-authored role runs here, endowed with what shell.yaml's `endowments`
  grants it by its path, from `Intl`, `TextEncoder`, `TextDecoder`, `URL` and
  `URLSearchParams`; one it did not declare throws, naming itself. The adapter
  holds `Intl` without declaring it, whole and its host defaults refused. Whole, because the offset in effect at an
  instant is a tz-database lookup and no member of `Intl` does I/O or takes a
  capability: the worst a hostile argument buys is an exception.
- **realm** (`hatch.js`) — a sandboxed iframe, ECMA-262's realm: its own
  globals and DOM, an opaque origin, no storage or cookies, and
  `window.parent` only to post to, never the parent's DOM; same thread. For a
  unit whose untrusted half arrives over the network at read time. Its
  document is its own protection domain under whatever policy it states, not
  the app's, which is why the door exempts realm files from the app's CSP. The
  only permission it can be handed is one the seat offers (`REALM_GRANTS`,
  today `geolocation` and `camera`) and the unit declares, as the frame's `allow`, so the
  browser asks the reader in the app's name. A single-file page has no file to
  frame, so it frames itself: a unit marked `self` is the page's own URL with
  `#pronto-unit=<name>` (`selfSrc`), whose boot writes the unit instead of the
  app (pronto's [pages](../../pronto/docs/release-targets.md#pages)).
- **agent** (`hatch-worker.js`) — a worker, ECMA-262's agent: its own thread
  and event loop, same origin, so it keeps `fetch`, IndexedDB and the cache
  API: more authority than the realm. For a hash-pinned binary vendored at
  build time, trusted by the app's audit and the pin. Sharing the origin, it
  shares the app's policy: the seat fetches its script and starts it from a
  `blob:`, which inherits the page's CSP, so what it connects to is what the
  app declares (`capabilities.resources`). A unit is one classic script. A
  unit that throws is a `ProgramError`, since a question it was asked would
  otherwise stand forever.

The boundary does not say what a unit is for, which is pronto's derived
`role`: an agent with a memo is a **question** (below), and an agent without
one is a **presenter**.

| role | seat | what stands behind it | it may |
| --- | --- | --- | --- |
| question | `hatch-worker.js` | the app's audit and the pin | ask, and land its answer in the memo |
| presenter | `hatch-presenter.js` | the worker's realm | paint the frames it is handed, and nothing else |

**A presenter's worker can only paint.** `hatch-presenter.js` transfers a
canvas it puts in the mount, fetches the pinned scripts the unit names
(`terminal.cue` `presenter.scripts`) against their integrity, and starts
`presenter.js` as a module worker. That script is served by both doors with
its own Content-Security-Policy (`presenter-security-policy.txt`), which
governs the worker: `connect-src blob:`, `worker-src 'self'` (Firefox and
WebKit check a module worker's own imports against it),
`script-src 'self' 'unsafe-eval'`, so the network and stray code are the
browser's to refuse. What `script-src 'self'` still admits is a module import
of this origin, a credentialed GET; it arrives as a script's
(`Sec-Fetch-Dest`, `terminal.cue` `presenter.scripted`), and both doors answer
one from a static file only, never from an upstream, whose GET may act. The
worker evaluates the pinned scripts, then prunes its
globals to `presenter-realm.js`'s allow-list, each entry with its reason —
storage, locks and the channels between contexts are what a policy cannot
reach — and only then imports the unit, whose default export
`present(canvas, env)` returns `{frame, props?, resize?}`. A presenter is a
view, GGPO's rule: the frames a host hands it may run backwards on a rewind or
a seek, so it keeps only cosmetic state, survives a jump with at worst a snap,
and sends no state or input back. The worker draws each frame as it arrives,
the newest of any that queued. Nothing is sealed:
Babylon writes onto `Array.prototype.push`, which SES refuses
([pronto's record](../../pronto/docs/decisions/2026-10-22-endowed-babylon.md)),
so the realm, not the code, is what holds. The port carries `pronto:frame`,
`pronto:props` and `pronto:resize` in, `pronto:ready` out, and `pronto:read`
both ways for the bytes of a file the unit declares or an object a blob seed
ships, and `pronto:busy` out as work of the unit's own begins and ends
([kinetic](kinetic.md)); the seat refuses anything else as a `ProgramError`, and a presenter
declares no raise. The one way past the realm is the policy's `'self'`: a
module import of a path on the app's own origin is a GET carrying whatever its
query says to the app's own door, which `playwright-tests/presenter.pw.ts`
pins beside the probes that fail.

`mountHatch` throws for any other isolation rather than substituting a
boundary. A hatch speaks `pronto:props` in and `pronto:ready`/`pronto:event`
out over `postMessage`, never handles — Elm's ports — which is what lets one
unit sit behind a realm or an agent unchanged; the cost is that everything
crosses async.

**An agent is a question, and its memo is the terminal's to perform.** A unit
seated as an `agent` declares a `memo` (shell.yaml `units.<name>.memo`: the
table, the key fields and the columns an answer fills — Michie's memo table,
answers addressed by what was asked). The mount's `data-prop-*` of the key's
names are the question; before it is posted, `hatch.js` queries the table by
those key fields and, finding a row, dispatches the unit's one raised event
with the key as its detail and never asks. An answer the unit posts carries the key and
every column; it is upserted on the key through the store's natural-key
upsert, then dispatched the same way. The reduce hearing the event reads the
answer off the row — one path for a hit and a fresh answer — so the same
question asked twice runs the unit once (`test/hatch-memo.test.ts`). A props
object with a key field empty is the mount withdrawing its question and passes
through; a question missing a key field is refused, as is an answer its
shape does not rebuild. Every refusal of the mount and the seats is a
`ProgramError`: a mount and a question run inside the region's refresh, whose
outage guard retries anything else as a dead gateway, and an answer inside the
port's listener, where a throw is the window's `error` event — the shell
banners a `ProgramError` from there as it does one arriving as a rejection,
and leaves anything else to the browser. An answer the store refuses — a
column outside the entity's cel — or a lookup that fails is the unit
disagreeing with the entity it was declared to land in: the same
`ProgramError`, naming the unit and the table, since no reduce authored the
write and so no `refused` event has anywhere to go.

**The terminal parses; the app owes the rest.** Whatever the seat, the
boundary is a parser. Each name in a unit's `raises` carries the payload shape
pronto declares for it (mecha's `#Shape`, the grammar machine events use), and
`rebuildDetail` builds a fresh, deep-frozen value from the detail by that shape
— exactly its fields, no others — holding the whole to `DETAIL_BYTES`, 10 MiB,
the one bound `terminal.cue` publishes as `hatch.<seat>.detail` and pronto's
`vendored-unit.test.ts` holds equal to the parser. There is no alphabet:
structured clone already keeps getters and prototypes from crossing, and what
a field may hold is the program's to say. A memo's answer is shaped by its
entity, its key and columns as text bounded by each column's declared size
([pronto's record](../../pronto/docs/archive/2026-10-28-unit-event-types.md)).
A detail that fails is dropped with its event by the realm seat, whose sender
is a provider's page, and refused by the agent seat, whose sender is the app's
own wrapper — a memo answer lost in silence would be a question standing
forever.
What the answer means is the app's to guard, three ways: look it up against
the app's own rows rather than interpret it, so an engine is trusted for
preference and not possibility when no row exists for an illegal move; carry
the epoch it answers and drop it once that has moved on; and never make it
load-bearing, so no answer, a wedged unit or a missing asset leaves the app
playing. The answer reaches the reduce as an event, not a call, so an oracle is
a source at the graph's edge like a reader's click, and every operator stays a
deterministic function of its inputs.

**Separate an engine's impurity before forking it.** Stockfish 18.0.8's
single-threaded lite WASM, driven as a worker, is reproducible from outside the
binary: `Threads 1`, `Hash 16`, never `UCI_LimitStrength` (a static,
clock-seeded PRNG), `ucinewgame` before every search, `go nodes N` rather than
`movetime`. `go nodes 300000` gives the same move from a cleared table, a warm
one and a fresh worker; at `UCI_Elo 1500` five runs gave three moves. The cost
is strength thrown away per move and an uncalibrated node ladder. When
evaluating a library for a unit, look for its one DOM seam first — Zag keeps
DOM access in `@zag-js/dom-query`, so its pure half is the half worth having.

## The server terminal

`server/render.ts` runs the same document interpreter as build-time rendering,
using the served app's files and guest-authorized data through `DOOR`. It
preserves eager/lazy read modes and leaves restricted data to the browser.
It reads the entry from its image, configuration and catalogues through the
door, and restarts when those assets change. `terminal.cue` publishes its image,
locked runtime, command and health endpoint; Pronto selects the routes that
use it in [[../../pronto/docs/screens#How a route's first document is rendered]].

[[renderer-lifecycle]] is the reference for progressive delivery, buffered
revalidation, cache admission, query leases, cancellation, headers, queue and
process ownership. Fresh provisional streams are `no-store`; admitted completed
documents carry validators. [[screen-updates#A pre-rendered page]] describes
browser adoption. [[native-worker-ssr]] has a separate database-snapshot and
edge-cache contract, not the container renderer's collection-based boundary.

### Raster

[`server/raster.ts`](../server/raster.ts) is the terminal run for one seat,
beside `render`, which runs it for anyone:

| | `render` | `raster` |
| --- | --- | --- |
| Reads | public rows, as a minted guest | one seat's projection, as that seat |
| Produces | a document | a frame: an image, its text and the bound targets |
| Engine | linkedom | Chromium |
| Held | until a read that drew it changes | never; each frame is the seat's |

`POST /raster` takes `{html, viewport: {width, height, scale}, selector}` and
answers `{png, description, controls}`: the PNG (base64) and `innerText` of
the one element `selector` names, and each enabled, visible
`button[data-event]` in the document as `{id, label, event, payload,
primary}` — the label is `aria-label`, else the text; the payload is
`data-payload` parsed as a JSON object; `primary` is `data-primary="true"`.
Which controls a seat may use is the caller's join with its projection:
raster knows no machine. A malformed request or payload answers 400, a body
over 4 MiB 413, a control without an id or two with one id, or a selector not
naming exactly one element, 422, and a frame not drawn in 15 s 504. `GET
/health` answers once Chromium is up.

The document reaches nothing: scripts do not run, every request it makes but
a `data:` URL is aborted, and Chromium's own connections (preconnect,
prefetch) go to a proxy that does not listen, loopback included. A caller
inlines its fonts and images, and a frame cannot carry its seat's projection
anywhere. One Chromium serves the process's life, each request in a context
of its own, closed whatever the outcome; at most four draw at once, and the
rest wait inside their own time bound. Chromium exiting ends the process.
Raster writes no row and reads none: it is level 0
([`raster.pw.ts`](../playwright-tests/raster.pw.ts)).

Its image is bayt's `raster-image` target (and `terminal.cue` `#Raster`):
Playwright 1.65.1's image, pinned by digest, with the toolchain's deno copied
in, run as `pwuser` on port 8091 with a health check.

## Rejected

- **A worker inside a sandboxed frame** — containment on top of the thread, at
  the cost of CORS and blob plumbing, for an embed's threat model: a page
  arriving over the network at read time is not a hash-pinned binary vendored
  at build time.
- **single-spa** — 8 KB gzipped, indivisible, and a second module loader where
  the `data-hatch` element already is the mount point.
- **Remote DOM** (`@remote-dom/core` 1.11.1) — its polyfill covers 24 of the 55
  DOM members the widgets use; the 31 missing include every layout and
  measurement API, `focus()`, `activeElement`, `closest` and `matches`. A
  mirroring DOM is built to run where there is no layout.
- **near-membrane** (`@locker/near-membrane-dom` 0.18.0) — machinery without a
  policy: with no distortions guest code reached `fetch`, the document and
  `document.cookie`, at 15–51× the cost per DOM call. Facades succeed when
  authors write to them and fail when authors bring code expecting the full DOM.
- **zoid** — unpublished since 2022, 3.3 MB, and it marshals functions across
  the boundary, widening a contract the hatch narrows to "the unit describes,
  the terminal performs". Its one good idea, a second origin, is an
  infrastructure decision.
- **A service worker as a seat** — same origin and unsandboxed, able to
  intercept `fetch` for its whole scope, killed and restarted at will: a caching
  primitive, worst at the long-lived stateful work an engine is.
- **Bundling XState as the machine runtime** — `xstate` 5.32.5 is 52 KB with
  ambient `Date.now`, `Math.random` and `setTimeout`; in a compartment it runs
  only with `console` endowed and without `after`. The terminal interprets its
  JSON subset itself ([machines](machines.md)).
- **Phoenix LiveView or an Elm runtime** — both replace the layer that works to
  fix controls and feedback latency, and LiveView holds nothing on the device,
  so it fails offline.
- **Endowing an oracle into the reduce** — it would make an operator depend on
  something other than its input rows and forfeit ever maintaining it
  incrementally.

### Trusted-host callback acquisition and content slots

A host-DOM module may export `callbacks`, a map of names to Jessie source strings.
Acquisition compiles every source with the function-valued callback
role before any module mounts. Compilation failure refuses acquisition. The
host receives the frozen function map as `environment.callbacks`; it owns the
reviewed data projection and output checks. These functions are not registered
as reduce handlers and receive no host capability merely by being declared.

The host environment also provides `templateBinding(templateElement)`. It
snapshots a static template and returns `(contentHost, row) => void`, using the
renderer’s existing binding plan. The first call establishes the content;
later calls retain its elements. Replacement of the retained root by another
owner fails. Event bindings, renderers, hatches, forms, nested reads and nested
templates are excluded; this function does not mount their lifecycles. The
trusted caller must validate its allowed markup and data before binding.

These capabilities are for trusted package implementations, not app-handler
endowments. The maintained [[../components/ui-sdk/README|UI SDK package]]
generates those implementations from a narrower declaration.
