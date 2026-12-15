# AFTERHOURS

A self-contained React music discovery app. Start with [[docs/index]].

## Run

From this directory, with Node.js 20+ and npm:

```sh
npm ci
npm start
```

Open **http://127.0.0.1:4313**. The server builds once on startup; restart it after source edits.

```sh
npm run build
```

The build writes static HTML, JS, CSS, and source maps to `dist/`. Fonts are embedded in the CSS; all artwork is inline SVG. The running app makes no external requests.

## Verify

With the preview server running:

```sh
npx playwright install chromium
npm test
```

The six Playwright checks cover search/reset, keyboard city selection, combined filters, saved counts, detail-dialog focus, mobile bounds, and offline interaction.

State lives in React and resets on reload. Saving is a shortlist action, not a ticket reservation. The supplied event records and IDs are preserved in `src/events.json`.

Authoring notes and validation evidence are in [[AUTHOR-REPORT]].
