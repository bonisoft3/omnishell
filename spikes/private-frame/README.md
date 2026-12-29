# eSocial2 archive on a cold phone

The [[../../../pronto/docs/screens#How a route's first document is rendered|SSG contract]]
leaves space management to each screen. The archive's scroll viewport needs
a block layout even before its component starts. Its mobile navigation
reserves a second row until the account control arrives. The toolbar and its
buttons declare the slots the UI SDK applies on mount.
Otherwise the horizontal padding drops from 12px to 10px per side.
The first document thumbnail originally painted last in English. At 1rem
the fixed subtitle is the largest element in this fixture.

## Reproduce

Generate eSocial2 first. From the repository root, run the fixture server
in one terminal.

```sh
deno run --allow-read --allow-net=127.0.0.1:8731 --no-lock --config plugins/omnishell/test/deno.json plugins/omnishell/spikes/private-frame/serve.js
```

In another, set MODULES to an absolute node_modules directory containing
Lighthouse 13.6.0 and puppeteer-core 25.18.1 and CHROME to the browser
executable. The last argument controls the number of paired audits.

```sh
node plugins/omnishell/spikes/private-frame/measure.mjs "$MODULES" "$CHROME" 3
```

The browser checks login for missing and revoked sessions, a wrong-role
redirect, and heading identity after the first document arrives on
`/archive` and `/en/archive`. Each audit opens a new page on `/en/archive`
with the HTTP cache cleared and sign-in storage preserved. The query
selects either the SPA entry or the generated static document. Both use
the same screen CSS and runtime. Each audit must reach the fixture row.

## Measurements

Lighthouse mobile defaults, Chrome 159.0.8154.113. Times are milliseconds.
Each row gives three runs in order.

| Entry | Largest contentful paint | Cumulative layout shift | Total blocking time |
|---|---|---|---|
| SPA | 15814 / 16745 / 15680 | 0 / 0 / 0 | 31 / 88 / 28 |
| SSG | 2404 / 2408 / 2403 | 0 / 0.002059 / 0 | 11 / 39 / 3 |

This isolates the entry and adoption paths. The server substitutes
authentication responses and one synthetic document after 700 ms. It
omits live sync, the service worker, release addressing, compression and
the deployed network. Larger rows, authentication latency and production
assets can change which element paints last and when it appears.
