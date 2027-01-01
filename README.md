<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
    <img src="assets/logo-light.svg" alt="omnishell" width="360">
  </picture>
</p>

# omnishell

Omnishell is Pronto's frontend framework: the virtual terminal that renders a
program's screens and owns every effect at the browser boundary. A screen is
HTML; a `data-live` region is a standing query in PostgREST's filter grammar;
data changes only through a form or through the writes a Jessie reduce returns;
and a reduce is a pure function from rows to writes.

This gives an application the modern frontend properties without an application
framework inside every screen: reads are local and reactive, mutations follow
one visible path, offline is ordinary, and the remaining client computation is
pure. The interpreter owns fetching, DOM effects, replication, and authority;
application code only declares screens and derives writes.

> **Writing an app? Start with [GUIDE.md](GUIDE.md).** It covers the
> reduce contract, what wakes it and what it receives, the rules that bite, and
> the mappings to Elm/TEA, Datalog, htmx and Datomic. `apps/shadcnui` is the
> worked gallery for the presentation vocabulary; `apps/truco` is the reference
> for the data plane.

## Snapcards in action

![The same decks stay in view when Snapcards switches from Gallery to Home. In the study desk, the controls switch to Chinese before the deck title and card labels.](assets/snapcards-navigation-translation.webp)

- **Gallery to Home.** The URL changes while Omnishell updates the mounted
  library's `shelf` parameter. The decks stay in view, and scrolling up reveals
  Home's featured deck.
- **English to Chinese.** Omnishell applies Snapcards' message catalogue to
  the study desk controls. Snapcards translates the deck in the background,
  and Omnishell's live bindings update the title and card labels as the
  translations arrive.

[Try it in Snapcards](https://snapcards.fun/).

## The runtime

| Concern | Where |
|---|---|
| Writing a screen — the contracts, in one page | [GUIDE.md](GUIDE.md) |
| Region grammar, bindings, forms, clicks | `interpreter/screen.js` (the comments are the spec) |
| The reduce sandbox and its denylist | `plugins/pronto/jessie.ts` |
| What may be declared: entities, screens, forms, seeds | `plugins/pronto/schema.cue` |
| Emission — markup, `.pronto/shell/`, compose, docker | `plugins/pronto/write.ts` |
| Design tokens and roles | `plugins/pronto/styles.ts`, `apps/shadcnui` |
| Terminal doctrine, the event surface, the arguments | [`docs/`](docs/) |
| Unbreakable machines, effect safety, and verification | [`docs/machines.md`](docs/machines.md) |
| Every `data-*`, with its meaning | [`REFERENCE.md`](REFERENCE.md) |
| Changing the interpreter itself | [CONTRIBUTING.md](CONTRIBUTING.md) |
| Every document, with its type | [docs/index.md](docs/index.md) |

The interpreter is loaded by `interpreter/shell.js` at runtime. It is plain ES
modules with no build step in development; releases bundle, code-split, and
minify the app and interpreter ESM graph in `server/release-addresses.ts`.

### The command line

What a program reaches the terminal's checks through. Pin the release in the
project's `.mise.toml` and `omnishell` is on PATH:

```toml
[tools]
"github:bonisoft3/omnishell" = "0.85.0"
```

```
omnishell check aria     <appDir>    # ARIA obligations in declared screens
omnishell check markup   <appDir>    # every screen says what the grammar admits
omnishell check handlers <appDir>    # every Jessie module loads in its role's compartment
omnishell check machines <appDir>    # every arrow of every emitted chart fires
omnishell read  markup   <appDir>    # what one app's screens say, as JSON
omnishell mode  <appDir>             # the stanza naming which omnishell the checks run
```

The ARIA check reports satisfied, violation or unchecked obligations; only violations fail. See [[docs/accessibility#checking-declarations]].

A check takes `--self-test` in the directory's place, and answers on its own
fixtures. Other checks print findings as `{severity, path, message}` JSON on stdout; a
finding that is not advisory is a non-zero exit.

The deno flags and the permission grants each leaf runs on live behind
`runtime/cli.ts`, so a caller states the check and the directory and nothing
else. `omnishell mode` is what `terminal.cue`'s `surface.runtime` reads: the bare
token, the `omnishell` mise resolves.

## Development

```bash
just setup     # install tools via mise
just build     # typecheck via deno check
just test      # smokes, the unit suite, the battery's self-test
just integrate # container build, then the browser and visual suites
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers which suite can see which kind of
change, and the two invariants to preserve when touching the interpreter.

## License

[GPL-3.0](LICENSE)
