# Bootstrap on a packaged Omnishell route

Status: research probe with Bootstrap 5.3.8 and Chromium.

## Tabs

The [[tabs.html|author's example]] uses Bootstrap's button and panel markup. The [[host.js|fixture binding]] maps panel IDs to the `collection` field on the search row. The upstream Tab class handles arrow keys, Home, selection, ARIA and focus. The existing value binding consumes `shown.bs.tab` and suppresses feedback when projecting a restored row.

Stock Bootstrap registers document and window listeners at import and looks up each tab's target in the document. The [[vendor.mjs|pinned build patch]] omits the global registrations and resolves target elements through a weak map populated during screen mount. A source hash guards the patch on upgrades. This example admits static button tabs with distinct local panel IDs. The [[probe.test.mjs|packaged test]] puts a second copy with identical IDs earlier in the document, checks the inactive copy cannot drive selection, and exercises the mounted copy before and after a route change. Replay is exercised by restoring the row through the store.

## Modal

The [[modal-host.js|characterization fixture]] loads the stock modal plugin in its own test app. On open it appends a backdrop to the body, locks scrolling and traps focus. Escape restores trigger focus. Leaving the route with the modal open and disposing the instance releases focus and removes the backdrop, but leaves the body scroll lock and `modal-open` class. The route's permission boundary therefore excludes the stock modal. A screen with Bootstrap visual styling can use an already admitted dialog implementation where appropriate.

## Run

Follow the dependency setup in [[../four-library-probe/README|the packaged-route harness]], then run `npm ci --workspaces=false --ignore-scripts` and `npm test` in this directory. The two fixtures have separate browser bundles so the stock modal's document listeners cannot affect the tabs result.
