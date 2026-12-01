import { chromium } from "npm:playwright@1.65.1";
import assert from "node:assert/strict";
import { localhostDoor } from "../localhost-door.ts";
import {
	localOrigin,
	navigationTransport,
	presented,
	prontoReady,
} from "./readiness.ts";
const door = localhostDoor(localOrigin(Deno.args[0]));
const base = door.origin,
	out = Deno.args[1] ?? await Deno.makeTempDir({ prefix: "golaberto-host-" });
await Deno.mkdir(out, { recursive: true });
const browser = await chromium.launch({
	args: ["--ignore-certificate-errors"],
});
const context = await browser.newContext({
	ignoreHTTPSErrors: true,
	locale: "pt-BR",
	viewport: { width: 1366, height: 900 },
});
const page = await context.newPage();
let requests: any[] = [];
const errors: string[] = [];
const result: any = {};
page.on("pageerror", (e) => errors.push(e.message));
page.on("request", (r) => {
	const u = new URL(r.url());
	if (u.origin !== base) return;
	requests.push({
		method: r.method(),
		path: u.pathname,
		url: u.pathname + u.search,
		table: u.searchParams.get("table"),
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
});
async function settle() {
	await page.waitForFunction(prontoReady, null, { timeout: 90000 });
	await page.waitForFunction(presented, null, { timeout: 15000 });
}
async function record(name: string) {
	const reads = requests.filter((r) =>
		["subset", "shape-open", "rest"].includes(r.kind)
	);
	result[name] = {
		url: page.url(),
		counts: Object.fromEntries(
			["subset", "live-poll", "shape-open", "rest", "asset"].map(
				(k) => [k, requests.filter((r) => r.kind === k).length],
			),
		),
		reads,
	};
	requests = [];
	await page.screenshot({ path: out + "/" + name + ".png" });
	console.log(name, JSON.stringify(result[name].counts));
}
try {
	const response = await page.goto(base + "/jogadores", {
		waitUntil: "domcontentloaded",
	});
	const protocol = await page.evaluate(navigationTransport);
	assert(
		["h2", "h3"].includes(protocol),
		`Release qualification needs HTTP/2 or HTTP/3; ${protocol} can queue reads behind Electric long-polls. Use the TLS front door.`,
	);
	const html = await response!.text();
	result.initialDocument = {
		protocol,
		status: response!.status(),
		cacheControl: response!.headers()["cache-control"],
		served: html.includes("data-served"),
	};
	await settle();
	const links = page.locator(
		'.screen[data-screen="jogadores"] a[data-route="jogador"]:visible',
	);
	result.players = await links.count();
	assert(result.players > 0 && result.players <= 40);
	await record("directory-cold");
	await links.first().click();
	await page.waitForFunction(() =>
		document.querySelector(".shell-screen:not([hidden]) .screen")?.getAttribute(
			"data-screen",
		) === "jogador"
	);
	await settle();
	const profile = page.url();
	assert(page.url().includes("/jogador/"));
	await record("profile-warm");
	await page.goBack();
	await settle();
	assert.equal(await links.count(), result.players);
	await record("directory-return");
	await context.setOffline(true);
	assert.equal(await links.count(), result.players);
	await record("offline-in-place");
	await context.setOffline(false);
	await settle();
	await record("reconnect");
	await page.goto(profile, { waitUntil: "domcontentloaded" });
	await settle();
	await record("profile-cold");
	await page.goto(base + "/jogadores", { waitUntil: "domcontentloaded" });
	await settle();
	requests = [];
	await page.locator("#players-directory-q").fill("Viveros");
	await page.waitForFunction(() =>
		[...document.querySelectorAll(
			'.screen[data-screen="jogadores"] a[data-route="jogador"]',
		)].some((el) => el.textContent?.includes("Viveros"))
	);
	await settle();
	await record("directory-search");
	await page.locator('.screen[data-screen="jogadores"] a[data-route="jogador"]')
		.filter({ hasText: "Viveros" }).first().click();
	await page.waitForFunction(() =>
		document.querySelector(".shell-screen:not([hidden]) .screen")?.getAttribute(
			"data-screen",
		) === "jogador"
	);
	await settle();
	await record("viveros-profile");
	const goals = await page.locator(
		'.shell-screen:not([hidden]) [data-live="goal"]',
	).count();
	assert(goals > 1, "the seeded profile must exercise nested goal regions");
	const goalSubsets = result["viveros-profile"].reads.filter((r: any) =>
		r.kind === "subset" && r.table === "goal"
	);
	assert(
		goalSubsets.length <= 1,
		`nested goals issued ${goalSubsets.length} subset requests`,
	);
	result.goalFanout = { regions: goals, subsets: goalSubsets.length };
	await page.locator(
		'.shell-screen:not([hidden]) a[data-route="equipe-campeonato"]',
	).first().click();
	await page.locator(".position-odds-graph svg").first().waitFor({
		timeout: 90000,
	});
	await settle();
	const charts = await page.locator(".position-odds-graph").count();
	result.oddsFolds = await page.locator(
		'[data-on-mutation="position-odds-source"], [data-on-mutation="position-odds-fold"]',
	).count();
	assert(charts > 0);
	assert.equal(
		result.oddsFolds,
		2 * charts,
		"one source fold and one inspection fold own each chart",
	);
	await record("team-odds");
	const config = await page.evaluate(() =>
		JSON.parse(document.getElementById("pronto-assets")!.textContent!).imports
	);
	result.modules = Object.fromEntries(
		Object.entries(config).filter(([k]) =>
			/\/(data-sync|shell|revalidation|acquisition|mecha-client)\.js$/.test(k)
		),
	);
	assert.deepEqual(errors, []);
	result.status = "passed";
} catch (e) {
	result.status = "failed";
	result.failure = String(e);
	result.failedAt = {
		url: page.url(),
		banner: await page.locator("[data-shell-error]").allTextContents(),
	};
	console.error(JSON.stringify({ ...result, errors, requests }));
	await page.screenshot({ path: out + "/failure.png", fullPage: true });
	throw e;
} finally {
	result.errors = errors;
	await Deno.writeTextFile(
		out + "/results.json",
		JSON.stringify(result, null, 2),
	);
	await browser.close();
	await door.close();
}
