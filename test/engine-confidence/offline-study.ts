import assert from "node:assert/strict";
import { chromium, type Page } from "npm:playwright@1.65.1";
import { expect } from "npm:@playwright/test@1.65.1";
import { localOrigin } from "./readiness.ts";

const [screen, address, key] = Deno.args;
assert(
	["card", "regras", "arena", "estadio"].includes(screen),
	"Pass card, regras, arena or estadio",
);
if (screen === "card" || screen === "estadio") {
	assert(key, "Pass a deck ID or stadium slug");
}
const paths: Record<string, string> = {
	card: "/en/explore/" + encodeURIComponent(key ?? ""),
	regras: "/regras",
	arena: "/",
	estadio: "/estadio/" + encodeURIComponent(key ?? ""),
};
const entry = localOrigin(address) + paths[screen];
const profile = await Deno.makeTempDir({ prefix: "study-restart-" });
const live = ".shell-screen:not([data-served]):not([hidden])";

async function exercise(page: Page): Promise<string[][]> {
	if (screen === "estadio") {
		const venue = page.locator(live + " article.venue h1");
		await expect(venue).toHaveText(/\S/);
		return [[await venue.innerText()]];
	}
	if (screen === "arena") {
		const hand = page.locator(live + " .seat-row.mine .card");
		await expect(hand).toHaveCount(3);
		const dealt = await hand.evaluateAll((cards) =>
			cards.map(
				(c) => [c.getAttribute("data-round"), c.getAttribute("data-card")],
			)
		);
		assert(
			dealt.every((pair): pair is [string, string] => Boolean(pair[0] && pair[1])),
			"Expected a dealt hand",
		);
		return dealt;
	}
	if (screen === "regras") {
		const rules = page.locator(live + ' [data-screen="regras"]');
		await rules.locator("#nav-btn-argentino").click();
		await expect(rules.locator("#tab-argentino")).toBeChecked();
		return [];
	}
	const card = page.locator(live + ' [data-screen="card"]');
	const visited: string[][] = [];
	for (let index = 0; index < 3; index++) {
		const face = card.locator(".card-front");
		await expect(face).toHaveAttribute("data-front", /\S/);
		const word = await face.getAttribute("data-front");
		assert(word);
		const picture = card.locator("#card-flip-visual img").first();
		await expect.poll(() =>
			picture.evaluate((img: HTMLImageElement) => img.naturalWidth)
		).toBeGreaterThan(0);
		visited.push([
			page.url(),
			word,
			await picture.evaluate((img: HTMLImageElement) => img.currentSrc),
		]);
		await card.locator("#card-flip-visual").click();
		await expect(card.locator(".flashcard-frame")).toHaveAttribute(
			"data-flipped",
			"yes",
		);
		if (index < 2) {
			await card.locator("#btn-next").click();
			await expect(face).not.toHaveAttribute("data-front", word);
		}
	}
	return visited;
}

try {
	let first = entry;
	let baseline: Awaited<ReturnType<typeof exercise>> = [];
	const failures: Error[] = [];
	for (
		const [phase, url] of [
			["online", entry],
			["offline-entry", entry],
			...(screen === "card" ? [["offline-card", ""]] : []),
		]
	) {
		const offline = phase !== "online";
		const browser = await chromium.launchPersistentContext(profile, {
			locale: screen === "card" ? "en-US" : "pt-BR",
			offline,
			ignoreHTTPSErrors: true,
			args: ["--ignore-certificate-errors"],
		});
		try {
			const page = await browser.newPage();
			page.setDefaultTimeout(10000);
			await page.goto(url || first, { waitUntil: "domcontentloaded" });
			if (!offline) {
				await page.waitForFunction(() =>
					Boolean(navigator.serviceWorker.controller)
				);
				// Exercise a controlled visit to the redirecting entry as well as its destination.
				await page.goto(entry, { waitUntil: "domcontentloaded" });
				if (screen === "card") {
					await page.locator(live + ' [data-screen="card"] #btn-next')
						.waitFor();
				}
				first = page.url();
			} else {
				console.log(
					phase,
					await page.locator(".shell-screen").first().evaluate((el) => ({
						served: el.hasAttribute("data-served"),
						screen: el.querySelector("[data-screen]")?.getAttribute(
							"data-screen",
						),
						rail: [...el.querySelectorAll(".card-rail-pill")].map((card) =>
							card.getAttribute("data-front")
						),
					})),
				);
			}
			await expect(
				page.locator(live + ` [data-screen="${screen}"]`),
				"shell must adopt the screen",
			).toBeVisible();
			const result = await exercise(page);
			if (offline) assert.deepEqual(result, baseline);
			else baseline = result;
			console.log(phase, "passed", result);
			if (phase === "offline-card") {
				const last = page.url();
				await Promise.all([
					page.waitForEvent("load"),
					browser.setOffline(false),
				]);
				await expect(page.locator(live + " .card-front")).toHaveAttribute(
					"data-front", baseline[2][1],
				);
				assert.equal(page.url(), last);
				await page.locator(live + " #btn-prev").click();
				await expect(page.locator(live + " .card-front")).toHaveAttribute(
					"data-front", baseline[1][1],
				);
				console.log("reconnected at the same card and navigated back");
			}
		} catch (error) {
			if (!offline) throw error;
			failures.push(new Error(phase, { cause: error }));
		} finally {
			await browser.close();
		}
	}
	if (failures.length) {
		throw new AggregateError(failures, "Offline interaction failures");
	}
} finally {
	await Deno.remove(profile, { recursive: true });
}
