import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import "@test/harness";
import { parseHTML } from "linkedom";
import { renderDocument } from "../interpreter/document.js";
import { ProgramError } from "../interpreter/fragment.js";
import { withBrowser } from "../interpreter/smoke-browser.js";

const route = {
	screen: "feedback",
	path: "/",
	nav: { strip: false },
	files: { html: "feedback.html", css: "feedback.css", handlers: [] },
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function feedback(
	limit: number,
	check: (probe: {
		render(signal?: AbortSignal): ReturnType<typeof renderDocument>;
		queries(): number;
		subscribers(): number;
		firstRead: Promise<void>;
	}) => Promise<void>,
) {
	const callbacks = new Set<() => void>();
	const firstRead = Promise.withResolvers<void>();
	let queries = 0;
	await withBrowser({
		fetch: async (input: RequestInfo | URL) =>
			new Response(
				String(input).endsWith(".css")
					? ""
					: '<section class="screen"><div data-live="item"><template data-item><p data-text="{name}"></p></template></div></section>',
			),
	}, () =>
		check({
			queries: () => queries,
			subscribers: () => callbacks.size,
			firstRead: firstRead.promise,
			render: (signal) =>
				renderDocument({
					entry:
						'<html><head></head><body><main id="app"></main><script type="module" src="/boot.js"></script></body></html>',
					parse: (text) => parseHTML(text).document,
					cfg: { app: "feedback", routes: [route] },
					route,
					appBase: new URL("https://feedback.test/"),
					origin: "https://feedback.test",
					messages: {},
					rows: true,
					signal,
					onHead() {},
					onChunk() {},
					store: {
						subscribe(_table: string, fn: () => void) {
							callbacks.add(fn);
							return () => callbacks.delete(fn);
						},
						async query() {
							queries++;
							firstRead.resolve();
							if (queries < limit) {
								queueMicrotask(() => {
									for (const fn of callbacks) fn();
								});
							}
							return [{ id: "one", name: `revision-${queries}` }];
						},
					},
				}),
		}));
}

Deno.test("initial hydration yields to cancellation while reads keep waking their region", async () => {
	await feedback(4096, async (probe) => {
		const abort = new AbortController();
		const rendering = probe.render(abort.signal);
		const rejected = assertRejects(
			() => rendering,
			DOMException,
			"cancel feedback",
		);
		await probe.firstRead;
		await tick();
		abort.abort(new DOMException("cancel feedback", "AbortError"));
		await rejected;
		assert(probe.queries() < 256);
		assertEquals(probe.subscribers(), 0);
		const stoppedAt = probe.queries();
		await tick();
		assertEquals(probe.queries(), stoppedAt);
	});
});

Deno.test("initial hydration applies the settlement pass bound before returning a handle", async () => {
	await feedback(512, async (probe) => {
		await assertRejects(
			() => probe.render(),
			ProgramError,
			"exceeded 256 passes",
		);
		assertEquals(probe.queries(), 256);
		assertEquals(probe.subscribers(), 0);
		await tick();
		assertEquals(probe.queries(), 256);
	});
});

Deno.test("finite initial feedback still renders its final revision", async () => {
	await feedback(3, async (probe) => {
		const rendered = await probe.render();
		try {
			assertEquals(probe.queries(), 3);
			assert(rendered.html.includes("revision-3"));
		} finally {
			rendered.handle.stop();
		}
		assertEquals(probe.subscribers(), 0);
		await tick();
	});
});
