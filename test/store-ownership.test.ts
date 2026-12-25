import assert from "node:assert/strict";
import "@test/harness";
import { parseHTML } from "linkedom";
import { createStore, http } from "../interpreter/data-sync.js";
import { FIXTURE_CARRIERS } from "../interpreter/fixture-types.js";
import { until, withBrowser } from "../interpreter/smoke-browser.js";

function mockElectricShape(
	input: RequestInfo | URL,
	init: RequestInit | undefined,
	{ schema, rows, keyOf }: {
		schema: Record<string, Record<string, { type: string }>>;
		rows: Record<string, Array<Record<string, string>>>;
		keyOf?: Record<string, string>;
	},
): Promise<Response> | Response {
	const url = new URL(String(input), at);
	const p = url.searchParams;
	const table = p.get("table") ?? "";
	const headers = {
		"electric-offset": "0_0",
		"electric-handle": `h-${table}`,
		"electric-schema": JSON.stringify(schema[table] ?? {}),
		"electric-cursor": "1",
	};
	const pk = keyOf?.[table] ?? "id";
	const toMsg = (row: Record<string, string>) => ({
		key: `"${table}"/"${row[pk]}"`,
		value: row,
		headers: { operation: "insert", relation: ["public", table] },
	});
	const upToDate = { headers: { control: "up-to-date", global_last_seen_lsn: "0" } };
	if (p.has("subset__where")) {
		return Response.json({
			metadata: { xmin: "1", xmax: "1", xip_list: [], snapshot_mark: 1, database_lsn: "0" },
			data: (rows[table] ?? []).map(toMsg),
		}, { headers });
	}
	if (p.get("live") === "true") {
		return new Promise((_resolve, reject) => {
			if (init?.signal?.aborted) reject(new DOMException("aborted", "AbortError"));
			else init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
		});
	}
	if (p.get("log") === "changes_only" || p.get("offset") === "now") {
		return Response.json([upToDate], { headers });
	}
	return Response.json([...(rows[table] ?? []).map(toMsg), upToDate], { headers });
}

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
				const initialSession = { token: "t", user: { id: "guest", guest: true } };
				localStorage.setItem("pronto-token", JSON.stringify(initialSession));
				await withBrowser({
					fetch: async () => Response.json([{ id: "one", value: "network" }]),
					storage: { "pronto-token": initialSession },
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

test("visitor mode reads public without minting, defers private reads/subscriptions, and lazily mints on first remote write", async () => {
	localStorage.removeItem("pronto-token");
	const requests: Array<{ path: string; method: string; auth: string | null }> = [];
	let mintCalls = 0;
	const noteRows = [{ id: "n1", owner: "g1", title: "created", txid: "1" }];
	await withBrowser({
		fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = new URL(String(input), at);
			const method = init?.method ?? "GET";
			const auth = new Headers(init?.headers).get("authorization");
			requests.push({ path: url.pathname, method, auth });
			if (url.pathname === "/crud/board") return Response.json([{ id: "b1", title: "Public" }]);
			if (url.pathname === "/crud/note") {
				if (method === "POST") return Response.json(noteRows, { status: 201, headers: { "x-txid": "1" } });
				return Response.json(auth ? noteRows : [], { status: auth ? 200 : 401 });
			}
			return Response.json([]);
		},
	}, async (createScopedStore: typeof createStore) => {
		let subscriptionWakes = 0;
		const store = createScopedStore("", {
			carriers: FIXTURE_CARRIERS,
			local: { draft: "tab" },
			access: { board: { scope: "public" }, note: { scope: "private", owner: "owner" } },
			schema: {
				board: { durability: "server", fields: [{ name: "id", type: "string", pk: true }, { name: "title", type: "string" }] },
				note: { durability: "server", fields: [{ name: "id", type: "string", pk: true }, { name: "owner", type: "string" }, { name: "title", type: "string" }] },
				draft: { durability: "tab", fields: [{ name: "id", type: "string", pk: true }, { name: "text", type: "string" }] },
			},
			ensureWriteSession: async () => {
				mintCalls++;
				localStorage.setItem("pronto-token", JSON.stringify({ token: "tok-g1", user: { id: "g1", guest: true } }));
			},
		});
		try {
			const boards = await store.query("board", null, { current: true });
			assert.deepEqual(boards, [{ id: "b1", title: "Public" }]);
			assert.equal(requests.find((r) => r.path === "/crud/board")?.auth, null);

			const emptyPrivate = await store.query("note", null, {});
			assert.deepEqual(emptyPrivate, []);
			assert.equal(requests.some((r) => r.path === "/crud/note"), false);
			assert.equal(mintCalls, 0);

			const stop = store.subscribe("note", () => { subscriptionWakes++; }, {});
			assert.equal(mintCalls, 0);

			// Local writes never mint a guest session.
			await store.add("draft", [{ id: "d1", text: "local" }]);
			assert.equal(mintCalls, 0);

			// First remote write lazily mints once, sends Bearer token, and wakes deferred private subscriptions.
			await store.add("note", [{ id: "n1", title: "created" }]);
			assert.equal(mintCalls, 1);
			const notePost = requests.find((r) => r.path === "/crud/note" && r.method === "POST");
			assert.equal(notePost?.auth, "Bearer tok-g1");
			await until(() => subscriptionWakes > 0);
			stop();
		} finally {
			await store.close();
		}
	});
});

test("first remote write waits for ensureWriteSession and any consent/attribution flush before sending the write", async () => {
	localStorage.removeItem("pronto-token");
	const timeline: string[] = [];
	const noteRows = [{ id: "n2", owner: "g2", title: "ordered", txid: "1" }];
	await withBrowser({
		fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = new URL(String(input), at);
			const method = init?.method ?? "GET";
			if (url.pathname === "/crud/note" && method === "POST") {
				timeline.push("POST /crud/note");
				return Response.json(noteRows, { status: 201, headers: { "x-txid": "1" } });
			}
			if (url.pathname === "/crud/rpc/record_consent") {
				await Promise.resolve();
				timeline.push("POST /crud/rpc/record_consent");
				return Response.json({});
			}
			return Response.json([]);
		},
	}, async (createScopedStore: typeof createStore) => {
		const store = createScopedStore("", {
			carriers: FIXTURE_CARRIERS,
			local: {},
			access: { note: { scope: "private", owner: "owner" } },
			schema: {
				note: { durability: "server", fields: [{ name: "id", type: "string", pk: true }, { name: "owner", type: "string" }, { name: "title", type: "string" }] },
			},
			ensureWriteSession: async () => {
				localStorage.setItem("pronto-token", JSON.stringify({ token: "tok-g2", user: { id: "g2", guest: true } }));
				timeline.push("mint");
				await store.http("/crud/rpc/record_consent", { method: "POST", body: "{}" });
			},
		});
		try {
			await store.add("note", [{ id: "n2", title: "ordered" }]);
			assert.deepEqual(timeline, ["mint", "POST /crud/rpc/record_consent", "POST /crud/note"]);
		} finally {
			await store.close();
		}
	});
});

test("visitor 401 does not trigger location.reload()", async () => {
	localStorage.removeItem("pronto-token");
	let reloads = 0;
	await withBrowser({
		fetch: async () => Response.json({ message: "Unauthorized" }, { status: 401 }),
	}, async (createScopedStore: typeof createStore) => {
		Object.defineProperty(globalThis, "location", {
			configurable: true,
			value: {
				href: at,
				origin: at,
				pathname: "/",
				reload() {
					reloads++;
				},
			},
		});
		const store = createScopedStore("", {
			carriers: FIXTURE_CARRIERS,
			local: {},
			mintedGuest: true,
			access: { board: { scope: "public" } },
			schema: {
				board: { durability: "server", fields: [{ name: "id", type: "string", pk: true }, { name: "title", type: "string" }] },
			},
			ensureWriteSession: async () => {},
		});
		try {
			await assert.rejects(() => store.http("/crud/board"), /401 GET \/crud\/board/);
			assert.equal(reloads, 0);
		} finally {
			await store.close();
		}
	});
});

test("public subscribe defers private reads deps until sessionAvailable()", async () => {
	localStorage.removeItem("pronto-token");
	const paths: string[] = [];
	let shapeAuthCalls = 0;
	const shapeConfig = {
		schema: {
			board: { id: { type: "text" } },
			note: { id: { type: "text" }, owner: { type: "text" } },
		},
		rows: { board: [{ id: "b1" }], note: [{ id: "n1", owner: "g" }] },
	};
	await withBrowser({
		fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = new URL(String(input), at);
			paths.push(url.pathname);
			if (url.pathname === "/auth/shape") {
				if (!new Headers(init?.headers).get("authorization")) shapeAuthCalls++;
				return Response.json({ token: "shape-tok", where: "true", expires_in: 900 });
			}
			if (url.pathname === "/crud/board") return Response.json([{ id: "b1" }]);
			if (url.pathname === "/electric/v1/shape") return await mockElectricShape(input, init, shapeConfig);
			return Response.json([]);
		},
	}, async (createScopedStore: typeof createStore) => {
		let wakes = 0;
		const store = createScopedStore("", {
			carriers: FIXTURE_CARRIERS,
			local: {},
			tables: ["board", "note"],
			read: { board: "lazy", note: "lazy" },
			access: { board: { scope: "public" }, note: { scope: "private", owner: "owner" } },
			schema: {
				board: { fields: [{ name: "id", type: "string", pk: true }] },
				note: { fields: [{ name: "id", type: "string", pk: true }, { name: "owner", type: "string" }] },
			},
			ensureWriteSession: async () => {},
		});
		try {
			const stop = store.subscribe("board", () => { wakes++; }, { reads: ["note"] });
			await until(() => paths.includes("/electric/v1/shape"), "public shape subscribes without waiting");
			assert.equal(shapeAuthCalls, 0);
			assert.equal(paths.includes("/auth/shape"), false);

			localStorage.setItem("pronto-token", JSON.stringify({ token: "tok-g", user: { id: "g", guest: true } }));
			store.sessionAvailable();
			await until(() => paths.includes("/auth/shape"), "private dep activates after sessionAvailable");
			assert.equal(shapeAuthCalls, 0);
			await until(() => wakes > 0, "private dep wakes public subscription after session opens");
			stop();
		} finally {
			await store.close();
		}
	});
});

test("an eager public sibling cannot publish while the screen's lazy subset is in flight", async () => {
	const subset = Promise.withResolvers<void>();
	const requested = Promise.withResolvers<void>();
	const shape = {
		schema: { board: { id: { type: "text" } }, note: { id: { type: "text" } } },
		rows: { board: [{ id: "b" }], note: [{ id: "n" }] },
	};
	await withBrowser({
		fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = new URL(String(input), at);
			if (url.searchParams.has("subset__where")) {
				requested.resolve();
				await subset.promise;
			}
			return await mockElectricShape(input, init, shape);
		},
	}, async (createScopedStore: typeof createStore) => {
		const fields = [{ name: "id", type: "string", pk: true }];
		const store = createScopedStore("", {
			carriers: FIXTURE_CARRIERS, tables: ["board", "note"], read: { note: "lazy" },
			schema: { board: { durability: "live", fields }, note: { durability: "live", fields } },
			access: { board: { scope: "public" }, note: { scope: "public" } },
			onPublicChange() {},
		});
		const board = store.subscribe("board", () => {});
		const note = store.subscribe("note", () => {}, { filter: "id=eq.n" });
		try {
			await requested.promise;
			await store.query("board", null, { current: true });
			assert.equal(store.publicCheckpoint(), undefined);
			subset.resolve();
			const checkpoint = () => store.publicCheckpoint() as Record<string, { rows: { id: string }[]; receipts: unknown[] }> | undefined;
			await until(() => !!checkpoint()?.note?.receipts.length, "public query coverage committed");
			assert.equal(checkpoint()?.board.rows[0].id, "b");
		} finally {
			subset.resolve();
			note();
			board();
			await store.close();
		}
	});
});

// A signed-in reader's lazy rows were kept for nobody: a visit held public
// rows only, so a signed-in route never reopened offline. Kept under a subject
// they reopen with no request, and with no subject they still stay out.
// Electric's client remembers a shape across tests by its handle, which the
// mock names after the table, so each visit reads tables of its own.
const privateVisit = (pub: string, own: string) => ({
	carriers: FIXTURE_CARRIERS, tables: [pub, own], read: { [own]: "lazy" },
	auth: { required: true, service: "/auth" },
	schema: Object.fromEntries([pub, own].map((t) => [t, { durability: "live", fields: [{ name: "id", type: "string", pk: true }, { name: "owner", type: "string" }] }])),
	access: { [pub]: { scope: "public" }, [own]: { scope: "private", owner: "owner" } },
});
async function keptVisit(checkpointPrivate: boolean, pub: string, own: string, arrives = false) {
	const shape: { schema: Record<string, Record<string, { type: string }>>; rows: Record<string, Record<string, string>[]> } = {
		schema: { [pub]: { id: { type: "text" } }, [own]: { id: { type: "text" }, owner: { type: "text" } } },
		rows: { [pub]: [{ id: "b" }], [own]: [{ id: "n", owner: "a" }] },
	};
	type Kept = Record<string, { rows: { id: string }[]; receipts: unknown[] }>;
	let kept: Kept | undefined;
	await withBrowser({
		fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
			if (new URL(String(input), at).pathname === "/auth/shape") return Response.json({ token: "shape-tok", where: "true", expires_in: 900 });
			return await mockElectricShape(input, init, shape);
		},
	}, async (createScopedStore: typeof createStore) => {
		let subject = !arrives;
		const store = createScopedStore("", { ...privateVisit(pub, own), onPublicChange() {}, checkpointPrivate: () => checkpointPrivate && subject });
		const stops = [store.subscribe(pub, () => {})];
		try {
			await store.query(pub, null, { current: true });
			subject = true;
			stops.push(store.subscribe(own, () => {}, { filter: "id=eq.n" }));
			await store.query(own, null, { filter: "id=eq.n", current: true });
			await until(() => !!(kept = store.publicCheckpoint() as Kept | undefined)?.[pub] && (!checkpointPrivate || !!kept?.[own]?.receipts.length), "visit kept");
		} finally {
			for (const stop of stops) stop();
			await store.close();
		}
	});
	return kept!;
}

test("a subject's lazy subset is kept in its visit and reopens with no request", async () => {
	localStorage.setItem("pronto-token", JSON.stringify({ token: "tok-a", user: { id: "a" } }));
	try {
		const kept = await keptVisit(true, "notice", "memo");
		assert.equal(kept.memo.rows[0].id, "n");
		const requests: string[] = [];
		await withBrowser({
			fetch: async (input: RequestInfo | URL) => {
				requests.push(new URL(String(input), at).pathname);
				throw new TypeError("offline");
			},
		}, async (createScopedStore: typeof createStore) => {
			const store = createScopedStore("", { ...privateVisit("notice", "memo"), publicCheckpoint: kept, checkpointPrivate: () => true });
			try {
				const stop = store.subscribe("memo", () => {}, { filter: "id=eq.n" });
				assert.deepEqual((await store.query("memo", null, { filter: "id=eq.n" })).map((row: { id: string }) => row.id), ["n"]);
				stop();
				assert.deepEqual(requests, []);
			} finally {
				await store.close();
			}
		});
	} finally {
		localStorage.removeItem("pronto-token");
	}
});

// A guest minted or adopted after the store was made kept nothing of its
// own: whether a visit holds private rows was decided once, at the store.
test("a subject that arrives after the store is made keeps its lazy subset", async () => {
	localStorage.setItem("pronto-token", JSON.stringify({ token: "tok-a", user: { id: "a" } }));
	try {
		assert.equal((await keptVisit(true, "gazette", "journal", true)).journal.rows[0].id, "n");
	} finally {
		localStorage.removeItem("pronto-token");
	}
});

test("a visit kept with no subject holds no private subset", async () => {
	localStorage.setItem("pronto-token", JSON.stringify({ token: "tok-a", user: { id: "a" } }));
	try {
		assert.equal((await keptVisit(false, "bulletin", "diary")).diary, undefined);
	} finally {
		localStorage.removeItem("pronto-token");
	}
});

test("a restored public view with a saved guest token defers private ownership reads", async () => {
	const requests: string[] = [];
	await withBrowser({
		fetch: async (input: RequestInfo | URL) => {
			requests.push(new URL(String(input), at).pathname);
			throw new TypeError("offline");
		},
	}, async (createScopedStore: typeof createStore) => {
		const store = createScopedStore("", {
			carriers: FIXTURE_CARRIERS,
			tables: ["board", "me"],
			access: { board: { scope: "public" }, me: { scope: "private", owner: "id" } },
			read: { me: "lazy" },
			schema: {
				board: { durability: "live", fields: [{ name: "id", type: "string", pk: true }] },
				me: { durability: "live", fields: [{ name: "id", type: "string", pk: true }] },
			},
			publicCheckpoint: { board: { rows: [{ id: "b" }], receipts: [], generation: 0 } },
			ensureWriteSession: async () => {},
		});
		try {
			const stop = store.subscribe("board", () => {}, { reads: ["me"] });
			const stopOwner = store.subscribe("me", () => {}, { filter: "id=eq.g" });
			store.sessionAvailable();
			assert.deepEqual(await store.query("me", null, { filter: "id=eq.g" }), []);
			assert.deepEqual((await store.query("board")).map((row: { id: string }) => row.id), ["b"]);
			stopOwner();
			stop();
			assert.deepEqual(requests, []);
		} finally {
			await store.close();
		}
	});
});

test("concurrent remote writes in visitor mode invoke ensureWriteSession once", async () => {
	localStorage.removeItem("pronto-token");
	let mintCalls = 0;
	const authHeaders: Array<string | null> = [];
	await withBrowser({
		fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = new URL(String(input), at);
			if (url.pathname === "/crud/note" && init?.method === "POST") {
				authHeaders.push(new Headers(init.headers).get("authorization"));
				const rows = JSON.parse(String(init.body ?? "[]"));
				return Response.json(
					rows.map((r: Record<string, unknown>) => ({ ...r, owner: "g1", txid: "1" })),
					{ status: 201, headers: { "x-txid": "1" } },
				);
			}
			return Response.json([]);
		},
	}, async (createScopedStore: typeof createStore) => {
		const store = createScopedStore("", {
			carriers: FIXTURE_CARRIERS,
			local: {},
			access: { note: { scope: "private", owner: "owner" } },
			schema: {
				note: { durability: "server", fields: [{ name: "id", type: "string", pk: true }, { name: "owner", type: "string" }, { name: "title", type: "string" }] },
			},
			ensureWriteSession: async () => {
				mintCalls++;
				await new Promise((r) => setTimeout(r, 10));
				localStorage.setItem("pronto-token", JSON.stringify({ token: "tok-shared", user: { id: "g1", guest: true } }));
			},
		});
		try {
			await Promise.all([
				store.add("note", [{ id: "n1", title: "first" }]),
				store.add("note", [{ id: "n2", title: "second" }]),
			]);
			assert.equal(mintCalls, 1);
			assert.deepEqual(authHeaders, ["Bearer tok-shared", "Bearer tok-shared"]);
		} finally {
			await store.close();
		}
	});
});

test("visitor mode reads a public fold sink without calling /auth/shape or minting", async () => {
	localStorage.removeItem("pronto-token");
	const paths: string[] = [];
	let mintCalls = 0;
	const shapeConfig = {
		schema: {
			deck_stats: { deck_id: { type: "text" }, favorite_count: { type: "int4" }, counted_txid: { type: "int8" } },
			favorite: { id: { type: "text" }, user_id: { type: "text" }, deck_id: { type: "text" }, deleted_at: { type: "text" }, others_at_write: { type: "int4" }, txid: { type: "int8" } },
			favorite_count: { id: { type: "text" }, user_id: { type: "text" }, deck_id: { type: "text" }, mine_counted: { type: "int4" }, total_at_read: { type: "int4" }, as_of_txid: { type: "int8" } },
		},
		rows: {
			deck_stats: [{ deck_id: "d1", favorite_count: "3", counted_txid: "1" }],
			favorite: [],
			favorite_count: [],
		},
		keyOf: { deck_stats: "deck_id" },
	};
	await withBrowser({
		fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = new URL(String(input), at);
			paths.push(url.pathname);
			if (url.pathname === "/crud/deck_stats") return Response.json([{ deck_id: "d1", favorite_count: 3, counted_txid: "1" }]);
			if (url.pathname === "/electric/v1/shape") return await mockElectricShape(input, init, shapeConfig);
			return Response.json([]);
		},
	}, async (createScopedStore: typeof createStore) => {
		const store = createScopedStore("", {
			carriers: FIXTURE_CARRIERS,
			local: {},
			tables: ["deck_stats", "favorite", "favorite_count"],
			keys: { deck_stats: "deck_id" },
			access: {
				deck_stats: { scope: "public" },
				favorite: { scope: "private", owner: "user_id" },
				favorite_count: { scope: "private", owner: "user_id" },
			},
			schema: {
				deck_stats: { fields: [{ name: "deck_id", type: "string", pk: true }, { name: "favorite_count", type: "int32" }, { name: "counted_txid", type: "int64" }] },
				favorite: { fields: [{ name: "id", type: "string", pk: true }, { name: "user_id", type: "string" }, { name: "deck_id", type: "string" }, { name: "deleted_at", type: "string" }, { name: "others_at_write", type: "int32" }, { name: "txid", type: "int64" }] },
				favorite_count: { fields: [{ name: "id", type: "string", pk: true }, { name: "user_id", type: "string" }, { name: "deck_id", type: "string" }, { name: "mine_counted", type: "int32" }, { name: "total_at_read", type: "int32" }, { name: "as_of_txid", type: "int64" }] },
			},
			pipelines: [{
				to: "deck_stats",
				from: "favorite",
				key: "deck_id",
				fold: {
					projects: "favorite_count",
					watermark: "counted_txid",
					dedupe: ["user_id", "deck_id"],
					retracted: "deleted_at",
					pair: { table: "favorite_count", counted: "mine_counted", total: "total_at_read", asOf: "as_of_txid" },
					evidence: { column: "others_at_write", worth: "(deleted_at IS NULL)::int" },
				},
			}],
			ensureWriteSession: async () => { mintCalls++; },
		});
		try {
			const rows = await store.query("deck_stats", null, { current: true });
			assert.equal(rows.length, 1);
			assert.equal(rows[0].favorite_count, 3);
			assert.equal(mintCalls, 0);
			assert.equal(paths.includes("/auth/shape"), false);
		} finally {
			await store.close();
		}
	});
});
