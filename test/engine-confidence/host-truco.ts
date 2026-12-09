import assert from "node:assert/strict";
import { localOrigin, presented, prontoReady } from "./readiness.ts";
import { chromium } from "npm:playwright@1.65.1";
const base = localOrigin(Deno.args[0]),
	out = Deno.args[1] ?? await Deno.makeTempDir({ prefix: "truco-host-" });
await Deno.mkdir(out, { recursive: true });
const b = await chromium.launch({ args: ["--ignore-certificate-errors"] });
const c = await b.newContext({
	ignoreHTTPSErrors: true,
	locale: "pt-BR",
	viewport: { width: 1366, height: 900 },
});
const p = await c.newPage();
const errors: string[] = [], requests: any[] = [];
const result: any = {};
p.on("pageerror", (e) => errors.push(e.message));
p.on("request", (r) => {
	const u = new URL(r.url());
	if (u.origin === base) {
		requests.push({
			path: u.pathname,
			method: r.method(),
			kind: u.pathname.startsWith("/electric/")
				? (u.searchParams.has("subset__where")
					? "subset"
					: u.searchParams.get("live") === "true"
					? "live-poll"
					: "shape-open")
				: u.pathname.startsWith("/crud/")
				? "rest"
				: "asset",
		});
	}
});
try {
	const response = await p.goto(base + "/", { waitUntil: "domcontentloaded" });
	result.http = response!.status();
	await p.locator("#btn-open-online").waitFor({ timeout: 60000 });
	await p.waitForFunction(prontoReady, null, { timeout: 60000 });
	await p.evaluate(() =>
		new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
	);
	await p.waitForFunction(presented, null, { timeout: 15000 });
	await p.waitForFunction(
		() => performance.getEntriesByName("first-contentful-paint").length > 0,
		null,
		{ timeout: 15000 },
	);
	result.presentation = await p.evaluate(() => ({
		body: document.body.getAttribute("data-presenter"),
		paints: performance.getEntriesByType("paint").map((
			{ name, startTime },
		) => ({ name, startTime })),
		canvas: [...document.querySelectorAll("canvas")].map((c) => ({
			width: c.width,
			height: c.height,
		})),
		screens: [...document.querySelectorAll(".shell-screen,.screen")].map(
			(e) => ({
				class: e.className,
				state: e.getAttribute("data-state"),
				entering: e.getAttribute("data-entering"),
				style: e.getAttribute("style"),
				opacity: getComputedStyle(e).opacity,
				display: getComputedStyle(e).display,
				visibility: getComputedStyle(e).visibility,
			}),
		),
		busy: (window as any).__prontoBusy?.(),
	}));
	await p.screenshot({ path: out + "/cold.png" });
	result.cards = await p.locator(".seat-row.mine .card").count();
	result.screen = await p.locator(".screen").first().getAttribute(
		"data-screen",
	);
	assert.equal(result.cards, 3);
	assert.equal(result.screen, "arena");
	assert.deepEqual(errors, []);
	result.status = "passed";
} catch (e) {
	result.status = "failed";
	result.failure = String(e);
	await p.screenshot({ path: out + "/failed.png" });
	throw e;
} finally {
	result.errors = errors;
	result.requests = requests;
	await Deno.writeTextFile(
		out + "/results.json",
		JSON.stringify(result, null, 2),
	);
	await b.close();
}
