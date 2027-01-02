import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import "@test/harness";
import { parseHTML } from "linkedom";
import { renderDocument } from "../interpreter/document.js";
import { createStore } from "../interpreter/data-sync.js";
import { FIXTURE_CARRIERS } from "../interpreter/fixture-types.js";
import { until, withBrowser } from "../interpreter/smoke-browser.js";

Deno.test("cancelling initial hydration stops its screen before a late query resolves", async () => {
	const entered = Promise.withResolvers<void>(),
		answer = Promise.withResolvers<unknown[]>();
	const callbacks = new Set<() => void>();
	let queries = 0;
	const route = {
		screen: "cancel",
		path: "/",
		nav: { strip: false },
		files: { html: "cancel.html", css: "cancel.css", handlers: [] },
	};
	await withBrowser({
		fetch: async (input: RequestInfo | URL) =>
			new Response(
				String(input).endsWith(".css")
					? ""
					: '<section class="screen"><div data-live="item"><template data-item><p data-text="{name}"></p></template></div></section>',
			),
	}, async () => {
		const abort = new AbortController();
		const rendering = renderDocument({
			entry: '<html><head></head><body><main id="app"></main></body></html>',
			parse: (text) => parseHTML(text).document,
			cfg: { app: "cancel", routes: [route] },
			route,
			appBase: new URL("https://cancel.test/"),
			messages: {},
			rows: true,
			origin: "https://cancel.test",
			signal: abort.signal,
			onHead() {},
			onChunk() {},
			store: {
				subscribe(_table: string, fn: () => void) {
					callbacks.add(fn);
					return () => callbacks.delete(fn);
				},
				async query() {
					queries++;
					entered.resolve();
					return await answer.promise;
				},
			},
		});
		await entered.promise;
		const refused = assertRejects(
			() => rendering,
			DOMException,
			"test cancellation",
		);
		abort.abort(new DOMException("test cancellation", "AbortError"));
		await refused;
		assertEquals(callbacks.size, 0);
		const count = queries;
		answer.resolve([{ id: "late", name: "late" }]);
		await new Promise((resolve) => setTimeout(resolve, 10));
		assertEquals(queries, count);
		assertEquals(callbacks.size, 0);
	});
});

// Regression: the stream's refusal was heard only after the reads it never
// waited for, so until then it was an unhandled rejection, and after them late.
Deno.test("a stream that refuses ends its render at once, while a read is out", async () => {
	const callbacks = new Set<() => void>();
	const answer = Promise.withResolvers<unknown[]>();
	const route = {
		screen: "refuse",
		path: "/",
		nav: { strip: false },
		files: { html: "refuse.html", css: "refuse.css", handlers: [] },
	};
	const unheard: unknown[] = [];
	const listen = (event: PromiseRejectionEvent) => {
		event.preventDefault();
		unheard.push(event.reason);
	};
	globalThis.addEventListener("unhandledrejection", listen);
	try {
		await withBrowser({
			fetch: async (input: RequestInfo | URL) =>
				new Response(
					String(input).endsWith(".css")
						? ""
						: '<section class="screen"><div data-live="item"><template data-item><p data-text="{name}"></p></template></div></section>',
				),
		}, async () => {
			const late = setTimeout(() => answer.resolve([]), 2000);
			const started = performance.now();
			await assertRejects(
				() =>
					renderDocument({
						entry: '<html><head></head><body><main id="app"></main><script type="module" src="./boot.js"></script></body></html>',
						parse: (text) => parseHTML(text).document,
						cfg: { app: "refuse", routes: [route] },
						route,
						appBase: new URL("https://refuse.test/"),
						messages: {},
						rows: true,
						origin: "https://refuse.test",
						onChunk() {},
						onMark() {
							throw new Error("another template");
						},
						store: {
							subscribe(_table: string, fn: () => void) {
								callbacks.add(fn);
								return () => callbacks.delete(fn);
							},
							query: () => answer.promise,
						},
					}),
				Error,
				"another template",
			);
			clearTimeout(late);
			const elapsed = performance.now() - started;
			await new Promise((resolve) => setTimeout(resolve, 10));
			assertEquals(unheard, []);
			assertEquals(elapsed < 1000, true);
			assertEquals(callbacks.size, 0);
		});
	} finally {
		globalThis.removeEventListener("unhandledrejection", listen);
	}
});

Deno.test({
	name:
		"a cancelled lazy-query consumer releases its waiter without cancelling a surviving consumer",
	sanitizeOps: false,
	sanitizeResources: false,
	async fn() {
		const available = Promise.withResolvers<void>();
		const entered = Promise.withResolvers<void>();
		let requests = 0;
		const cfg = {
			app: "consumer-cancel",
			tables: ["item"],
			read: { item: "lazy" },
			carriers: FIXTURE_CARRIERS,
			access: { item: { scope: "public" } },
			schema: {
				item: {
					durability: "live",
					fields: [{ name: "id", type: "string", key: true }],
				},
			},
		};
		await withBrowser({
			storage: {
				"pronto-token": { token: "guest", user: { id: "guest", guest: true } },
			},
			fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
				const url = new URL(String(input));
				if (!url.pathname.endsWith("/electric/v1/shape")) {
					throw new Error(`unexpected path ${url.pathname}`);
				}
				requests++;
				entered.resolve();
				await available.promise;
				if (url.searchParams.get("live") === "true") {
					await new Promise<void>((_resolve, reject) => {
						init?.signal?.addEventListener(
							"abort",
							() => reject(init.signal!.reason),
							{ once: true },
						);
					});
				}
				const headers = {
					"electric-handle": "items",
					"electric-offset": "0_1",
					"electric-cursor": "1",
					"electric-schema": JSON.stringify({ id: { type: "text" } }),
				};
				const row = {
					key: '"public"."item"/"one"',
					value: { id: "one" },
					headers: { operation: "insert", relation: ["public", "item"] },
				};
				if (url.searchParams.has("subset__where")) {
					return Response.json({
						metadata: {
							xmin: "1",
							xmax: "1",
							xip_list: [],
							snapshot_mark: 1,
							database_lsn: "1",
						},
						data: [row],
					}, { headers });
				}
				return Response.json([
					{
						key: '"public"."item"/"one"',
						value: { id: "one" },
						headers: { operation: "insert", relation: ["public", "item"] },
					},
					{ headers: { control: "up-to-date", global_last_seen_lsn: "1" } },
				], {
					headers: {
						"electric-handle": "items",
						"electric-offset": "0_1",
						"electric-cursor": "1",
						"electric-schema": JSON.stringify({ id: { type: "text" } }),
					},
				});
			},
		}, async () => {
			const store = createStore("https://consumer.test", cfg);
			try {
				const abort = new AbortController();
				const opts = { filter: "id=eq.one&limit=1" };
				const cancelled = store.query("item", null, opts, abort.signal);
				const survivor = store.query("item", null, opts);
				await entered.promise;
				const views = (globalThis as any).__prontoViews as Map<
					string,
					{ waiters: Set<unknown>; view: { subscriberCount: number } }
				>;
				const waiters = () =>
					[...views.values()].reduce((n, view) => n + view.waiters.size, 0);
				await until(() => waiters() === 2, "two waiting consumers");
				const subscriptions = () =>
					[...views.values()].reduce(
						(n, entry) => n + entry.view.subscriberCount,
						0,
					);
				const subscribed = subscriptions();
				const rejected = assertRejects(() => cancelled);
				abort.abort();
				await rejected;
				assertEquals(waiters(), 1);
				assertEquals(subscriptions(), subscribed - 1);
				const before = requests;
				available.resolve();
				assertEquals((await survivor).map((row: any) => row.id), ["one"]);
				assertEquals(waiters(), 0);
				assertEquals(before > 0, true);
			} finally {
				available.resolve();
				await store.close();
			}
		});
	},
});
