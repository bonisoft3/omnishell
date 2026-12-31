// plugins/omnishell/bayt.cue — bayt configuration for the omnishell
// linting/auth plugin.
//
// Deno resolves source imports; host browser tests use the workspace's pnpm
// lockfile. The container build does not need node_modules.
//
// It composes mise + sayt verbs directly rather than a language stack — same
// shape as services/boxer (Rust) and services/tracker-tx (yaml-only), where
// no stack exists either.
//
// release / launch / verify stay in .say.yaml as direct invocations
// (omnishell publishes via npm, not a release image).
package omnishell

import (
	"strings"

	bayt "github.com/bonisoft3/bayt/core:bayt"
	deno "github.com/bonisoft3/bayt/stacks/deno"
	mise "github.com/bonisoft3/bayt/stacks/mise"
	sayt "github.com/bonisoft3/bayt/stacks/sayt"
)

// Unit tests: the deno suite over test/ (per test/deno.json, which maps
// @test/harness), then a curated subset of the deno interpreter smokes — this
// target's share, not the whole list.
//
// A smoke is named and invoked by path, never discovered: the non-.test name
// keeps it out of test discovery, and shell.js imports js-yaml through a CDN
// specifier only deno's --allow-import admits. --allow-env is for the
// LOCKDOWN_* options lockdown probes.
//
// The smokes fetch a lockfile-pinned ses bundle, and `test` may not touch the
// network, so acquisition is its own lower-priority cmd and the run itself is
// --cached-only. The test/ suite needs no acquisition cmd: the build stage's
// `deno check` walks the same test/deno.json graph and integrate FROMs build,
// so DENO_DIR already holds it. DENO_DIR must stay a real image path: a cache
// mount would be scoped to the acquiring RUN and the next layer would find it
// empty.
// --lock is explicit because deno anchors the lockfile at the workspace root
// (this package.json), not beside --config; without it the pins go unread.
// test/project-native.test.ts,
// test/chrome-direction.test.ts, test/entry-document.test.ts,
// test/document.test.ts, test/locale-resolver.test.ts,
// test/vendor-bundle.test.ts, test/arbitrary-types.test.ts and
// test/data-sync-parity.test.ts and test/check-presentation-apps.test.ts read the repository root — pronto's schema
// and its type table, apps/realworld's and apps/apexrun's emitted shells, every app's emitted
// design.css, every app's entry document, apps/golaberto's served tree, every
// app's declared locales, the client source the battery's generator is graded
// against, and every app's declared keys —
// which no image here carries, so both
// targets leave them out. The host test verb runs package.json's test
// script on a full checkout, and that is where they run.
_smokes: strings.Join([
	for f in ["adapter", "clock", "handler", "hatch", "kinetic", "login", "nav", "ondemand", "pending", "renderer", "validate", "worker"] {"interpreter/\(f)-smoke.js"},
], " ")

_smokeCmd: {
	"cache-smokes": (deno.#cmd & {
		priority: -1
		do:       "deno cache --config interpreter/deno.json --lock interpreter/deno.lock --frozen --allow-import=cdn.jsdelivr.net:443 \(_smokes)"
	}).out
	"cache-server": (deno.#cmd & {
		priority: -1
		do:       "deno cache --config server/deno.json --lock server/deno.lock --frozen server/prepare.ts server/parallel.ts server/release-addresses_test.ts"
	}).out
	"builtin": {
		shell: "sh"
		do:    "sh -c 'deno test --parallel --config test/deno.json --lock test/deno.lock --frozen --cached-only --no-check --allow-env --allow-read --allow-write --allow-import --allow-net --allow-sys --allow-run=deno --ignore=test/check-presentation-apps.test.ts,test/project-native.test.ts,test/snapcards-divkit.test.ts,test/chrome-direction.test.ts,test/entry-document.test.ts,test/document.test.ts,test/locale-resolver.test.ts,test/vendor-bundle.test.ts,test/arbitrary-types.test.ts,test/data-sync-parity.test.ts,test/golaberto-prefix.test.ts test/ && deno test --config server/deno.json --lock server/deno.lock --frozen --cached-only --no-check --allow-read --allow-write server/release-addresses_test.ts && deno test --config interpreter/deno.json --lock interpreter/deno.lock --frozen --cached-only --allow-env --allow-read \(_smokes)'"
	}
}

_monorepoOnlyTests: [
	// Statically import libraries/mecha or plugins/pronto; only present in a full monorepo checkout.
	"test/acquisition-model.test.ts",
	"test/canonical-order.test.ts",
	"test/engine-confidence/release-rollback.ts",
]

_omnishell: bayt.#project & {
	dir:      "plugins/omnishell"
	activate: "mise x --"

	// Inline registry cache avoids importing monorepo-only bonisoft.org/bake in this published CUE module.
	bake: cache: {
		type:     "registry"
		registry: "registry.depot.dev/${DEPOT_PROJECT_ID:-f5k5087x1b}"
		scope:    "omnishell-bake-cache-v1"
	}

	targets: {
		"setup": sayt.setup & mise.install & {
			dockerfile: bayt.nubox
		}
		"doctor": sayt.doctor & mise.doctor

		// Build = the typecheck, which is what gates a successful "build".
		// No emitted JS artifact: downstream consumers import .ts directly, so
		// the typecheck IS the build. It reads the data-plane bundle (test/type-table.ts and
		// server/snapshot-store.js import it), which `bundle` builds first.
		"build": sayt.build & mise.exec & {
			// Public so pronto's build can take this source tree.
			visibility: "public"
			deps: [":bundle:outs"]
			srcs: exclude: _monorepoOnlyTests
			srcs: globs: [
				"src/**/*",
				// The check script typechecks test/ too, and reads its
				// deno.json — the image needs both. Tests import
				// interpreter modules, so those are check inputs as well.
				"test/**/*",
				"interpreter/**/*",
				// A checker, a reader or one of the battery's two halves at the
				// plugin root is in no other glob. Matched by shape rather than
				// named one by one: a checker the command line dispatches to and
				// this list has not learned of typechecks against a context it
				// is absent from, which is a container that builds and a verb
				// that fails.
				"check-*.ts",
				"expand-templates.ts",
				"arbitrary.ts",
				"battery-inputs.ts",
				"machine-battery-inputs.ts",
				// The adapter modules the terminal serves to an app's routes
				// (terminal.cue `componentsRoot`), and the suite that grades
				// them: both are this plugin's, so both ride its image.
				"components/**/*",
				// What a checker imports and the shape glob cannot reach:
				// check-visual reads the door's address from base-url, and the
				// list of served modules test/served-modules grades the
				// interpreter's import graph against lives in terminal.cue.
				"base-url.ts",
				"terminal.cue",
				"instrument.ts",
				"fold-laws.ts",
				"mutation-laws.ts",
				"project-native.ts",
				"read-markup.ts",
				"load-shell.ts",
				// The two renderers the tests import: the one a build runs and
				// the one a cluster serves.
				"render-documents.ts",
				"server/**/*",
				// The command line the checkers are reached through, which the
				// check script typechecks beside them.
				"runtime/**/*",
				"package.json",
				"tsconfig.json",
			]
			// Typecheck-only build, no artifact. Cross-project consumers
			// of the omnishell source tree (e.g. pronto's build) use
			// `plugins_omnishell:build:srcs` instead.
			cmd: "builtin": (deno.#cmd & {do: "pnpm run check"}).out
			dockerfile: from: ref: ":setup"
		}

		// Chains FROM :build so node_modules + sources from build flow in.
		// Stays parallel to integrate, which re-uses the same command —
		// omnishell has no separate integration suite.
		"test": sayt.test & mise.exec & {
			srcs: exclude: _monorepoOnlyTests
			srcs: globs: ["test/**/*", "runtime/**/*", "interpreter/**/*", "components/**/*", "check-*.ts", "expand-templates.ts", "base-url.ts", "terminal.cue", "project-native.ts", "read-markup.ts", "load-shell.ts", "render-documents.ts", "server/**/*", "offline-first-sw.js"]
			cmd: _smokeCmd
		}

		// CI's bake plugins_omnishell builds the integrate stage and never
		// :test, so this is what gates landing changes — install + check
		// (from the build chain) + the same unit tests. No docker-bridge.sh wrap
		// (no docker socket needed).
		"integrate": sayt.integrate & mise.exec & {
			srcs: exclude: _monorepoOnlyTests
			srcs: globs: ["test/**/*", "runtime/**/*", "interpreter/**/*", "components/**/*", "check-*.ts", "expand-templates.ts", "base-url.ts", "terminal.cue", "project-native.ts", "read-markup.ts", "load-shell.ts", "render-documents.ts", "server/**/*", "offline-first-sw.js"]
			dockerfile: {
				from: ref: ":build"
			}
			cmd: _smokeCmd
		}

		// The terminal's data plane, a build product of mecha's packages/client:
		// the browser surface its omnishell-entry.ts exports, bundled under that
		// package's deno.json from wherever mise resolves github:bonisoft3/mecha
		// (package.json bundle:mecha-client) — the release .mise.toml pins, or
		// under mise.local.toml the monorepo's tree, which the cross-project
		// srcs dep materialises at /monorepo/libraries/mecha and the staged
		// `[m]ise.local.toml` names. mecha-client.js is not checked in: build
		// COPYs it from this target's outs, and the mirror's cd.yml runs the
		// script before its image and release builds.
		"bundle": mise.exec & {
			visibility: "public"
			taskfile: run: "when_changed"
			deps: ["libraries_mecha:setup:srcs"]
			srcs: globs: [
				"[m]ise.local.toml",
				"interpreter/vendor/entry-morphlex.ts",
				"interpreter/vendor/bundle-morphlex.ts",
				"interpreter/vendor/bundle-mecha-client.ts",
				"interpreter/vendor/entry-js-yaml.ts",
				"interpreter/vendor/entry-xwing.ts",
				"interpreter/vendor/entry-xstate.ts",
				"interpreter/deno.json",
				"interpreter/deno.lock",
				"src/messages.ts",
				"package.json",
			]
			outs: globs: [
				"interpreter/vendor/mecha-client.js",
				"interpreter/vendor/morphlex.js",
				"interpreter/vendor/js-yaml.js",
				"interpreter/vendor/xwing.js",
				"interpreter/vendor/xstate.js",
				"interpreter/vendor/messages.js",
			]
			// Each leg runs package.json's script by name, rather than a second
			// spelling of it: test/vendor-bundle.test.ts runs the xstate script
			// to decide whether its checked-in bundle is stale, and a bundle
			// built two ways is one of them can be wrong about.
			cmd: "builtin": (deno.#cmd & {
				shell: "sh"
				do:    "sh -c 'pnpm run bundle:mecha-client && pnpm run bundle:morphlex && pnpm run bundle:js-yaml && pnpm run bundle:xwing && pnpm run bundle:xstate && pnpm run bundle:messages'"
			}).out
			dockerfile: from: ref: ":setup"
		}

		"generate": sayt.generate & {deps: [":bundle"], cmd: "builtin": do: "nu -c \"null\""}

		// The raster terminal (server/raster.ts): one seat's frame drawn in
		// the Chromium Playwright 1.65.1 pins, by the deno the toolchain pins.
		"raster-image": {
			visibility: "public"
			cmd: "builtin": null
			activate: ""
			srcs: globs: ["server/raster.ts", "server/deno.json", "server/deno.lock"]
			dockerfile: {
				from: name: _playwright
				workdir: "/raster"
				copy: [
					{from: {name: _deno}, srcs: ["/usr/bin/deno"], dst: "/usr/local/bin/deno"},
				]
				preamble: ["ENV DENO_DIR=/raster/.deno PORT=\(_rasterPort)"]
				epilogue: ["RUN deno cache --frozen --config server/deno.json --lock server/deno.lock server/raster.ts"]
				user:   "pwuser"
				expose: [_rasterPort]
				healthcheck: {
					test: ["CMD", "deno", "eval", "const r = await fetch('http://127.0.0.1:\(_rasterPort)/health'); Deno.exit(r.ok ? 0 : 1)"]
					interval: "5s", timeout: "3s", retries: 6, start_period: "10s"
				}
				entrypoint: ["deno", "run", "--frozen", "--cached-only", "--config", "server/deno.json", "--lock", "server/deno.lock", "--allow-all", "server/raster.ts"]
			}
			compose: {
				manual: true
				ports: ["127.0.0.1::\(_rasterPort)"]
			}
		}

		// What an installed app's images read of the terminal, at the image's
		// root: the interpreter and adapters caddy serves, the visual checker
		// and what it imports, the URL base tests share, and the markup reader
		// and machine schema. Published as bonitao/omnishell (cd.yml); an app
		// in the monorepo builds it from here instead (MONOREPO_COMPOSE_MODE).
		// FROM scratch with COPYs from the checkout alone, so the mirror builds
		// it without the graph: the data-plane bundle under interpreter/vendor
		// is the one `bundle` wrote to the tree, which cd.yml and the monorepo's
		// app builds run first.
		"runtime-image": {
			visibility: "public"
			cmd: "builtin": null
			activate: ""
			srcs: globs: _runtimeTree
			// At the root: the sources bayt copies land where the app's
			// images read them, as one layer.
			dockerfile: {
				from:    null
				workdir: "/"
			}
		}
	}
}

// The runtime image's tree; runtime/cli_test.ts holds it closed under what
// check-visual.ts, read-markup.ts and the two document renderers import.
_runtimeTree: [
	"interpreter/**",
	// Named beside the glob that holds it: a COPY of a name that is absent
	// fails the image build, where the glob would ship a 404.
	"interpreter/vendor/mecha-client.js",
	"components/**",
	"src/**",
	"test/storybook-injector.ts",
	"test/canonical.ts",
	"test/generated-fuel.ts",
	"check-visual.ts",
	"load-shell.ts",
	"base-url.ts",
	"read-markup.ts",
	"render-documents.ts",
	"server/**",
	"machine.cue",
]

project: _omnishell

// The image the raster terminal runs in: Playwright's, at the version the
// browser suites pin, so the Chromium it draws with is the one they test.
_playwright: "mcr.microsoft.com/playwright:v1.65.1-noble@sha256:1507cbfc550a63a6b7396791ca4f00df17beb56342d2447b3f106c306f525579"
_rasterPort: 8091
// terminal.cue's #Render.image: the deno the toolchain pins.
_deno: "denoland/deno:debian-2.9.7@sha256:fa335acdf6b72106eda2cb6a8cb5f4187e7630e357467489db4b2e7352d5e432"
