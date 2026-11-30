import "@test/harness";
import { parseHTML } from "linkedom";
import { createStore, readKey } from "../interpreter/data-sync.js";
import { recordReads } from "../server/render.ts";
import { FIXTURE_CARRIERS } from "../interpreter/fixture-types.js";
import { withBrowser } from "../interpreter/smoke-browser.js";

export const browserEvents = [
	"prefetch",
	"navigate",
	"local",
	"remote",
	"identity",
	"dispose",
	"flush",
] as const;
export const recorderEvents = [
	"stop-old",
	"start-new",
	"query-done",
	"http-done",
	"stop-new",
] as const;
export type History = { kind: "browser" | "recorder"; events: string[] };
export class HandoffViolation extends Error {}
function equal(actual: unknown, expected: unknown, property: string) {
	if (JSON.stringify(actual) !== JSON.stringify(expected)) {
		throw new HandoffViolation(
			`${property}: ${JSON.stringify({ actual, expected })}`,
		);
	}
}

export async function replayRecorder(events: string[], recorder = recordReads) {
	const door = "https://handoff.invalid",
		gate = Promise.withResolvers<Response>();
	const reads = recorder(door, () => gate.promise, (url) => readKey(url));
	reads.start();
	const capture = reads.capture(`${door}/crud/query?select=*`)!;
	const http = reads.fetch(`${door}/crud/http?select=*`);
	let oldOpen = true;
	const expected = new Map<string, string>();
	const observed: unknown[] = [];
	for (const event of events) {
		if (event === "query-done") {
			capture([{ id: "old-query" }]);
			if (oldOpen) expected.set("/crud/query?select=*", '[{"id":"old-query"}]');
		} else if (event === "http-done") {
			gate.resolve(Response.json([{ id: "old-http" }]));
			await http;
			if (oldOpen) expected.set("/crud/http?select=*", '[{"id":"old-http"}]');
		} else if (event === "stop-old") {
			const rows = [...await reads.stop()].sort();
			equal(
				rows,
				[...expected].sort(),
				"capture belongs to its starting render",
			);
			observed.push(rows);
			oldOpen = false;
		} else if (event === "start-new") {
			reads.start();
			reads.capture(`${door}/crud/current?select=*`)?.([{ id: "current" }]);
		} else if (event === "stop-new") {
			const rows = [...await reads.stop()];
			equal(
				rows,
				[["/crud/current?select=*", '[{"id":"current"}]']],
				"late completion cannot enter a newer render",
			);
			observed.push(rows);
		} else throw new Error(`unknown recorder event: ${event}`);
	}
	await http;
	return observed;
}

export async function replayBrowser(
	events: string[],
	factory = createStore,
	interleaved = false,
) {
	return await withBrowser(
		{ fetch: undefined },
		() => browserHistory(events, factory, interleaved),
	);
}

async function browserHistory(
	events: string[],
	factory: typeof createStore,
	interleaved: boolean,
) {
	const ambient = ["document", "location", "fetch"].map((name) =>
		[name, Object.getOwnPropertyDescriptor(globalThis, name)] as const
	);
	const previousToken = localStorage.getItem("pronto-token");
	const global = globalThis as unknown as Record<string, any>;
	const pages = ["https://handoff.invalid/a", "https://handoff.invalid/b"];
	const address = "/crud/team?select=*&id=eq.one";
	const scheduled: (() => void)[] = [];
	const fields = [{ name: "id", type: "string" }, {
		name: "value",
		type: "string",
	}];
	let backing: ReturnType<typeof createStore> | undefined,
		store: ReturnType<typeof createStore> | undefined,
		companion: ReturnType<typeof createStore> | undefined;
	let stopLocal = () => {}, stopRemote = () => {};
	try {
		global.document =
			parseHTML("<!doctype html><html><body></body></html>").document;
		global.location = new URL(pages[0]);
		const session = (id: number) =>
			localStorage.setItem(
				"pronto-token",
				JSON.stringify({
					token: `t${id}`,
					user: { id: `g${id}`, guest: true },
				}),
			);
		session(1);
		let requests = 0;
		global.fetch = () => {
			requests++;
			return Promise.resolve(Response.json([{ id: "one", value: "network" }]));
		};
		backing = factory("", {
			carriers: FIXTURE_CARRIERS,
			local: { signal: "tab" },
			schema: { signal: { durability: "tab", fields } },
		});
		await backing.add("signal", [{ id: "one", value: "initial" }]);
		const signal = global.__mechaClient.collections.signal;
		store = factory("", {
			carriers: FIXTURE_CARRIERS,
			mintedGuest: true,
			tables: ["signal"],
			local: { cursor: "tab" },
			schema: {
				signal: { durability: "live", fields },
				team: { durability: "server", fields },
			},
		}, {
			schedule(fn: () => void) {
				scheduled.push(fn);
				return () => {};
			},
		});
		global.__mechaClient.collections.signal = signal;
		let disposed = false, localWrites = 0, remoteWrites = 0;
		stopLocal = store.subscribe(
			"cursor",
			() => equal(disposed, false, "disposed subscription never wakes"),
		);
		stopRemote = store.subscribe("signal", () => {});
		await store.query("signal");
		store.flushNotifications();
		scheduled.length = 0;
		const seeds = new Map([[pages[0], "a"]]);
		const seed = (page: string, value: string) =>
			store!.seedReads(
				new Map([[address, JSON.stringify([{ id: "one", value }])]]),
				{ at: page },
			);
		seed(pages[0], "a");
		if (interleaved) {
			companion = factory("", {
				carriers: FIXTURE_CARRIERS,
				mintedGuest: true,
				schema: { team: { durability: "server", fields } },
			});
			for (const [i, at] of pages.entries()) {
				companion.seedReads(
					new Map([[
						address,
						JSON.stringify([{ id: "one", value: `companion-${i}` }]),
					]]),
					{ at },
				);
			}
		}
		let page = 0, identity = 1;
		for (const event of events) {
			if (event === "prefetch") {
				seed(pages[1], "b");
				if (identity === 1) seeds.set(pages[1], "b");
			} else if (event === "navigate") {
				page = 1 - page;
				global.location = new URL(pages[page]);
			} else if (event === "identity") {
				session(++identity);
				seeds.clear();
			} else if (event === "local") {
				await store.write("cursor", [{
					key: "one",
					row: { id: "one", value: String(++localWrites) },
				}]);
			} else if (event === "remote") {
				await backing.write("signal", [{
					key: "one",
					row: { id: "one", value: String(++remoteWrites) },
				}]);
				seeds.clear();
			} else if (event === "dispose") {
				stopLocal();
				disposed = true;
				await companion?.close();
				companion = undefined;
			} else if (event === "flush") {
				// Cancellation cannot retract a callback already handed to the event loop.
				for (const wake of scheduled.splice(0)) wake();
			} else throw new Error(`unknown browser event: ${event}`);
		}
		store.flushNotifications();
		const expected = seeds.get(pages[page]) ?? "network";
		const rows = await store.query("team", null, {
			filter: "id=eq.one",
			current: true,
		});
		equal(
			rows.map((row: any) => row.value),
			[expected],
			"seed page, reader and invalidation scope",
		);
		equal(
			requests,
			expected === "network" ? 1 : 0,
			"local changes preserve seeds; stale seeds use the network",
		);
		if (companion) {
			const own = await companion.query("team", null, {
				filter: "id=eq.one",
				current: true,
			});
			equal(own.map((row: any) => row.value), [
				identity === 1 ? `companion-${page}` : "network",
			], "one store cannot consume or retire another store's seeds");
		}
		return { value: expected, requests };
	} finally {
		stopLocal();
		stopRemote();
		await store?.close();
		await companion?.close();
		await backing?.close();
		for (const [name, descriptor] of ambient) {
			if (descriptor) Object.defineProperty(globalThis, name, descriptor);
			else delete global[name];
		}
		if (previousToken === null) localStorage.removeItem("pronto-token");
		else localStorage.setItem("pronto-token", previousToken);
	}
}
