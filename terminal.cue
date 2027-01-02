// The virtual terminal, published as CUE: omnishell's unconfigured shell for
// one app — the entry page and the static-file wiring the cluster's proxy
// serves, against default entrypoints (.pronto/shell/, the interpreter at
// /omnishell/interpreter/). Configure or override by unification; pin or fork
// this package to version the terminal independently of the app.
@extern(embed)

package terminal

import (
	"crypto/sha256"
	"encoding/base64"
	"list"
	"strings"
)

// A check as a verdict: its bkid runner (sayt.ci) baked as the envelope, so
// the bake's exit code is the check's. The runner brings the check's closure up
// inside the build, on the host daemon, as a stack named after the caller's
// compose project and the check, apart from the launch stack, and tears it
// down; bake skips a runner whose inputs already passed. Run through sayt's
// integrate engine, not the verb, which would re-enter this rule.
#BkidCheck: {
	runner: string
	out:    "use integrate.nu; integrate --bake --no-up --with-buildx --target \(runner)"
}

#Path:   string
#Jessie: #Path & =~"\\.js$"

// The base languages written right-to-left, as data, because the emitter needs
// a direction at compile time and CUE has no Intl to ask. Everything else asks
// the engine instead (interpreter/fragment.js directionOf), and
// test/locale-resolver.test.ts grades this list against that answer for every
// member AND for every tag any app declares. Two ways it can be wrong, both
// caught there: a language nobody has declared yet is missing, or a tag names a
// script that flips its language's direction (sd-Deva reads left-to-right where
// sd reads right-to-left) — matching on the base language cannot see that.
#RtlLanguages: ["ar", "arc", "ckb", "dv", "fa", "he", "ks", "mzn", "nqo", "ps", "sd", "syr", "ug", "ur", "yi"]

// Embedded locally: @embed cannot cross a directory boundary, so this only
// works because shell.html/shell.css/boot.js live beside this file. Exposed
// on #Terminal.surface.assets; emit.cue reads them as plain CUE values
// (text:), never a src: path — write.ts refuses any src leaving the app's
// own directory (checked directly).
_shellHtmlAsset:  _ @embed(file="shell.html", type=text)
_shellCssAsset:   _ @embed(file="shell.css", type=text)
_bootJsAsset:     _ @embed(file="boot.js", type=text)
_swJsAsset:       _ @embed(file="offline-first-sw.js", type=text)
_cspAsset:        _ @embed(file="content-security-policy.txt", type=text)
_inlineScripts:   _ @embed(file="interpreter/inline-scripts.json")
_presenterPolicy: _ @embed(file="presenter-security-policy.txt", type=text)

// The server terminal (server/render.ts): a route's document rendered on
// request, with its rows, by a process that reads the app through the door it
// is served behind. Published as data for a compiler to run where its routes
// ask for it, the way the statics are: an image pinned to the deno the
// toolchain pins, the runtime directories it is built from, the step that
// fetches its dependencies from the lock and only from the lock, the command,
// and the address that says it is ready.
#Render: {
	image: "denoland/deno:debian-2.9.7@sha256:fa335acdf6b72106eda2cb6a8cb5f4187e7630e357467489db4b2e7352d5e432"
	// Where this plugin sits in the runtime that holds it; the runtime image
	// (bayt.cue's runtime-image) holds the same tree at its root.
	home: "plugins/omnishell"
	// Directories of this plugin, relative to the runtime that holds it, each
	// copied whole to the same name under `workdir`.
	dirs:    ["\(home)/interpreter", "\(home)/server"]
	workdir: "/render"
	// The app's entry page, where the app keeps it and where the image places
	// it: the door answers the entry's own address with a redirect, so it is
	// the one file not read through it.
	entry:   {source: "shell/index.html", target: "/render/entry.html"}
	port:      8090
	cache:     "deno cache --frozen --config plugins/omnishell/server/deno.json plugins/omnishell/server/parallel.ts"
	serveArgs: "serve --parallel --port=\"${PORT:-8090}\" --host=0.0.0.0 --frozen --cached-only --config plugins/omnishell/server/deno.json --allow-net --allow-env --allow-read=/render plugins/omnishell/server/parallel.ts"
	command:   ["sh", "-c", "exec deno \(serveArgs)"]
	health:    "http://127.0.0.1:8090/health"
}

// The raster terminal (server/raster.ts): one seat's projection drawn in
// Chromium as a frame — an image, its text and the controls drawn on it.
#Raster: {
	playwright: "mcr.microsoft.com/playwright:v1.65.1-noble@sha256:1507cbfc550a63a6b7396791ca4f00df17beb56342d2447b3f106c306f525579"
	deno:       #Render.image
	home:       #Render.home
	workdir:    "/raster"
	port:       8091
	cache:      "deno cache --frozen --config server/deno.json --lock server/deno.lock server/raster.ts"
	command:    ["deno", "run", "--frozen", "--cached-only", "--config", "server/deno.json", "--lock", "server/deno.lock", "--allow-all", "server/raster.ts"]
	health:     "http://127.0.0.1:8091/health"
}

// A consumer copies the unbound tree before preparing its target's release.
#Address: {
	image:   #Render.image
	home:    "/omnishell"
	tree:    "/served"
	scripts: "/served.scripts"
	request: "/prepare-request.json"
	result:  "/prepare-result.json"
	cache:   "deno cache --frozen --lock \(home)/server/deno.lock --config \(home)/server/deno.json \(home)/server/prepare.ts"
	run:     "deno run --frozen --cached-only --lock \(home)/server/deno.lock --config \(home)/server/deno.json --allow-read --allow-write=\(tree),\(scripts),\(result) \(home)/server/prepare.ts --request \(request) --result \(result)"
}

#PreparationRequest: {
	version:   1
	operation: "check" | "finalize"
	tree:      string
	scripts?:  string
	previous?: string
	binding: {
		htmlSuffix?: "" | ".txt"
		documents?: {origin: string, declare: string}
		iceServers?: [...{
			urls:        string | [string, ...string]
			username?:   string
			credential?: string
		}]
		frames?: [...string]
		precompress?: bool
		sourceMaps?:  bool
	}
}

// cluster.#Static-shaped, not imported: terminal.cue and cluster.cue each
// define their own copy rather than coupling the two packages together.
#Static: {
	file:   #Path
	target: string
	watch:  *false | bool
}

#Terminal: {
	let T = self
	app: string
	// Fills the entry page's meta description. Double quotes would close the
	// attribute they land in.
	description: string
	description: !~"\""
	// What the entry document says it is in before any script runs. The shell
	// rewrites it per screen once a locale is resolved, but a crawler that does
	// not render and the paint before boot both read this one — so it is the
	// app's declared default, and "en" only for an app that declares nothing.
	language: string | *"en"
	// And which way that language reads, for the same pre-boot paint: without
	// it a Hebrew app lays out left-to-right until a script runs, and never at
	// all for a crawler that runs none. The emitter resolves it from `language`
	// against #RtlLanguages.
	direction: *"ltr" | "rtl"

	state: {
		navigation: true
	}

	capabilities: {
		hostDom: true

		// Platform doctrine, published as data. Pronto reads this at compile
		// time: the prelude describes it to hop 1, and #emit refuses an app auth
		// mode the terminal does not offer. Users never type identifiers or
		// read the word passkey — the device is the way in, set up only when it
		// comes back empty and the reader asks, with a server-generated display
		// handle — and a guest mint (always rendered, origin-independent, no
		// ceremony) issues the same identity shape. `providers` are the ones the terminal draws a
		// way in for, at the gate and behind the nav's one Sign in, and adopts
		// the session of when the provider sends the reader back; the auth
		// service runs the sign-in itself.
		// `chrome` is the strip the terminal draws for a signed-in person and
		// what an app may tell it about that person: `self.route`, the route
		// that is their own page, whose :params the terminal fills from the
		// session user; and `self.name`, the table and column the name they
		// chose lives in, read live so a rename reaches the strip as it
		// reaches a byline. An app with no page for a person declares no
		// `self` and the handle stands alone — but then the one identity a
		// reader always has on screen leads nowhere.
		auth: {
			modes:     [...string]
			providers: [...string]
			identity:  string
			chrome:    string
		}
		auth: {
			modes:     ["passkey", "guest"]
			providers: ["google", "apple", "bluesky", "github", "facebook", "email"]
			identity:  "generated"
			chrome:    "<name · handle> · sign out; self.route and self.name are the app's"
		}

		// What data-text-format may name without the app declaring anything.
		// These are value formatting, text in and text out; an app formatting
		// its own timestamps or grouping its own digits has reimplemented a
		// platform affordance and will differ from every other app for no
		// reason a reader benefits from. The list is not closed — any other
		// name is an app's own renderer, per `renderer` below.
		"text-formats": [string]~(Name,_): {renders: string, note: string}
		"text-formats": plain:             {renders: "the column's text, placeholders interpolated", note: "the default when data-text-format is absent"}
		"text-formats": datetime:          {renders: "the moment in the reader's own language and clock (\"Aug 2, 09:00\" to an American, \"2 de ago., 09:00\" to a Brazilian)", note: "raw ISO / postgres timestamptz never reaches a reader; the zone is the reader's, except in the storybook, which pins UTC for the checks and for prerendered documents"}
		"text-formats": date:              {renders: "numeric year, two-digit month and day in the reader's language and timezone", note: "date-only YYYY-MM-DD is a civil date and never shifts; missing values are blank; bare language tags refine their region from navigator.languages on browser hydration"}
		"text-formats": "date-medium":     {renders: "abbreviated month, numeric day and year in the reader's language and timezone (\"Oct 1, 2026\" in en-US, \"1 Oct 2026\" in en-GB, \"1 de out. de 2026\" in pt-BR)", note: "date-only YYYY-MM-DD is a civil date and never shifts; missing values are blank; bare language tags refine their region from navigator.languages on browser hydration"}
		"text-formats": time:              {renders: "HH:mm in the reader's language and timezone", note: "h23 renders midnight as 00:00; missing values are blank"}
		"text-formats": number:            {renders: "the number in the reader's own digits and grouping (\"1.234,5\" to a Brazilian)", note: "the column's ASCII spelling is nobody's"}

		// The renderer role, and the terminal's DOM mutation story. A renderer
		// is a pure (value) => nodes function; interpreter/render.js states why
		// and enforces it. The terminal owns the trusted half and only that: an
		// app wanting highlighting, diagrams or maths declares the renderer it
		// wants rather than waiting for this list to grow one.
		//
		// data-text-format names a built-in format or an app renderer
		// resolved by basename out of the route's files.renderers — the same
		// resolution a data-handler gets. A name colliding with a built-in is
		// refused rather than shadowed.
		renderer: {
			role:    string
			returns: string
			owns: [string]~(Name,_): {is: string, note: string}
			note: string
		}
		renderer: {
			role:    "jessie, evaluated in a compartment with nothing endowed, like handler and fold"
			returns: "an array of nodes, where a node is a string (always text) or {tag, attrs?, children?}"
			owns: schema:         {is: "the node description", note: "there is no node kind for raw markup, so no renderer can ask for it and no value can smuggle it"}
			owns: tags:           {is: "a prose-element allowlist", note: "no script/style, no iframe/object/embed (that is the hatch, under a sandbox), no form/input (mutations are forms a screen author wrote), no svg/math"}
			owns: attributes:     {is: "a per-tag attribute allowlist", note: "on* and style refused; data-* refused hardest, since it is the terminal's own binding vocabulary and a renderer emitting one could forge a region, a binding or a hatch mount out of a reader's prose"}
			owns: urls:           {is: "the http/https/mailto scheme check", note: "applied by the builder whether or not the renderer consulted it; a refused URL drops the attribute rather than throwing, because a reader's content must not take the screen down"}
			owns: reconciliation: {is: "the DOM write itself", note: "an unchanged description is not written at all, so a re-bind cannot cost the reader their text selection and idempotence is structural rather than each renderer's to earn"}
			note: "a structural violation — unknown tag, malformed node, refused attribute — throws, because that is a bug in the renderer and not in anyone's data"
		}

		sensors: [string]~(Name,_):    {yields: string, note: string}
		sensors: camera:               {yields: "captured frame (Blob), via a returned request", note: "one MediaStream per tab; CameraView is terminal chrome, not a mountable unit"}
		sensors: microphone:           {yields: "captured audio clip (Blob), via a returned request", note: "getUserMedia's audio half"}
		sensors: "screen-capture":     {yields: "a captured frame or recording (Blob), via a returned request", note: "getDisplayMedia"}
		sensors: geolocation:          {yields: "{lat: number, lng: number, accuracy: number}, via a returned request", note: "one-shot read only"}
		sensors: "device-orientation": {yields: "an orientation/acceleration reading", note: "fires continuously — blocked on Q3 (do subscriptions generalize?), declared but not yet grantable"}

		background: [string]~(Name,_): {yields: string, note: string}
		background: notifications:     {yields: "a shown notification, via a returned request", note: "Notifications API"}
		background: push:              {yields: "a push subscription (endpoint + keys), via a returned request", note: "the push event itself fires in the service worker, never in a unit — blocked on service-worker registration support, not yet grantable"}
		background: "background-sync": {yields: "a registered sync tag, via a returned request", note: "same service-worker-only firing as push — same block"}
		background: "wake-lock":       {yields: "an active, auto-released wake lock, via a returned request", note: "Screen Wake Lock API"}

		hardware: [string]~(Name,_): {yields: string, note: string}
		hardware: usb:               {yields: "a connected USB device handle, via a returned request", note: "WebUSB"}
		hardware: hid:               {yields: "a connected HID device handle, via a returned request", note: "WebHID"}
		hardware: serial:            {yields: "a connected serial port handle, via a returned request", note: "Web Serial"}
		hardware: bluetooth:         {yields: "a connected Bluetooth device handle, via a returned request", note: "Web Bluetooth"}
		hardware: nfc:               {yields: "a scanned NFC tag reading, via a returned request", note: "Web NFC"}

		"os-bridge": [string]~(Name,_):    {yields: string, note: string}
		"network-peer": [string]~(Name,_): {yields: string, note: string}

		// Boundaries a unit can be given, named by ECMA-262's own words for
		// them. They are not ordered, and each buys one thing:
		//   compartment  SES, and what generated logic runs in — no ambient
		//                authority at all, the terminal's own code, this thread.
		//   realm        an iframe: its own globals and DOM, containment, and
		//                this thread. An opaque origin, no storage, no cookies,
		//                no reach through window.parent — which is what a unit
		//                rendering something audited by nobody (a provider's
		//                embed, fetched at read time) has to sit behind.
		//   agent        a worker: its own thread and event loop, and
		//                containment in no sense whatsoever. Same origin, so
		//                fetch, IndexedDB and the cache API all survive: this
		//                is MORE ambient authority than the realm seat, not
		//                less. What stands behind an agent unit is the app's
		//                audit of the wrapper and the pinned hash of what the
		//                wrapper loads — audited and pinned, never contained.
		isolation: [...string]
		isolation: *["compartment", "realm", "agent"] | [...string]

		// The terminal's measured floors, in device px — what a body can hit,
		// not what a design would like. WCAG 2.5.8 (AA); 2.5.5's 44px is real
		// advice on a content surface and not a gate, so it is visual lint's
		// own default and not this.
		//
		// One declaration, because the number is two claims that have to agree:
		// the rung #scale publishes as --min-touch, and the threshold
		// check-visual.ts holds a tap target to. Held apart they can be moved
		// apart, and then the rung is a lie visual lint still passes.
		floors: [string]~(Name,_): int
		floors: touch:             24

		// The terminal's hatch. Props in are the mount element's
		// data-prop-* attributes, resolved against the row by the same binder
		// as every other attribute and resynchronised on every refresh, so a
		// hatch in a live region tracks its row for free. Events out are named
		// messages the unit posts over its lifetime; the terminal performs the
		// names it knows and hands the rest to the screen.
		// Keyed by boundary, because the two do not share their answers:
		// `grants: []` is a true statement about an opaque origin and a false
		// one about a same-origin worker, and `height` names a frame that an
		// agent seat does not have.
		hatch: [string]~(Boundary,_): {
			isolation: Boundary
			mount:     string
			props:     string
			events: [string]~(Name,_): {performs: string, note: string}
			// The one bound a seat holds every event's detail to whatever its
			// shape: its size in bytes, hatch.js's DETAIL_BYTES, which pronto's
			// vendored-unit test holds equal to this. Everything else is the
			// payload shape the program declares beside each raised name.
			detail: bytes: 10485760
			grants: [...string]
			note:   string
		}
		hatch: realm: {
			mount: "data-hatch=\"<unit>\", naming an #App.capabilities.vendored entry"
			props: "data-prop-* attributes, delivered as one current-value object"
			events: height: {performs: "sets the unit frame's height", note: "the unit measures itself; clamped so a wrong answer cannot blow out the page"}
			events: answer: {
				performs: "dispatches a non-bubbling CustomEvent of the same name on the mount element, where data-on-answer names the reduce that receives it"
				note:     "the detail is rebuilt from its declared payload shape and frozen; the unit's own object never crosses"
			}
			// What the seat delegates to a unit that declares it, as the
			// frame's permissions-policy `allow`: the browser asks the reader in
			// the app's own name, and a unit that declares nothing gets nothing
			// beyond its ports. hatch.js's REALM_GRANTS.
			grants: ["geolocation", "camera", "payment"]
			note:   "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox (or with allow-same-origin allow-forms on a dedicated subdomain origin), never allow-same-origin on the app's own origin — the unit runs in an opaque or subdomain origin and cannot reach this one"
		}
		// The agent seat's second role: a presenter, a worker that only
		// paints. `policy` is the worker script's own Content-Security-Policy,
		// sent with interpreter/presenter.js by both doors: it refuses every
		// connection but blob: and every script not of this origin, so the
		// network and stray code are the browser's to refuse;
		// interpreter/presenter-realm.js prunes what a policy cannot reach —
		// storage, locks, channels between contexts, and a nested worker, as
		// its worker-src is 'self' for the worker's own imports. What the policy's
		// script-src 'self' still admits is a GET of this origin by a module
		// import, which arrives as a `Sec-Fetch-Dest` in `scripted`: both doors
		// answer one from a static file only, never from an upstream, whose
		// GET may act (a session's sign-in callback). `scripts` are the pinned
		// libraries a presenter may name, each with its Subresource Integrity:
		// the terminal fetches them against it, so the page's connect-src
		// names each file a presenter uses, and the worker evaluates them
		// before the prune.
		presenter: {
			policy:   strings.TrimSpace(_presenterPolicy)
			scripted: ["script", "worker", "sharedworker", "serviceworker"]
			scripts: [string]~(URL,_): =~"^sha(256|384|512)-"
			scripts: {
				"https://cdn.jsdelivr.net/npm/babylonjs@9.31.0/babylon.js":                       "sha384-GbwOam+gaf7GWvN708CvUiGqRFPFMS/lpYod2JfIip04KMa4TIJ8HXRjhwvT9DMC"
				"https://cdn.jsdelivr.net/npm/babylonjs-loaders@9.31.0/babylonjs.loaders.min.js": "sha384-4Lrx0JNQdcaB2SaX4xPoA2b15Fnq+ZEdBNyjRNds6RUVsA5oVRIh9GoVvIQLwBJ4"
			}
		}
		hatch: agent: {
			mount: "data-hatch=\"<unit>\", naming an #App.capabilities.vendored entry — the element renders nothing"
			props: "data-prop-* attributes, delivered as one current-value object, withheld until the unit says it is ready"
			events: answer: {
				performs: "dispatches a non-bubbling CustomEvent of the same name on the mount element, where data-on-answer names the reduce that receives it"
				note:     "the detail is rebuilt from its declared payload shape and frozen; the unit's own object never crosses"
			}
			// The terminal grants a unit nothing at either boundary.
			grants: []
			note:   "a classic same-origin Worker — its own thread, no DOM, and fetch/IndexedDB/the cache API intact. The port is the identity, so there is no origin check to make; the app's audit of the unit script and the pinned hash of what it loads are the whole boundary"
		}
	}

	surface: {
		// entry/css/boot are app-relative TARGET paths — where these land in
		// the app's own served tree, alongside shell.yaml and design.css
		// (pronto/emit.cue-owned, not declared here). Their CONTENT comes from
		// assets below; see _shellHtmlAsset. design.css isn't listed here —
		// it's #App's own generated file, nothing omnishell-specific about it.
		entry:        #Path
		entry:        *#Render.entry.source | string
		css:          #Path
		css:          *"shell/shell.css" | string
		boot:         #Path
		boot:         *"shell/boot.js" | string
		splash?:      {html: string, css: string}
		_splash:      [if splash != _|_ {"<div id=\"pronto-splash\" role=\"status\">\(splash.html)</div>"}, ""][0]
		_splashStyle: [if splash != _|_ {"<link rel=\"stylesheet\" href=\"./splash.css\">"}, ""][0]

		sw: #Path
		sw: *"offline-first-sw.js" | string

		assets: {
			html: strings.Replace(strings.Replace(strings.Replace(strings.Replace(
				strings.Replace(
					strings.Replace(
						strings.Replace(_shellHtmlAsset, "{description}", T.description, 1),
						"{language}", T.language, 1,
					),
					"{direction}", T.direction, 1,
				),
				"{modulepreload}", _preloadHtml, 1,
			), "{sharedstyles}", _sharedStyles, 1), "{splashstyle}", T.surface._splashStyle, 1), "{splash}", T.surface._splash, 1)
			css:  _shellCssAsset
			boot: *_bootJsAsset | string
			sw:   *_swJsAsset | string
		}

		interpreterRoot: #Path
		interpreterRoot: *"../../plugins/omnishell/interpreter" | string

		componentsRoot: #Path
		componentsRoot: *"../../plugins/omnishell/components" | string

		// The adapters the terminal ships: a control's value in its own
		// spelling on one side and a canonical type on the other
		// (plugins/omnishell/REFERENCE.md#adapters). Served like
		// the interpreter and never copied into an app, so there is one of each
		// and no app holds a stale twin; an app that needs its own writes it
		// under shell/handlers/ and the route names that instead. Not
		// preloaded: a screen fetches the one it names, when it names one.
		adapters: [...#Path]
		adapters: ["wallclock.js"]

		// Where this app reaches the terminal's command line: a runtime
		// directory of this plugin's own tree, app-relative, or the empty
		// string for the `omnishell` a consumer has on PATH. The layout an app
		// is built in decides, and `omnishell mode` writes that decision into
		// the app's package as a stanza unifying here — which is the whole
		// reason this is a field and not a path written into someone's source.
		runtime: #Path
		runtime: *"" | string

		// One leaf of that command line, run over the app's own directory.
		// Which entry answers is the toolchain's to say: a checkout answers
		// with the task below, naming the tree it is standing in, and an
		// install with the entry its mise config resolves, through mise
		// rather than PATH, where a shim is no promise (mise makes none for a
		// `path:` version). Neither asks the rule which OS it woke up on.
		_command: {
			for leaf in ["check markup", "check handlers", "check machines", "check battery", "check i18n", "check kinetic"] {
				(leaf): [
					if T.surface.runtime != "" {"mise run omnishell -- \(leaf) ."},
					"use tools.nu [run-mise]; run-mise exec -- omnishell \(leaf) .",
				][0]
			}
		}

		// The tree the runtime sits in, which is what the command reads beside
		// its own source: the suite config it type-checks against and the
		// interpreter the checkers load.
		_pluginRoot: strings.TrimSuffix(T.surface.runtime, "/runtime")

		// The task that word names in a checkout, for mise to merge from the
		// app's own conf.d. `dir` is what makes the leaf's `.` the app rather
		// than wherever the config was found, and the file is this plugin's
		// to write so the bootstrap config beside it never learns the name.
		miseConf: [
			if T.surface.runtime != "" {"""
				[tasks.omnishell]
				dir = "{{cwd}}"
				run = "deno run --no-lock --no-check --node-modules-dir=none --config \(_pluginRoot)/test/deno.json --allow-read=.,\(_pluginRoot) --allow-write=. --allow-env \(T.surface.runtime)/cli.ts"

				"""},
			"",
		][0]

		// What a compiler reaches this plugin through, rather than importing
		// it: the command that prints one app's markup as JSON
		// (read-markup.ts's header is the contract), the published #Machine
		// every chart in that markup is vetted against, and the command that
		// renders its documents. All are
		// spawned from the app's own directory, so all are app-relative, and
		// a consumer that keeps the terminal somewhere else states where by
		// unifying these — which is the whole reason they are fields and not
		// paths written into someone's source.
		markupReader:     #Path
		markupReader:     *"../../plugins/omnishell/read-markup.ts" | string
		documentRenderer: #Path
		documentRenderer: *"../../plugins/omnishell/render-documents.ts" | string
		documentConfig:        #Path
		documentConfig:        *"../../plugins/omnishell/server/deno.json" | string
		// Every policy admits the scripts a served document runs inline
		// (interpreter/document.js), by the hash of their bytes: a renderer
		// writes documents no release has seen.
		contentSecurityPolicy: strings.Replace(strings.TrimSpace(_cspAsset), "script-src 'self'",
			"script-src 'self' \(strings.Join([for s in _inlineScripts {"'sha256-\(base64.Encode(null, sha256.Sum256(s)))'"}], " "))", 1)
		machineSchema:         #Path
		machineSchema:         *"../../plugins/omnishell/machine.cue" | string

		// The entry page fetches the boot graph in parallel at t=0 instead of
		// discovering each import a round-trip after its parent executes. The
		// data plane is on that graph: every screen that paints a row waits on
		// it, so deferring it moves a first paint later by its whole chain.
		// What stays off loads only on a path a first paint does not take:
		// storybook.js under ?storybook, ses when a handler first runs,
		// js-yaml for legacy YAML shell configs, vendor/messages.js only for
		// uncompiled dev catalogues, morphlex when a template changes
		// under a mounted screen, kinetic, prng and game-inputs for a kinetic
		// child and its mount, its sound seat, the rollback session, its channel and GGRS for
		// a duel, and the
		// presenter's worker script, which no page runs, and source-sync.js, which
		// only a development shell follows.
		_preloadSkip: {
			"presenter.js":                  true
			"deferred-boot.js":              true
			"storybook.js":                  true
			"source-sync.js":                true
			"vendor/ses.umd.min.js":         true
			"vendor/flagd.js": true
			"vendor/openfeature.js": true
			"feature-flags.js": true
			"vendor/js-yaml.js":             true
			"vendor/messages.js":            true
			"vendor/xwing.js":               true
			"vendor/morphlex.js":            true
			"kinetic.js":                    true
			"kinetic-session.js":            true
			"kinetic-sound.js":              true
			"kinetic-milestones.js":         true
			"kinetic-mount.js":              true
			"rtc-channel.js":                true
			"vendor/ggrs/ggrs_wasm.js":      true
			"vendor/ggrs/ggrs_wasm_bg.wasm": true
			"prng.js":                       true
			"vendor/game-inputs.js":         true
		}
		_preloadHtml: strings.Join([for m in modules if _preloadSkip[m] == _|_ {
			"<link rel=\"modulepreload\" href=\"/omnishell/interpreter/\(m)\">"
		}], "\n")

		secretFields: *false | bool
		modules: [...#Path]
		modules: [
			"shell.js", "cortex-navigation.js", "row-attachments.js", "machine-engine.js", "observe-actor.js", "invoked-actors.js", "chrome.js", "screen.js", "action-binding.js", "screen-shortcuts.js", "presentation-outputs.js", "time.js", "fragment.js", "data-sync.js", "interaction-collections.js", "feature-flags.js", "abort.js", "validate.js", "render.js",
			"release-plan.js", "read-contract.js", "early-replay.js", "reach.js", "nav-feedback.js", "preloads.js", "link-prefetch.js", "passkey-signals.js", "signin.js", "consent.js", "attribution.js", "events.js", "conversions.js", "markup.js", "script-url.js", "deferred-boot.js", "revalidation.js", "source-sync.js",
			"host-dom.js", "dom-ownership.js", "hatch.js", "hatch-worker.js", "hatch-presenter.js", "presenter-realm.js", "presenter.js",
			"storybook.js", "jessie.js", "statechart.js", "kinetic.js", "kinetic-milestones.js", "kinetic-session.js", "kinetic-sound.js", "kinetic-mount.js", "rtc-channel.js", "prng.js",
			"vendor/mecha-client.js", "vendor/flagd.js", "vendor/openfeature.js", "vendor/xstate.js", "vendor/js-yaml.js", "vendor/ses.umd.min.js", "vendor/morphlex.js",
			if secretFields {"vendor/xwing.js"},
			"vendor/messages.js", "vendor/game-inputs.js", "vendor/ggrs/ggrs_wasm.js", "vendor/ggrs/ggrs_wasm_bg.wasm",
		]

		screens: [...{name: string, html: #Path, css: #Path, shared: *[] | [...#Path]}]
		// A stylesheet every screen imports defines the frame before any screen
		// loads. Route-specific imports remain with their screen.
		_sharedStyles: strings.Join([for p in shared if len(screens) > 0
		if len([for s in screens if !list.Contains(s.shared, p) {s.name}]) == 0 {
			"<link rel=\"stylesheet\" href=\"../\(p)\">"
		}], "\n")

		handlers: [...#Jessie]
		handlers: *[] | [...#Jessie]

		// The renderer modules backing app-declared `data-text-format` names
		// (see `renderer` above). Served like a handler and resolved like one,
		// by basename out of each route's files.renderers.
		renderers: [...#Jessie]
		renderers: *[] | [...#Jessie]

		// Stylesheets screens share. Served like any other static; the list is
		// the union of what screens name, so it holds only referenced files.
		shared: [...#Path]
		shared: *[] | [...#Path]

		// Fold modules named by `pipelines[].fold`, served as the declared
		// contract of a pipeline's browser-side transform. The terminal's
		// projection of a fold sink runs one over the reader's own row.
		folds: [...#Jessie]
		folds: *[] | [...#Jessie]

		// Validation modules backing entity predicates, fetched before write.
		validations: [...#Jessie]
		validations: *[] | [...#Jessie]

		hostDom: *[] | [...#Path]

		// Each kinetic engine's module graph, linked at build time (pronto's
		// engine-link.ts) and imported by the cage (interpreter/jessie.js
		// evaluateEngine).
		engines: *[] | [...#Path]

		// Every file a vendored unit needs served, its own `src` among them:
		// the wrapper an engineer audited, and whatever that wrapper loads. A
		// glue script derives its .wasm URL from its own script URL, so a
		// unit's files land as siblings under one directory.
		units: [...#Path]
		units: *[] | [...#Path]

		// Served as plain statics so the terminal fetches active and default
		// catalogs by URL rather than embedding them into screen markup.
		messages: [...#Path]
		messages: *[] | [...#Path]

		// Split shell config fragments emitted by pronto under `.pronto/shell/`.
		shellSchemaTables: [...string]
		shellSchemaTables: *[] | [...string]
		shellRouteScreens: [...string]
		shellRouteScreens: *[] | [...string]
		shellSeedTables:   [...string]
		shellSeedTables:   *[] | [...string]

		// Release preparation verifies these addresses before hashing the tree.
		documents: [...string]
		documents: *[] | [...string]

		// Invariants of the terminal's own rendering surface, which no app can
		// re-derive — the same reason auth and text-formats are published here.
		// `verb` is the cheapest layer that can answer each. The loop owns this
		// vocabulary; it is restated here because omnishell is consumed on its
		// own and cannot import a sibling plugin.
		verbs: [string]~(Name,_):  {verb: "setup" | "generate" | "build" | "launch" | "release", cmds: [...string], note: string}
		checks: [string]~(Name,_): {
			verb:      "lint" | "test" | "integrate"
			cmds:      [...string]
			note:      string
			if verb == "test" {unit?: {...}}
		}
		checks: visual: {
			// A laid-out page over real content, so the cluster has to be up
			// however cheap `lint` would look. The runtime comes up fresh in
			// the runner's own stack, seeded by the app's state, never the
			// launch stack a person is using.
			verb: "integrate"
			cmds: [(#BkidCheck & {runner: "ci-visual"}).out]
			note: "DOM checks over every route with a viewport budget, run in a container beside the app; only critical findings fail"
		}
		let deterministicUnit = {files: [], seeded: false, env: []}

		// The four checks below are COMMANDS: which interpreter runs a
		// checker, on which lockfile and type-check policy, reaching which
		// files and which of the environment, is the terminal's own business
		// and lives behind its command line (runtime/cli.ts). What a caller
		// states is the leaf and the directory to answer for.
		checks: machines: {
			verb: "test"
			unit: deterministicUnit
			cmds: [T.surface._command["check machines"]]
			note: "every arrow of every emitted chart fires, and XState agrees where each one lands"
		}
		if len(T.surface.messages) > 0 {
			checks: i18n: {
				verb: "test"
				unit: deterministicUnit
				cmds: [T.surface._command["check i18n"]]
				note: "every route and state hydrates under every declared locale without unlocalized leaks or un-interpolated placeholders"
			}
		}

		checks: handlers: {
			// Source and a compartment are the whole of what it needs — no
			// cluster, no page — so it answers at the cheapest verb there is.
			verb: "lint"
			cmds: [T.surface._command["check handlers"]]
			note: "every Jessie module the app declares loads in the compartment its role runs in"
		}

		checks: battery: {
			// Source, a compartment and the emitted schema are the whole of
			// what it needs — no cluster, no page — but every handler and
			// validation module is exercised on generated inputs, so it answers
			// at the verb that admits work rather than at the one whose
			// promise is that it does none.
			verb: "test"
			unit: {files: [], seeded: true, env: ["OMNISHELL_GENERATED_FUEL"]}
			cmds: [T.surface._command["check battery"]]
			note: "every handler and validation module the app declares survives inputs drawn from its own schema: confined, within its fuel budget, deterministic, and mutating nothing it was handed"
		}

		checks: markup: {
			// The screens and the emitted schema are the whole of what it needs
			// — no cluster, no page, and nothing evaluated — so it answers at
			// the cheapest verb there is. The rules are the terminal's own
			// (interpreter/lint.ts), so a terminal consumed on its own brings
			// them along.
			verb: "lint"
			cmds: [T.surface._command["check markup"]]
			note: "every screen's markup says something the terminal's grammar admits, about entities the program declares"
		}

		statics: [...#Static]
		statics: list.Concat([
			[
				// Watched like the screens are: all of these are regenerated by
				// `just generate` from the program, and a design token or a seed
				// row that does not reach the running container is a hot reload
				// that works for some edits and not others.
				{file: T.surface.entry, target: "/srv/\(T.surface.entry)", watch: true}
				{file: T.surface.css, target: "/srv/\(T.surface.css)", watch: true}
				if T.surface.splash != _|_ {
					{file: "shell/splash.css", target: "/srv/shell/splash.css", watch: true}
				}
				{file: T.surface.boot, target: "/srv/\(T.surface.boot)", watch: true}
				{file: T.surface.sw, target: "/srv/\(T.surface.sw)", watch: true}
				{file: ".pronto/shell/index.json", target: "/srv/.pronto/shell/index.json", watch: true}
				for t in T.surface.shellSchemaTables {
					{file: ".pronto/shell/schema/\(t).json", target: "/srv/.pronto/shell/schema/\(t).json", watch: true}
				}
				for s in T.surface.shellRouteScreens {
					{file: ".pronto/shell/routes/\(s).json", target: "/srv/.pronto/shell/routes/\(s).json", watch: true}
				}
				for t in T.surface.shellSeedTables {
					{file: ".pronto/shell/seed/\(t).jsonl", target: "/srv/shell/seed/\(t).jsonl", watch: true}
				}
				{file: "shell/design.css", target: "/srv/shell/design.css", watch: true}
			],
			[for s in T.surface.screens for kind in ["html", "css"] {
				file:   s[kind]
				target: "/srv/\(s[kind])"
				watch:  true
			}],
			[for h in T.surface.handlers {
				file:   h
				target: "/srv/\(h)"
				watch:  true
			}],
			[for r in T.surface.renderers {
				file:   r
				target: "/srv/\(r)"
				watch:  true
			}],
			[for c in T.surface.shared {
				file:   c
				target: "/srv/\(c)"
				watch:  true
			}],
			[for f in T.surface.folds {
				file:   f
				target: "/srv/\(f)"
				watch:  true
			}],
			[for v in T.surface.validations {
				file:   v
				target: "/srv/\(v)"
				watch:  true
			}],
			[for f in T.surface.hostDom {file: f, target: "/srv/\(f)", watch: true}],
			[for f in T.surface.engines {file: f, target: "/srv/\(f)", watch: true}],
			// Unwatched, unlike every other app-authored file here: the watch
			// list becomes compose develop sync+restart entries, and a unit's
			// unaudited half is megabytes that would restart the proxy on every
			// launch. Editing a unit is a rebuild.
			[for u in T.surface.units {
				file:   u
				target: "/srv/\(u)"
				watch:  false
			}],
			[for m in T.surface.messages {
				file:   m
				target: "/srv/\(m)"
				watch:  true
			}],
			// The interpreter is hand-written and edited in the loop, so it is
			// watched like an app's own screens are.
			[for m in T.surface.modules {
				file:   "\(T.surface.interpreterRoot)/\(m)"
				target: "/omnishell/interpreter/\(m)"
				watch:  true
			}],
			[for m in T.surface.adapters {
				file:   "\(T.surface.componentsRoot)/\(m)"
				target: "/omnishell/components/\(m)"
				watch:  true
			}],
		])
	}
}
