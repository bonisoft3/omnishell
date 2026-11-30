import assert from "node:assert/strict";
import "@test/harness";
import { parseHTML } from "linkedom";
import { createStore, http } from "../interpreter/data-sync.js";
import { FIXTURE_CARRIERS } from "../interpreter/fixture-types.js";
import { until, withBrowser } from "../interpreter/smoke-browser.js";

const cfg = {
	carriers: FIXTURE_CARRIERS,
	mintedGuest: true,
	schema: { team: { durability: "server" } },
};
const address = "/crud/team?select=*";
const at = "https://ownership.invalid/page";
const seed = (store: ReturnType<typeof createStore>, value: string) =>
	store.seedReads(
		new Map([[address, JSON.stringify([{ id: "one", value }])]]),
		{ at },
	);
const read = (store: ReturnType<typeof createStore>) =>
	store.query("team", null, { current: true });

const documentWithSeed = (value: string) =>
	parseHTML(
		`<html><body><script id="pronto-reads" type="application/json">${
			JSON.stringify({ [address]: JSON.stringify([{ id: "one", value }]) })
		}</script></body></html>`,
	).document;

function test(name: string, fn: () => Promise<void>) {
	Deno.test({
		name,
		sanitizeOps: false,
		sanitizeResources: false,
		fn: async () => {
			const location = Object.getOwnPropertyDescriptor(globalThis, "location");
			const token = localStorage.getItem("pronto-token");
			try {
				Object.defineProperty(globalThis, "location", {
					configurable: true,
					value: new URL(at),
				});
				localStorage.setItem(
					"pronto-token",
					JSON.stringify({ token: "t", user: { id: "guest", guest: true } }),
				);
				await withBrowser({
					fetch: async () => Response.json([{ id: "one", value: "network" }]),
				}, fn);
			} finally {
				if (location) Object.defineProperty(globalThis, "location", location);
				else delete (globalThis as any).location;
				if (token === null) localStorage.removeItem("pronto-token");
				else localStorage.setItem("pronto-token", token);
			}
		},
	});
}

test("constructing a non-adopting store does not retire another store's seeds", async () => {
	const first = createStore("", cfg);
	seed(first, "first");
	const second = createStore("", { ...cfg, mintedGuest: false });
	try {
		assert.equal((await read(first))[0].value, "first");
	} finally {
		await first.close();
		await second.close();
	}
});

test("two stores keep different answers at the same seed address", async () => {
	const first = createStore("", cfg), second = createStore("", cfg);
	seed(first, "first");
	seed(second, "second");
	try {
		assert.equal((await read(first))[0].value, "first");
		assert.equal((await read(second))[0].value, "second");
	} finally {
		await first.close();
		await second.close();
	}
});

test("one store's remote write and close do not retire another store's seeds", async () => {
	const first = createStore("", cfg), second = createStore("", cfg);
	seed(second, "second");
	try {
		await first.patch("team", [{ key: "one", changes: { value: "changed" } }]);
		await first.close();
		assert.equal((await read(second))[0].value, "second");
	} finally {
		await second.close();
	}
});

test("each store waits for its own pending guest session", async () => {
	localStorage.removeItem("pronto-token");
	const gate = Promise.withResolvers<void>();
	let firstCalls = 0, secondCalls = 0;
	const first = createStore("", {
		...cfg,
		ensureSession: () => {
			firstCalls++;
			return gate.promise;
		},
	});
	const second = createStore("", {
		...cfg,
		ensureSession: () => {
			secondCalls++;
			return gate.promise;
		},
	});
	const response = first.http(address);
	try {
		await Promise.resolve();
		assert.equal(firstCalls, 1);
		assert.equal(secondCalls, 0);
	} finally {
		localStorage.setItem(
			"pronto-token",
			JSON.stringify({ token: "t", user: { id: "guest", guest: true } }),
		);
		gate.resolve();
		await response;
		await first.close();
		await second.close();
	}
});

test("document adoption belongs to the document in which the store was created", async () => {
	(globalThis as any).document = documentWithSeed("first");
	const first = createStore("", cfg);
	(globalThis as any).document = documentWithSeed("second");
	const second = createStore("", cfg);
	try {
		assert.equal((await read(first))[0].value, "first");
		assert.equal((await read(second))[0].value, "second");
	} finally {
		await first.close();
		await second.close();
	}
});

test("a late read and seed delivery after close cannot populate a replacement store", async () => {
	const gate = Promise.withResolvers<Response>();
	const first = createStore("", cfg, { request: () => gate.promise });
	const pending = read(first);
	await Promise.resolve();
	await first.close();
	const second = createStore("", cfg);
	seed(second, "second");
	try {
		seed(first, "late-seed");
		gate.resolve(Response.json([{ id: "one", value: "late-response" }]));
		await pending;
		assert.equal((await read(second))[0].value, "second");
	} finally {
		await second.close();
	}
});

test("closing a store only releases its own requests waiting for reload", async () => {
	let reloaded = false, settled = false;
	Object.defineProperty(globalThis, "location", {
		configurable: true,
		value: {
			href: at,
			reload() {
				reloaded = true;
			},
		},
	});
	globalThis.fetch = async () =>
		Response.json({ error: "invalid token" }, { status: 401 });
	const first = createStore("", cfg), second = createStore("", cfg);
	const pending = first.http(address).then(() => {
		settled = true;
	});
	try {
		await until(() => reloaded, "first request waits for page reload");
		await second.close();
		assert.equal(settled, false);
	} finally {
		await first.close();
		await pending;
	}
});

test("the shared HTTP transport cannot consume a store's seed", async () => {
	const store = createStore("", cfg);
	seed(store, "owned");
	try {
		assert.equal((await (await http(address)).json())[0].value, "network");
		assert.equal((await (await store.http(address)).json())[0].value, "owned");
	} finally {
		await store.close();
	}
});

test("seed consumption retires the page read even if navigation wins the next microtask", async () => {
	const store = createStore("", cfg), next = `${at}/next`;
	seed(store, "first");
	store.seedReads(
		new Map([[address, JSON.stringify([{ id: "one", value: "next" }])]]),
		{ at: next },
	);
	try {
		const pending = store.http(address);
		Object.defineProperty(globalThis, "location", {
			configurable: true,
			value: new URL(next),
		});
		assert.equal((await (await pending).json())[0].value, "first");
		assert.equal((await read(store))[0].value, "next");
	} finally {
		await store.close();
	}
});

test("a disposed store's late unauthorized response cannot reload its replacement", async () => {
	const gate = Promise.withResolvers<Response>();
	let reloads = 0;
	Object.defineProperty(globalThis, "location", {
		configurable: true,
		value: {
			href: at,
			reload() {
				reloads++;
			},
		},
	});
	globalThis.fetch = () => gate.promise;
	const first = createStore("", cfg);
	const pending = first.http(address);
	await first.close();
	const second = createStore("", cfg);
	seed(second, "second");
	try {
		gate.resolve(Response.json({ error: "invalid token" }, { status: 401 }));
		await assert.rejects(() => pending, { name: "AbortError" });
		assert.equal(reloads, 0);
		assert.equal((await read(second))[0].value, "second");
	} finally {
		await second.close();
	}
});

test("a disposed store cannot reload after a delayed unauthorized response body", async () => {
	const started = Promise.withResolvers<void>(),
		body = Promise.withResolvers<string>();
	let reloads = 0;
	Object.defineProperty(globalThis, "location", {
		configurable: true,
		value: {
			href: at,
			reload() {
				reloads++;
			},
		},
	});
	const response = Response.json({ error: "invalid token" }, { status: 401 });
	response.clone = () => {
		started.resolve();
		return { text: () => body.promise, json: async () => JSON.parse(await body.promise) } as Response;
	};
	globalThis.fetch = async () => response;
	const store = createStore("", cfg);
	const pending = store.http(address);
	await started.promise;
	await store.close();
	body.resolve('{"error":"invalid token"}');
	await assert.rejects(() => pending, { name: "AbortError" });
	assert.equal(reloads, 0);
});

test("a remote write retires an initial document seed before its first read", async () => {
	(globalThis as any).document = documentWithSeed("old-document");
	const store = createStore("", cfg);
	try {
		await store.patch("team", [{ key: "one", changes: { value: "changed" } }]);
		assert.equal((await read(store))[0].value, "network");
	} finally {
		await store.close();
	}
});

test("an unread document cannot be adopted under a later page address", async () => {
	(globalThis as any).document = documentWithSeed("old-page");
	const store = createStore("", cfg);
	try {
		Object.defineProperty(globalThis, "location", {
			configurable: true,
			value: new URL(`${at}/next`),
		});
		assert.equal((await read(store))[0].value, "network");
	} finally {
		await store.close();
	}
});
