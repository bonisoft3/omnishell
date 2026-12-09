import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
	createRenderer,
	type RenderTrace,
	renderWithReads,
} from "../server/render.ts";
import { renderQueue } from "../server/render-queue.ts";
import { withSignal } from "../interpreter/abort.js";

const gate = () => Promise.withResolvers<void>();
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const request = (id: string, signal?: AbortSignal) =>
	new Request(`https://example.test/${id}`, { signal });
const never = new Promise<void>(() => {});
function setup(
	render: Parameters<typeof createRenderer>[0]["render"],
	deadlineMs = 1000,
	concurrency = 1,
) {
	const events: RenderTrace[] = [];
	const renderer = createRenderer({
		origin: "https://example.test",
		capacity: 4,
		queue: 4,
		concurrency,
		deadlineMs,
		trace: (event) => events.push(event),
		store: { query: async () => [], subscribe: () => () => {} },
		route: (path) => ({
			route: { screen: "test", path, ssr: "ssr" },
			params: { id: path.slice(1) },
		}),
		render,
	});
	return { renderer, events };
}

Deno.test("queued cancellation removes only its entry and does not consume an active slot", async () => {
	const queue = renderQueue(2);
	const held = gate();
	const first = queue(() => held.promise);
	const abort = new AbortController();
	let ran = false;
	const cancelled = queue(async () => {
		ran = true;
	}, abort.signal);
	const rejected = assertRejects(() => cancelled);
	abort.abort();
	await rejected;
	const next = queue(async () => "next");
	held.resolve();
	await first;
	assertEquals(await next, "next");
	assertEquals(ran, false);
});

Deno.test("deadline unwinds active work before admitting the next job and never caches partial output", async () => {
	let active = 0, peak = 0;
	const entered = gate();
	const { renderer, events } = setup(
		async (found, _store, _base, _stream, signal) => {
			peak = Math.max(peak, ++active);
			try {
				if (found.params.id === "slow") {
					entered.resolve();
					await withSignal(never, signal);
				}
				return { html: "complete", gone: false };
			} finally {
				active--;
			}
		},
		40,
	);
	const slow = renderer.handle(request("slow"));
	await entered.promise;
	assertEquals((await slow).status, 504);
	const fast = renderer.handle(request("fast"));
	assertEquals(await (await fast).text(), "complete");
	assertEquals(peak, 1);
	assertEquals(active, 0);
	assertEquals(renderer.held, 1);
	assertEquals(events.filter((e) => e.event === "timed-out").length, 1);
});

Deno.test("one disconnected reader leaves its coalesced follower alive", async () => {
	const entered = gate(), finish = gate();
	let renders = 0;
	const { renderer } = setup(async (_found, _store, _base, _stream, signal) => {
		renders++;
		entered.resolve();
		await withSignal(finish.promise, signal);
		return { html: "shared", gone: false };
	});
	const abort = new AbortController();
	const leader = renderer.handle(request("same", abort.signal));
	await entered.promise;
	const follower = renderer.handle(request("same"));
	const rejected = assertRejects(() => leader);
	abort.abort();
	await rejected;
	finish.resolve();
	assertEquals(await (await follower).text(), "shared");
	assertEquals(renders, 1);
});

Deno.test("last reader disconnect cancels work and an old finalizer cannot delete its replacement", async () => {
	const entered = gate(), secondEntered = gate(), finish = gate();
	let runs = 0;
	const { renderer, events } = setup(
		async (_found, _store, _base, _stream, signal) => {
			if (++runs === 1) {
				entered.resolve();
				await withSignal(never, signal);
			}
			secondEntered.resolve();
			await withSignal(finish.promise, signal);
			return { html: "replacement", gone: false };
		},
	);
	const abort = new AbortController();
	const first = renderer.handle(request("same", abort.signal));
	await entered.promise;
	const rejected = assertRejects(() => first);
	abort.abort();
	const replacement = renderer.handle(request("same"));
	await rejected;
	await secondEntered.promise;
	const follower = renderer.handle(request("same"));
	finish.resolve();
	assertEquals(await (await replacement).text(), "replacement");
	assertEquals(await (await follower).text(), "replacement");
	assertEquals(runs, 2);
	assertEquals(events.filter((e) => e.event === "cancelled").length, 1);
});

Deno.test("stream body cancellation preserves a buffered follower", async () => {
	const finish = gate();
	const { renderer } = setup(async (_found, _store, _base, stream, signal) => {
		stream.onHead({ status: 200, gone: false });
		stream.onChunk("prefix");
		await withSignal(finish.promise, signal);
		return { html: "whole", gone: false };
	});
	const response = await renderer.handle(request("same"));
	const follower = renderer.handle(request("same"));
	await response.body!.cancel();
	finish.resolve();
	assertEquals(await (await follower).text(), "whole");
});

Deno.test("stream deadline errors the body rather than completing or caching a partial document", async () => {
	const { renderer } = setup(async (_found, _store, _base, stream, signal) => {
		stream.onHead({ status: 200, gone: false });
		stream.onChunk("prefix");
		await withSignal(never, signal);
		return { html: "unreachable", gone: false };
	}, 30);
	const response = await renderer.handle(request("slow"));
	assertEquals(response.status, 200);
	assertEquals(response.headers.get("cache-control"), "no-store");
	await assertRejects(() => response.text());
	await tick();
	assertEquals(renderer.held, 0);
});

Deno.test("a queued deadline never starts work and produces exactly one terminal trace", async () => {
	const entered = gate(), finish = gate();
	const ran: unknown[] = [];
	const { renderer, events } = setup(
		async (found, _store, _base, _stream, signal) => {
			ran.push(found.params.id);
			entered.resolve();
			try {
				await withSignal(never, signal);
			} finally {
				await finish.promise;
			}
			return { html: "never", gone: false };
		},
		30,
	);
	const first = renderer.handle(request("first"));
	await entered.promise;
	const queued = renderer.handle(request("queued"));
	assertEquals((await queued).status, 504);
	assertEquals(ran, ["first"]);
	finish.resolve();
	assertEquals((await first).status, 504);
	assertEquals(events.filter((e) => e.event === "timed-out").length, 2);
});

Deno.test("cancellation closes capture and stops the document while a cloned read body is still pending", async () => {
	const abort = new AbortController(), entered = gate(), body = gate();
	let stopped = 0, captureClosed = false;
	const rendering = renderWithReads(
		{
			start() {},
			async stop() {
				captureClosed = true;
				entered.resolve();
				await body.promise;
				return new Map();
			},
		},
		{ onHead() {}, onChunk() {} },
		async (callbacks) => {
			callbacks.onChunk("", { beforeBodyClose: true });
			return {
				html: "complete",
				gone: false,
				handle: {
					stop() {
						stopped++;
					},
				},
			};
		},
		(html) => html,
		() => "",
		abort.signal,
	);
	await entered.promise;
	await tick();
	const rejected = assertRejects(() => rendering);
	abort.abort();
	await rejected;
	assertEquals(stopped, 1);
	assertEquals(captureClosed, true);
	body.resolve();
	await tick();
});

Deno.test("CPU work cannot admit a late result before its deadline timer gets a turn", async () => {
  const { renderer, events } = setup(async () => {
    const until = performance.now() + 30;
    while (performance.now() < until) { /* Keep the timer from running. */ }
    return { html: "late", gone: false };
  }, 5);
  assertEquals((await renderer.handle(request("cpu"))).status, 504);
  assertEquals(renderer.held, 0);
  assertEquals(events.filter(e => e.event === "timeout-requested").length, 1);
  assertEquals(events.filter(e => e.event === "timed-out").length, 1);
});

Deno.test("a delayed timer cannot publish a successful stream head after the deadline", async () => {
  const { renderer } = setup(async (_found, _store, _base, stream) => {
    const until = performance.now() + 30;
    while (performance.now() < until) {}
    stream.onHead({ status: 200, gone: false });
    stream.onChunk("late");
    return { html: "late", gone: false };
  }, 5);
  assertEquals((await renderer.handle(request("cpu-stream"))).status, 504);
  assertEquals(renderer.held, 0);
});
