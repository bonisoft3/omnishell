import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { createRenderer, type RenderTrace } from "../server/render.ts";
import { classifyRenderRequest, RenderCapacity, renderQueue } from "../server/render-queue.ts";

const ORIGIN = "https://gol.example";
const gate = () => Promise.withResolvers<void>();

const route = (pathname: string, search: string) => {
  const id = pathname.match(/^\/jogo\/([^/]+)$/)?.[1];
  if (id === undefined) return null;
  return {
    route: { screen: "jogo", path: "/jogo/:id", ssr: "ssr" },
    params: { ...Object.fromEntries(new URLSearchParams(search)), id },
  };
};

Deno.test("classifyRenderRequest separates crawlers, speculative prefetches, and interactive browsers", () => {
  const crawlers = [
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    "ExaSearchBot/1.0 (+https://exa.ai/bot)",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.4; +https://openai.com/gptbot",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot",
    "Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
    "Mozilla/5.0 (compatible; Baiduspider/2.0; +http://www.baidu.com/search/spider.html)",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.1 Safari/605.1.15 (Applebot/0.1)",
  ];
  for (const ua of crawlers) {
    assertEquals(
      classifyRenderRequest(new Request(ORIGIN, { headers: { "user-agent": ua, "sec-purpose": "prefetch" } })),
      "crawler",
      ua,
    );
  }

  assertEquals(
    classifyRenderRequest(new Request(ORIGIN, {
      headers: {
        "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
        "sec-purpose": "prefetch",
      },
    })),
    "prefetch",
  );
  assertEquals(
    classifyRenderRequest(new Request(ORIGIN, { headers: { "x-pronto-prefetch": "1" } })),
    "prefetch",
  );

  // Regression: Android handset vendor CUBOT contains "bot" as a suffix and must remain interactive.
  const browsers = [
    "",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Linux; Android 13; CUBOT P80) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36",
  ];
  for (const ua of browsers) {
    assertEquals(classifyRenderRequest(new Request(ORIGIN, { headers: ua ? { "user-agent": ua } : {} })), "interactive", ua);
  }
});

Deno.test("crawler bursts cannot exhaust the interactive queue and yield concurrency to interactive readers", async () => {
  // Regression: distributed crawler bursts filled all queue and worker slots, forcing
  // interactive navigations behind 30s of historical SSR renders or rejecting them 503.
  const botHeaders = { "user-agent": "ExaSearchBot/1.0" };
  const humanHeaders = { "user-agent": "Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36" };
  const startedOrder: string[] = [];
  const gates = new Map<string, ReturnType<typeof gate>>();
  const entered = new Map<string, ReturnType<typeof gate>>();
  for (const id of ["c1", "c2", "c3", "c4", "c5", "h1", "cached"]) {
    gates.set(id, gate());
    entered.set(id, gate());
  }

  const renderer = createRenderer({
    store: { query: async () => [], subscribe: () => () => {} },
    origin: ORIGIN,
    capacity: 8,
    queue: 8, // default crawlerLimit = 4, leaving >= 4 slots exclusively for interactive readers
    concurrency: 2, // maxBgWindow = 1, reserving 1 immediate slot for interactive traffic
    route,
    async render(found, store) {
      const id = String(found.params.id);
      const stop = store.subscribe("game_card", () => {});
      try {
        startedOrder.push(id);
        entered.get(id)?.resolve();
        await gates.get(id)?.promise;
        return { html: `<p>${id}</p>`, gone: false };
      } finally {
        stop();
      }
    },
  });

  // Prime a cached page so we verify held documents bypass crawler backpressure.
  gates.get("cached")!.resolve();
  assertEquals((await renderer.handle(new Request(`${ORIGIN}/jogo/cached`, { headers: humanHeaders }))).status, 200);

  const c1 = renderer.handle(new Request(`${ORIGIN}/jogo/c1`, { headers: botHeaders }));
  await entered.get("c1")!.promise;

  // Fill remaining 3 crawler queue slots (c2, c3, c4); c5 must be shed with 503 Retry-After: 5.
  const c2 = renderer.handle(new Request(`${ORIGIN}/jogo/c2`, { headers: botHeaders }));
  const c3 = renderer.handle(new Request(`${ORIGIN}/jogo/c3`, { headers: botHeaders }));
  const c4 = renderer.handle(new Request(`${ORIGIN}/jogo/c4`, { headers: botHeaders }));
  const c5 = await renderer.handle(new Request(`${ORIGIN}/jogo/c5`, { headers: botHeaders }));
  assertEquals(c5.status, 503);
  assertEquals(c5.headers.get("retry-after"), "5");

  // Cached SEO hits still answer 200 to crawlers immediately while cold crawler queue is full.
  const cachedBot = await renderer.handle(new Request(`${ORIGIN}/jogo/cached`, { headers: botHeaders }));
  assertEquals(cachedBot.status, 200);

  // Interactive reader arrives while c1 is active and c2..c4 are queued: starts immediately in reserved slot!
  const h1 = renderer.handle(new Request(`${ORIGIN}/jogo/h1`, { headers: humanHeaders }));
  await entered.get("h1")!.promise;
  assertEquals(startedOrder, ["cached", "c1", "h1"]);

  // If c1 finishes while h1 is still rendering, c2 stays paused until h1 settles.
  gates.get("c1")!.resolve();
  assertEquals((await c1).status, 200);
  await new Promise((r) => setTimeout(r, 10));
  assertEquals(startedOrder, ["cached", "c1", "h1"]);

  // Once h1 finishes, queued crawlers resume cleanly.
  gates.get("h1")!.resolve();
  assertEquals((await h1).status, 200);
  await entered.get("c2")!.promise;
  for (const id of ["c2", "c3", "c4"]) gates.get(id)!.resolve();
  for (const res of await Promise.all([c2, c3, c4])) assertEquals(res.status, 200);
  assertEquals(startedOrder, ["cached", "c1", "h1", "c2", "c3", "c4"]);
});

Deno.test("an interactive follower promotes a queued crawler job for the same address", async () => {
  const botHeaders = { "user-agent": "Googlebot/2.1" };
  const humanHeaders = { "user-agent": "Mozilla/5.0 Safari/605.1.15" };
  const started: string[] = [];
  const c1Entered = gate(), c1Finish = gate();

  const renderer = createRenderer({
    store: { query: async () => [], subscribe: () => () => {} },
    origin: ORIGIN,
    capacity: 4,
    queue: 8,
    concurrency: 2,
    crawlerQueueMs: 40,
    route,
    async render(found) {
      const id = String(found.params.id);
      started.push(id);
      if (id === "c1") {
        c1Entered.resolve();
        await c1Finish.promise;
      }
      return { html: `<p>${id}</p>`, gone: false };
    },
  });

  const c1 = renderer.handle(new Request(`${ORIGIN}/jogo/c1`, { headers: botHeaders }));
  await c1Entered.promise;
  const c2 = renderer.handle(new Request(`${ORIGIN}/jogo/c2`, { headers: botHeaders }));
  const sharedBot = renderer.handle(new Request(`${ORIGIN}/jogo/shared`, { headers: botHeaders }));

  // Interactive reader clicks /jogo/shared while it is queued behind c2: promotes /jogo/shared and runs it immediately!
  const sharedHuman = renderer.handle(new Request(`${ORIGIN}/jogo/shared`, { headers: humanHeaders }));
  const [humanRes, botRes] = await Promise.all([sharedHuman, sharedBot]);
  assertEquals(humanRes.status, 200);
  assertEquals(botRes.status, 200);
  assertEquals(await humanRes.text(), "<p>shared</p>");
  assertEquals(started, ["c1", "shared"]);

  c1Finish.resolve();
  assertEquals((await c1).status, 200);
  assertEquals((await c2).status, 200);
  assertEquals(started, ["c1", "shared", "c2"]);
});

Deno.test("AIMD scales background concurrency up when fast and halves + cools down when backend reads slow down", async () => {
  // Regression: a static 1-slot crawler cap underutilizes idle hosts, while a static
  // multi-slot cap overwhelms Postgres when /crud reads slow down.
  let clock = 1_000;
  const schedule = renderQueue(16, 4, {
    now: () => clock,
    fastRenderMs: 500,
    slowRenderMs: 1200,
    slowReadMs: 300,
    severeReadMs: 900,
    cooldownMs: 20,
    idleResetMs: 10_000,
  });

  assertEquals(schedule.window(), 1);

  // Wave 1: 2 queued crawlers at window=1 -> first runs saturated in 150ms -> window grows 1 -> 2!
  const g1 = gate(), g2 = gate();
  const p1 = schedule(async () => { await g1.promise; clock += 150; }, undefined, "crawler");
  const p2 = schedule(async () => { await g2.promise; clock += 150; }, undefined, "crawler");
  g1.resolve();
  await p1;
  assertEquals(schedule.window(), 2);

  // Queue p3 & p4 alongside p2 so window=2 runs 2 saturated jobs -> after 2 fast completions window grows 2 -> 3 (concurrency - 1)!
  const g3 = gate(), g4 = gate();
  const p3 = schedule(async () => { await g3.promise; clock += 150; }, undefined, "crawler");
  const p4 = schedule(async () => { await g4.promise; clock += 150; }, undefined, "crawler");
  g2.resolve();
  g3.resolve();
  await Promise.all([p2, p3]);
  assertEquals(schedule.window(), 3);
  g4.resolve();
  await p4;

  // Simulate Postgres read contention (e.g. interactive /crud query load): window halves 3 -> 1 immediately.
  schedule.observeRead(450, false);
  assertEquals(schedule.window(), 1);

  // Severe read latency (> 900ms) arms cooldown pacing for crawlers while interactive renders bypass cooldown immediately.
  schedule.observeRead(1100, false);
  const events: string[] = [];
  const crawlerAfterSevere = schedule(async () => { events.push("crawler"); }, undefined, "crawler");
  const humanDuringCooldown = schedule(async () => { events.push("interactive"); }, undefined, "interactive");
  await humanDuringCooldown;
  assertEquals(events, ["interactive"]);
  clock += 25;
  await crawlerAfterSevere;
  assertEquals(events, ["interactive", "crawler"]);

  // Grow back to 2, then verify an idle gap (> idleResetMs) resets window back to 1 safely.
  const b1 = gate(), b2 = gate();
  const q1 = schedule(async () => { await b1.promise; clock += 100; }, undefined, "crawler");
  const q2 = schedule(async () => { await b2.promise; clock += 100; }, undefined, "crawler");
  b1.resolve();
  await q1;
  assertEquals(schedule.window(), 2);
  b2.resolve();
  await q2;

  clock += 15_000;
  await schedule(async () => { clock += 50; }, undefined, "crawler");
  assertEquals(schedule.window(), 1);
});

Deno.test("crawlers held in queue past crawlerQueueMs shed with 503 Retry-After: 5 and cancelled trace", async () => {
  const botHeaders = { "user-agent": "GPTBot/1.4" };
  const humanHeaders = { "user-agent": "Mozilla/5.0 Chrome/131.0.0.0" };
  const hEntered = gate(), hFinish = gate();
  const traces: RenderTrace[] = [];

  const renderer = createRenderer({
    store: { query: async () => [], subscribe: () => () => {} },
    origin: ORIGIN,
    capacity: 4,
    queue: 8,
    concurrency: 2,
    deadlineMs: 2_000,
    crawlerQueueMs: 25,
    trace: (e) => traces.push(e),
    route,
    async render(found) {
      if (found.params.id === "human") {
        hEntered.resolve();
        await hFinish.promise;
      }
      return { html: "ok", gone: false };
    },
  });

  const human = renderer.handle(new Request(`${ORIGIN}/jogo/human`, { headers: humanHeaders }));
  await hEntered.promise;

  // Crawler arrives while interactive render is active, waits past crawlerQueueMs (25ms), and gets 503 Retry-After: 5.
  const crawler = await renderer.handle(new Request(`${ORIGIN}/jogo/stale-bot`, { headers: botHeaders }));
  assertEquals(crawler.status, 503);
  assertEquals(crawler.headers.get("retry-after"), "5");

  hFinish.resolve();
  assertEquals((await human).status, 200);
  const botTraces = traces.filter((t) => t.priority === "crawler").map((t) => t.event);
  assertEquals(botTraces, ["queued", "cancel-requested", "cancelled"]);
});

Deno.test("mixed prefetch + crawler bursts preserve reserved interactive queue slots, expire stale crawlers before dispatch, and treat timeouts as congestion", async () => {
  const botHeaders = { "user-agent": "ExaSearchBot/1.0" };
  const prefetchHeaders = { "user-agent": "Mozilla/5.0 Chrome/131.0.0.0", "sec-purpose": "prefetch" };
  const humanHeaders = { "user-agent": "Mozilla/5.0 Chrome/131.0.0.0" };

  // 1) Queue reserve across mixed prefetch + crawler arrivals (queue=8 -> backgroundLimit=6, crawlerLimit=4 -> >=2 reserved interactive slots).
  const hold = gate(), entered = gate();
  const mixed = createRenderer({
    store: { query: async () => [], subscribe: () => () => {} },
    origin: ORIGIN,
    capacity: 8,
    queue: 8,
    concurrency: 2,
    route,
    async render(found) {
      if (found.params.id === "p1") entered.resolve();
      await hold.promise;
      return { html: "ok", gone: false };
    },
  });
  const bgJobs = [1, 2, 3, 4, 5, 6].map((i) => mixed.handle(new Request(`${ORIGIN}/jogo/p${i}`, { headers: prefetchHeaders })));
  await entered.promise;
  // Background budget (6) is now full: neither another prefetch nor a crawler may take the 2 reserved interactive slots!
  assertEquals((await mixed.handle(new Request(`${ORIGIN}/jogo/p7`, { headers: prefetchHeaders }))).status, 503);
  const refusedBot = await mixed.handle(new Request(`${ORIGIN}/jogo/c1`, { headers: botHeaders }));
  assertEquals(refusedBot.status, 503);
  assertEquals(refusedBot.headers.get("retry-after"), "5");
  // Interactive reader still enters cleanly.
  const humanPromise = mixed.handle(new Request(`${ORIGIN}/jogo/h1`, { headers: humanHeaders }));
  hold.resolve();
  assertEquals((await humanPromise).status, 200);
  for (const res of await Promise.all(bgJobs)) assertEquals(res.status, 200);

  // 2) CPU-delayed crawler wait expiry is checked at dequeue before starting stale work, and active timeouts shrink bgWindow.
  let clock = 5_000;
  const traces: RenderTrace[] = [];
  let ranStale = false;
  const cpuRenderer = createRenderer({
    store: { query: async () => [], subscribe: () => () => {} },
    origin: ORIGIN,
    capacity: 4,
    queue: 8,
    concurrency: 4,
    deadlineMs: 40,
    crawlerQueueMs: 20,
    queueOptions: { now: () => clock, fastRenderMs: 500, slowRenderMs: 1200, cooldownMs: 1 },
    trace: (e) => traces.push(e),
    route,
    async render(found) {
      const id = String(found.params.id);
      if (id === "stale") ranStale = true;
      if (id === "blocker") {
        // Advance logical clock past crawlerQueueMs before blocker completes so pump() runs before setTimeout fires.
        clock += 25;
      }
      if (id === "timeout-bot") {
        const until = performance.now() + 55;
        while (performance.now() < until) { /* block event loop past deadlineMs */ }
      }
      return { html: id, gone: false };
    },
  });

  // Grow bgWindow from 1 -> 2 first with two overlapping fast crawlers.
  const g1 = Promise.all([
    cpuRenderer.handle(new Request(`${ORIGIN}/jogo/w1`, { headers: botHeaders })),
    cpuRenderer.handle(new Request(`${ORIGIN}/jogo/w2`, { headers: botHeaders })),
  ]);
  await g1;
  assertEquals(traces.at(-1)?.bgWindow, 2);

  // Active render timeout must count as congestion and cut bgWindow back from 2 -> 1.
  const timedOut = await cpuRenderer.handle(new Request(`${ORIGIN}/jogo/timeout-bot`, { headers: botHeaders }));
  assertEquals(timedOut.status, 504);
  await new Promise((r) => setTimeout(r, 5));

  // Block with an interactive render while queueing a crawler whose logical wait expires before pump() runs.
  const [blockerRes, staleRes] = await Promise.all([
    cpuRenderer.handle(new Request(`${ORIGIN}/jogo/blocker`, { headers: humanHeaders })),
    cpuRenderer.handle(new Request(`${ORIGIN}/jogo/stale`, { headers: botHeaders })),
  ]);
  assertEquals(blockerRes.status, 200);
  assertEquals(staleRes.status, 503);
  assertEquals(staleRes.headers.get("retry-after"), "5");
  assertEquals(ranStale, false);
  assertEquals(traces.at(-1)?.bgWindow, 1);

  // 3) Equal deadlineMs and default crawlerQueueMs (<= 8s) still sheds waiting crawlers with 503 Retry-After: 5 rather than 504.
  const holdShort = gate(), enteredShort = gate();
  const shortDeadline = createRenderer({
    store: { query: async () => [], subscribe: () => () => {} },
    origin: ORIGIN,
    capacity: 4,
    queue: 4,
    concurrency: 2,
    deadlineMs: 30,
    route,
    async render(found) {
      if (found.params.id === "h") enteredShort.resolve();
      await holdShort.promise;
      return { html: "ok", gone: false };
    },
  });
  const shortHuman = shortDeadline.handle(new Request(`${ORIGIN}/jogo/h`, { headers: humanHeaders }));
  await enteredShort.promise;
  const shortCrawler = await shortDeadline.handle(new Request(`${ORIGIN}/jogo/c`, { headers: botHeaders }));
  assertEquals(shortCrawler.status, 503);
  assertEquals(shortCrawler.headers.get("retry-after"), "5");
  holdShort.resolve();
  await shortHuman;

  // 4) Promoting an active crawler to interactive frees the background window slot immediately for a queued prefetch.
  const cEntered = gate(), pEntered = gate(), releaseAll = gate();
  const activePromo = createRenderer({
    store: { query: async () => [], subscribe: () => () => {} },
    origin: ORIGIN,
    capacity: 4,
    queue: 8,
    concurrency: 4,
    route,
    async render(found) {
      if (found.params.id === "shared") cEntered.resolve();
      if (found.params.id === "pref") pEntered.resolve();
      await releaseAll.promise;
      return { html: "ok", gone: false };
    },
  });
  const activeBot = activePromo.handle(new Request(`${ORIGIN}/jogo/shared`, { headers: botHeaders }));
  await cEntered.promise;
  const waitingPrefetch = activePromo.handle(new Request(`${ORIGIN}/jogo/pref`, { headers: prefetchHeaders }));
  const promotingHuman = activePromo.handle(new Request(`${ORIGIN}/jogo/shared`, { headers: humanHeaders }));
  // Because /jogo/shared became interactive and concurrency=4 still has 2 free slots, /jogo/pref starts immediately!
  await pEntered.promise;
  releaseAll.resolve();
  for (const res of await Promise.all([activeBot, waitingPrefetch, promotingHuman])) assertEquals(res.status, 200);

  // 5) Promoting an already-settled crawler task must be a no-op and never poison active class counters.
  const settledQ = renderQueue(4, 2);
  const settledCrawler = settledQ(async () => "done", undefined, "crawler");
  assertEquals(await settledCrawler, "done");
  settledCrawler.promote("interactive");
  assertEquals(await settledQ(async () => "next-crawler", undefined, "crawler"), "next-crawler");

  // 6) Admission checks expire past-deadline waiting crawlers before enforcing crawlerLimit when timers are delayed.
  let admitClock = 1_000;
  const holdActive = gate();
  const admitQ = renderQueue(4, 2, { crawlerLimit: 1, crawlerWaitMs: 50, now: () => admitClock });
  const blockerTask = admitQ(async () => { await holdActive.promise; return "human"; }, undefined, "interactive");
  const expiredCrawler = admitQ(async () => "stale-bot", undefined, "crawler");
  assertEquals(admitQ.canAdmit("crawler"), false);
  admitClock += 60;
  assertEquals(admitQ.canAdmit("crawler"), true);
  await assertRejects(() => expiredCrawler, RenderCapacity);
  const freshCrawler = admitQ(async () => "fresh-bot", undefined, "crawler");
  holdActive.resolve();
  assertEquals(await blockerTask, "human");
  assertEquals(await freshCrawler, "fresh-bot");

  // 7) Full drawing queue must evict queued crawlers past crawlerQueueMs via expire() before rejecting an incoming interactive request.
  let rendererClock = 10_000;
  const fullActive = gate(), fullRelease = gate();
  const fullRenderer = createRenderer({
    store: { query: async () => [], subscribe: () => () => {} },
    origin: ORIGIN,
    capacity: 4,
    queue: 2,
    concurrency: 1,
    deadlineMs: 40_000,
    crawlerQueueMs: 50,
    queueOptions: { now: () => rendererClock },
    route,
    async render(found) {
      if (found.params.id === "busy") {
        fullActive.resolve();
        await fullRelease.promise;
      }
      return { html: `<html><body>${found.params.id}</body></html>`, gone: false };
    },
  });
  const firstHuman = fullRenderer.handle(new Request(`${ORIGIN}/jogo/busy`, { headers: humanHeaders }));
  await fullActive.promise;
  const staleQueuedBot = fullRenderer.handle(new Request(`${ORIGIN}/jogo/stale-bot`, { headers: botHeaders }));
  // Advance logical clock past crawlerQueueMs while real timer has not yet fired; drawing.size === queue (2).
  rendererClock += 60;
  const admittedHuman = fullRenderer.handle(new Request(`${ORIGIN}/jogo/admitted`, { headers: humanHeaders }));
  fullRelease.resolve();
  const [r1, rBot, rAdmitted] = await Promise.all([firstHuman, staleQueuedBot, admittedHuman]);
  assertEquals(r1.status, 200);
  assertEquals(rBot.status, 503);
  assertEquals(rBot.headers.get("retry-after"), "5");
  assertEquals(rAdmitted.status, 200);
});
