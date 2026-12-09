import { chromium } from "npm:playwright@1.65.1";
import assert from "node:assert/strict";
import {
	localOrigin,
	navigationTransport,
	presented,
	prontoReady,
} from "./readiness.ts";

const base = localOrigin(Deno.args[0]),
	out = Deno.args[1],
	container = Deno.args[2];
assert(
	out && /^renderer-gates-[a-z0-9-]+$/.test(container),
	"Pass evidence directory and isolated renderer-gates container",
);
await Deno.mkdir(out, { recursive: true });
async function sql(statement: string) {
	const result = await new Deno.Command("docker", {
		args: [
			"exec",
			container,
			"psql",
			"-v",
			"ON_ERROR_STOP=1",
			"-U",
			"postgres",
			"-d",
			"golaberto",
			"-Atc",
			statement,
		],
		stderr: "inherit",
	}).output();
	assert(result.success, "isolated database command failed");
	return new TextDecoder().decode(result.stdout).trim();
}
const browser = await chromium.launch({
	args: ["--ignore-certificate-errors"],
});
const context = await browser.newContext({ ignoreHTTPSErrors: true });
const page = await context.newPage();
page.setDefaultTimeout(30000);
const result: Record<string, unknown> = {};
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
const reads: Record<string, unknown>[] = [];
const captures: Promise<void>[] = [];
page.on("response", (response) => {
	const url = new URL(response.url());
	if (
		!/\/crud\/(team_odds_progress|position_chance|team_game)/.test(
			url.pathname,
		) &&
		!["position_chance", "team_odds_progress"].includes(
			url.searchParams.get("table") ?? "",
		)
	) return;
	const read: Record<string, unknown> = {
		path: url.pathname + url.search,
		status: response.status(),
	};
	reads.push(read);
	captures.push(
		response.text().then((body) => {
			read.body = body;
		}, (error) => {
			read.bodyError = String(error);
		}),
	);
});
let restore: string | undefined;
let release = () => {};
const fixture = async () =>
	JSON.parse(
		await sql(`select json_build_object(
 'groups', (select count(*) from team_group where team_id='07000000-0000-4000-8000-000000000003' and group_id='04000000-0000-4000-8000-000000000001'),
 'positions', (select count(*) from position_chance where team_id='07000000-0000-4000-8000-000000000003' and group_id='04000000-0000-4000-8000-000000000001'),
 'history', (select count(*) from team_odds_progress where team_id='07000000-0000-4000-8000-000000000003' and group_id='04000000-0000-4000-8000-000000000001'),
 'games', (select count(*) from team_game where team_id='07000000-0000-4000-8000-000000000003'))`),
	);
try {
	result.fixture = await fixture();
	assert(
		Object.values(result.fixture as Record<string, number>).every((n) => n > 0),
		"isolated Golaberto fixture has not populated the team and odds projections",
	);
	await page.goto(base + "/jogador/k-viveros", {
		waitUntil: "domcontentloaded",
	});
	result.protocol = await page.evaluate(navigationTransport);
	assert(["h2", "h3"].includes(String(result.protocol)));
	await page.waitForFunction(prontoReady, null, { timeout: 90000 });
	const goal = page.locator(
		'.shell-screen:not([hidden]) [data-live="goal"] li[data-id]',
	).first();
	const id = await goal.getAttribute("data-id");
	assert(id && /^[0-9a-f-]{36}$/.test(id));
	const original = Number(
		await sql(`select minute from goal where id='${id}'`),
	);
	assert(Number.isInteger(original));
	const changed = original === 119 ? 118 : 119;
	const minute = goal.locator('[data-text="{minute}"]');
	const before = await minute.textContent();
	restore = `update goal set minute=${original} where id='${id}'`;
	await context.setOffline(true);
	await sql(`update goal set minute=${changed} where id='${id}'`);
	assert.equal(
		await minute.textContent(),
		before,
		"the offline tab retains its last value",
	);
	const at = Date.now();
	await context.setOffline(false);
	await page.waitForFunction(
		({ id, changed }) =>
			[...document.querySelectorAll(
				`[data-live="goal"] li[data-id="${id}"] [data-text="{minute}"]`,
			)].some((el) => el.textContent === String(changed)),
		{ id, changed },
		{ timeout: 60000 },
	);
	result.reconnect = {
		actualServerUpdateDelivered: true,
		elapsedMs: Date.now() - at,
	};
	await sql(restore);
	restore = undefined;
	await page.waitForFunction(
		({ id, original }) =>
			[...document.querySelectorAll(
				`[data-live="goal"] li[data-id="${id}"] [data-text="{minute}"]`,
			)].some((el) => el.textContent === String(original)),
		{ id, original },
		{ timeout: 60000 },
	);
	const previous = page.url();
	let held = 0;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route(/\/(crud\/|electric\/)/, async (route) => {
		held++;
		await gate;
		await route.continue();
	});
	await page.locator(
		'.shell-screen:not([hidden]) a[data-route="equipe-campeonato"]',
	).first().click();
	await page.locator("[data-shell-error]").waitFor({ timeout: 25000 });
	const banner = await page.locator("[data-shell-error]").innerText();
	assert(
		held > 0 && banner.includes("15 seconds"),
		"delayed data reaches the documented navigation deadline",
	);
	await page.waitForURL(previous);
	release();
	await page.unrouteAll({ behavior: "wait" });
	await page.waitForFunction(prontoReady, null, { timeout: 60000 });
	assert.equal(
		page.url(),
		previous,
		"late data cannot commit the expired destination",
	);
	result.delayedNavigation = {
		heldReads: held,
		deadlineReported: true,
		previousScreenRestored: true,
	};
	await page.locator(
		'.shell-screen:not([hidden]) a[data-route="equipe-campeonato"]',
	).first().click();
	await page.locator(".shell-screen:not([hidden]) .position-odds-graph svg")
		.first().waitFor({ timeout: 60000 });
	await page.waitForFunction(prontoReady, null, { timeout: 60000 });
	assert(page.url().includes("/equipe/"));
	assert.equal(await page.locator("[data-shell-error]").count(), 0);
	result.retry = { chartRendered: true, errorCleared: true };
	const fresh = await browser.newContext({
		ignoreHTTPSErrors: true,
		locale: "pt-BR",
	});
	const team = await fresh.newPage();
	const slug = await sql(
		"select slug from team where id='07000000-0000-4000-8000-000000000003'",
	);
	assert(slug && !slug.includes("\n"));
	const freshTeam: Record<string, unknown> = { url: base + "/equipe/" + slug };
	result.freshTeam = freshTeam;
	team.on("pageerror", (error) => errors.push(error.message));
	team.on("requestfailed", (request) => {
		if (request.resourceType() === "document") {
			freshTeam.documentFailure = request.failure()?.errorText;
		}
	});
	try {
		const started = Date.now();
		const response = await team.goto(String(freshTeam.url), {
			waitUntil: "domcontentloaded",
			timeout: 30000,
		});
		assert.equal(response?.status(), 200);
		assert(["h2", "h3"].includes(await team.evaluate(navigationTransport)));
		assert(/<[^>]+\bdata-served(?:\s|=|>)/.test(await response!.text()));
		freshTeam.documentCompletedMs = Date.now() - started;
		await team.waitForFunction(prontoReady, null, { timeout: 90000 });
		await team.waitForFunction(presented, null, { timeout: 15000 });
		await team.locator(".shell-screen:not([hidden]) .team-chart svg").first()
			.waitFor({ timeout: 30000 });
		assert.equal(await team.locator("[data-shell-error]").count(), 0);
		freshTeam.chartRendered = true;
		await team.screenshot({ path: out + "/fresh-team.png" });
	} finally {
		await fresh.close();
	}
	assert.deepEqual(errors, []);
	result.status = "passed";
} catch (error) {
	result.status = "failed";
	result.failure = String(error);
	result.url = page.url();
	result.dom = await page.evaluate(() => ({
		busy: (globalThis as any).__prontoBusy?.(),
		pending: document.querySelectorAll('[data-pending="true"]').length,
		sources: [...document.querySelectorAll(".team-odds-source")].map((el) =>
			el.outerHTML
		),
	}));
	result.fixtureAtFailure = await fixture();
	result.banner = await page.locator("[data-shell-error]").allTextContents();
	await page.screenshot({
		path: out + "/stability-failure.png",
		fullPage: true,
	});
	throw error;
} finally {
	release();
	try {
		if (restore) await sql(restore);
	} finally {
		await browser.close();
		await Promise.all(captures);
		result.errors = errors;
		result.reads = reads;
		await Deno.writeTextFile(
			out + "/stability.json",
			JSON.stringify(result, null, 2) + "\n",
		);
	}
}
