import { chromium, type Request } from "npm:playwright@1.65.1";
import assert from "node:assert/strict";
import {
	localOrigin,
	navigationTransport,
	presented,
	prontoReady,
} from "./readiness.ts";
const base = localOrigin(Deno.args[0]);
const cpuRate = Number(Deno.env.get("PRONTO_TEST_CPU_RATE") ?? 1);
assert(Number.isFinite(cpuRate) && cpuRate >= 1);
const output = Deno.args[1] ??
	await Deno.makeTempDir({ prefix: "receipt-browser-" });
await Deno.mkdir(output, { recursive: true });
const browser = await chromium.launch({
	headless: true,
	args: ["--ignore-certificate-errors"],
});
const context = await browser.newContext({
	ignoreHTTPSErrors: true,
	viewport: { width: 1280, height: 900 },
});
context.setDefaultTimeout(15000);
const page = await context.newPage();
if (cpuRate !== 1) {
	const cdp = await context.newCDPSession(page);
	await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpuRate });
}
const errors: string[] = [];
const requests: { path: string; buffered: boolean }[] = [];
const outstanding = new Set<Request>();
context.on("requestfinished", (request) => outstanding.delete(request));
context.on("requestfailed", (request) => outstanding.delete(request));
page.on("pageerror", (error) => errors.push(error.message));
context.on("request", (request) => {
	const url = new URL(request.url());
	if (url.origin === base) {
		outstanding.add(request);
		requests.push({
			path: url.pathname,
			buffered: request.headers()["pronto-render"] === "buffered",
		});
	}
});
const results: any = { cpuRate, shapeResponses: [] };
context.on("response", (response) => {
	const url = new URL(response.url());
	if (url.origin === base && url.pathname.startsWith("/electric/")) {
		results.shapeResponses.push({
			at: Date.now(),
			url: url.pathname + url.search,
			status: response.status(),
			cursor: response.headers()["electric-cursor"],
			cache: response.headers()["x-edge-cache"],
		});
	}
});
async function record(phase: string) {
	await page.waitForFunction(presented, null, { timeout: 15000 });
	results[phase] = {
		cards: await page.locator(".card-set-item").count(),
		serviceWorker: await page.evaluate(() =>
			Boolean(navigator.serviceWorker.controller)
		),
		requests: requests.splice(0),
	};
	console.log(
		phase,
		JSON.stringify({
			cards: results[phase].cards,
			serviceWorker: results[phase].serviceWorker,
		}),
	);
}
try {
	await page.goto(base + "/", { waitUntil: "domcontentloaded" });
	results.protocol = await page.evaluate(navigationTransport);
	assert(
		["h2", "h3"].includes(results.protocol),
		`Release qualification needs HTTP/2 or HTTP/3; ${results.protocol} can queue writes behind Electric long-polls. Use the TLS front door.`,
	);
	await page.waitForFunction(prontoReady, null, { timeout: 60000 });
	const count = await page.locator(".card-set-item").count();
	assert(count > 0);
	const modules = await page.evaluate(() => {
		const imports =
			JSON.parse(document.getElementById("pronto-assets")!.textContent!)
				.imports;
		return Object.fromEntries(
			Object.entries(imports).filter(([key]) =>
				key.endsWith("/vendor/mecha-client.js")
			),
		);
	});
	assert.equal(Object.keys(modules).length, 1);
	for (const path of Object.values(modules)) {
		assert(
			requests.some((request) => request.path === path),
			`module not requested: ${path}`,
		);
	}
	results.modules = modules;
	await page.evaluate(() => navigator.serviceWorker.ready);
	await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
	await record("cold");
	await page.screenshot({ path: output + "/cold.png" });
	const warmStart = Date.now();
	await page.reload({ waitUntil: "domcontentloaded" });
	results.warmDOMContentLoadedMs = Date.now() - warmStart;
	await page.waitForFunction(prontoReady, null, { timeout: 60000 });
	results.warmReadyMs = Date.now() - warmStart;
	assert.equal(await page.locator(".card-set-item").count(), count);
	await record("warm");
	await context.setOffline(true);
	await page.locator(".card-set-item").first().waitFor({ timeout: 15000 });
	assert.equal(await page.locator(".card-set-item").count(), count);
	await record("offline");
	await page.screenshot({ path: output + "/offline.png" });
	await context.setOffline(false);
	await page.waitForFunction(prontoReady, null, { timeout: 60000 });
	assert.equal(await page.locator(".card-set-item").count(), count);
	await record("reconnected");
	await page.locator("#btn-hero-play").click();
	await page.locator("#btn-next").waitFor({ timeout: 30000 });
	const first = page.url();
	await page.locator("#btn-next").click();
	await page.waitForURL((url) => url.href !== first);
	results.nextCard = true;
	await page.screenshot({ path: output + "/card.png" });
	await page.goto(base + "/", { waitUntil: "domcontentloaded" });
	await page.waitForFunction(prontoReady, null, { timeout: 60000 });
	const card = page.locator(".card-set-item").first();
	const cardId = await card.getAttribute("data-id");
	assert(cardId);
	await card.locator(".fav-arm.when-unset .btn-fav").click();
	await card.locator(".fav-arm.when-set .btn-fav").waitFor();
	const guestBefore = await page.evaluate(() =>
		JSON.parse(localStorage.getItem("pronto-token")!).user.id
	);
	await page.locator("body > nav .shell-signin.shell-guest").click();
	await page.locator("body > nav .shell-guest-signout").click();
	await page.waitForFunction(
		(previous) => {
			const session = JSON.parse(
				localStorage.getItem("pronto-token") ?? "null",
			);
			return session && session.user.guest && !session.committed &&
				session.user.id !== previous;
		},
		guestBefore,
		{ timeout: 15000 },
	);
	assert.notEqual(
		await page.evaluate(() =>
			JSON.parse(localStorage.getItem("pronto-token")!).user.id
		),
		guestBefore,
	);
	await page.waitForFunction(prontoReady, null, { timeout: 60000 });
	await page.locator(
		`.card-set-item[data-id="${cardId}"] .fav-arm.when-unset .btn-fav`,
	).waitFor();
	results.guestSignoutIdentity = {
		priorIdentityForgotten: true,
		priorFavoriteAbsent: true,
	};
	await record("guestSignout");
	await page.screenshot({ path: output + "/guest-signout.png" });
	const other = await browser.newContext({
		ignoreHTTPSErrors: true,
		viewport: { width: 1280, height: 900 },
	});
	other.setDefaultTimeout(15000);
	try {
		const second = await other.newPage();
		second.on("pageerror", (error) => errors.push(error.message));
		await second.goto(base + "/", { waitUntil: "domcontentloaded" });
		await second.waitForFunction(prontoReady, null, { timeout: 60000 });
		await second.waitForFunction(() =>
			Boolean(localStorage.getItem("pronto-token"))
		);
		const otherId = await second.evaluate(() =>
			JSON.parse(localStorage.getItem("pronto-token")!).user.id
		);
		assert.notEqual(otherId, guestBefore);
		await second.locator(
			`.card-set-item[data-id="${cardId}"] .fav-arm.when-unset .btn-fav`,
		).waitFor();
		results.otherDevice = { differentGuest: true, priorFavoriteAbsent: true };
	} finally {
		await other.close();
	}
	assert.deepEqual(errors, []);
	results.errors = errors;
	results.status = "passed";
} catch (error) {
	results.status = "failed";
	results.failure = String(error);
	results.outstanding = [...outstanding].map((request) => {
		const url = new URL(request.url());
		return { method: request.method(), url: url.pathname + url.search };
	});
	results.failureState = await page.evaluate(() => ({
		url: location.href,
		busy: (globalThis as any).__prontoBusy?.(),
		collections: Object.entries(
			(globalThis as any).__mechaClient?.collections ?? {},
		).map(([name, value]: [string, any]) => ({
			name,
			status: value.status,
			loadingSubset: value.isLoadingSubset,
			size: value.size,
		})),
		served: Array.from(document.querySelectorAll("[data-served]")).map(
			(el) => ({
				id: el.id,
				tag: el.tagName,
				live: el.getAttribute("data-live"),
				hiddenScreen: Boolean(el.closest(".shell-screen[hidden]")),
			}),
		),
		pending: Array.from(document.querySelectorAll('[data-pending="true"]')).map(
			(el) => ({
				tag: el.tagName,
				id: el.id,
				live: el.getAttribute("data-live"),
				hiddenScreen: Boolean(el.closest(".shell-screen[hidden]")),
			}),
		),
		screens: Array.from(document.querySelectorAll(".shell-screen")).map(
			(el) => ({
				id: el.id,
				hidden: el.hasAttribute("hidden"),
				inert: el.hasAttribute("inert"),
			}),
		),
	}));
	await page.screenshot({ path: output + "/failure.png" });
	results.errors = errors;
	throw error;
} finally {
	await Deno.writeTextFile(
		output + "/browser.json",
		JSON.stringify(results, null, 2),
	);
	await browser.close();
}
