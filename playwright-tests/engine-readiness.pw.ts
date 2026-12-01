import assert from "node:assert/strict";
import { chromium } from "npm:playwright@1.65.1";
import { localOrigin, presented, prontoReady } from "../test/engine-confidence/readiness.ts";

Deno.test("host journeys cannot target a deployed app", () => {
	assert.equal(
		localOrigin("https://localhost:1234/"),
		"https://localhost:1234",
	);
	assert.equal(localOrigin("https://caddy:8443"), "https://caddy:8443");
	assert.throws(() => localOrigin("https://snapcards.example"));
	assert.throws(() => localOrigin("https://localhost.example"));
});

Deno.test("settled data does not certify visible presentation", async () => {
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		await page.setContent(
			'<main><div class="shell-screen" style="opacity:0"><section class="screen">Ready rows</section></div></main>',
		);
		await page.evaluate(() => {
			Object.assign(globalThis, {
				__prontoBusy: () => ({ regions: 0, waits: 0 }),
			});
		});
		assert.equal(await page.evaluate(prontoReady), true);
		assert.equal(await page.evaluate(presented), false);
		await page.locator(".shell-screen").evaluate((el) =>
			el.removeAttribute("style")
		);
		assert.equal(await page.evaluate(presented), true);
		await page.locator("main").evaluate((el) => el.style.visibility = "hidden");
		assert.equal(await page.evaluate(presented), false);
	} finally {
		await browser.close();
	}
});
