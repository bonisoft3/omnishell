# Comparing component libraries on a packaged OmniShell route

## Destination combobox

The comparison keeps the destination row, live option query, selection key, machine effect, and navigation lifecycle fixed. Each candidate gets its own single-file build of Elsewhere and its own browser page. The [[prepare.mjs|fixture builder]] uses the repository's Pronto bundler and OmniShell interpreter. Only the research fixture declares the vendor hatch. The app's Trusted Types policy stays in force.

| Library | Plain Chromium | Packaged route |
| --- | --- | --- |
| Lion UI | Keyboard selection passes with a combobox subclass that displays the option label while retaining its key. | Lit requests the `lit-html` Trusted Types policy at startup. The app rejects that policy. |
| Spectrum Web Components | Keyboard selection displays the chosen option. | Lit requests the same disallowed policy at startup. The bundled combobox imports zero React or React Aria modules. |
| Elix | The filter combobox selects the expected key. | The component assigns a template string to `innerHTML`. Chromium requires TrustedHTML and stops the component from rendering. |
| Basecoat | Keyboard selection returns the expected key. | The controller enhances the renderer's HTML options. A mount-scoped observer refreshes its option cache when rows change. |

Without the refresh, adding Vigo while the popup was open rendered a visible option, but clicking it left the stored destination empty. The [[host.js|adapter]] now calls Basecoat's public refresh method after the renderer changes the list and disconnects the observer on screen abort. The same adapter uses the existing value binding to suppress echoed model writes and releases the popup on departure. Basecoat also installs a document-wide component observer. The focus and write checks on navigation exercise one instance across a screen change; they do not establish document-wide isolation.

[[results.json|Recorded results]] include the four plain-browser controls, bundle input checks, mount results, and the hosted behavior checks for each candidate that reached mount. The [[run.mjs|browser cases]] exercise keyboard and pointer selection, external admission, live insertion, rename, reorder, removal, disabled choices, focus after departure, and exactly one commit after returning. The destination cases cover desktop Chromium.

## Basecoat and Vercel on the same app screen

| Interaction | What the packaged tests establish |
| --- | --- |
| Menu action | Both vendors deliver the same command directly to a screen machine that toggles the hotel’s saved field. Keyboard activation followed by a click toggles it twice. Dismissing the menu invokes it zero times. |
| Menu radio selection | Both update the stored collection once, display an external change without sending a command back, and discard listeners on navigation. The same cases run at 1280 and 390 CSS pixels in Chromium. See [[menus/run.mjs|cases]] and [[menus/results.json|results]]. |
| Date picker | Both accept a typed leap day and a calendar selection standalone. On the packaged route, Vercel also preserves the committed date on invalid input and displays an external update. The unpatched Basecoat control hits a TrustedHTML requirement during mount. The [[../../../components/basecoat/README|packaged adapter]] carries a pinned Flatpickr 4.6.13 patch and passes the [[../../../../pronto/basecoat-components_test.ts|native catalog browser cases]]. See [[dates/run.mjs|cases]] and [[dates/results.json|results]]. |

The [[bind-search-field.js|fixture binding]] uses the SDK’s existing value binding for destination, collection and date. A stored choice has a current value that the host can admit and compare. A command has an occurrence to deliver each time. The [[menus/host.js|menu host]] therefore routes an allowlisted command to an existing machine event and binds the radio group separately. The menu tests check the rendered checkmark alongside the store because they can diverge. The [[menus/vercel.js|Vercel adapter]] also checks the controlled group’s current value before skipping a write. The [[menus/basecoat.js|Basecoat adapter]] reads the clicked item and projects stored selection onto the radio items.

Keep vendor event names, DOM refresh, focus behavior and calendar rendering in the adapters. The results support reusing the value binding and machine dispatch for a second library. They cover a fixed menu and one live combobox. Dynamic menu entries, touch input, assistive technology and public Basecoat authoring remain unverified.

## Running the comparison

Install the repository-pinned SDK dependencies in `plugins/omnishell/components/ui-sdk` with `pnpm install --frozen-lockfile --ignore-scripts`. From this probe directory run `npm ci` and `npx playwright install chromium` with the repository Deno toolchain on PATH. Run `npm test` for the four comboboxes, `npm run test:menus` for the paired menus and `npm run test:dates` for the paired date pickers. Each runner creates temporary app copies and records its own results.
