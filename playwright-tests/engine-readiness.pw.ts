import assert from "node:assert/strict";
import { until, visualAssetsReady } from "../test/browser-wait.ts";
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

Deno.test("browser waits keep changes during a read and wake on settlement without a DOM mutation", async () => {
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		await page.setContent('<main class="shell-screen"><section class="screen"></section></main>');
		await page.evaluate(() => {
			globalThis.requestAnimationFrame = () => { throw Error("frame polling"); };
			Object.assign(globalThis, { __prontoBusy: () => ({ regions: 1, waits: 0 }) });
		});
		let reads = 0;
		await until(page, async () => {
			const ready = await page.evaluate(prontoReady);
			if (++reads === 1) {
				await page.evaluate(() => {
					Object.assign(globalThis, { __prontoBusy: () => ({ regions: 0, waits: 0 }) });
					const runtime = globalThis as unknown as { __prontoProgress: EventTarget };
					runtime.__prontoProgress.dispatchEvent(new Event("change"));
				});
			}
			return ready;
		}, { timeout: 2000 });
		assert.equal(reads, 2);
		reads = 0;
		await assert.rejects(until(page, () => {
			reads++;
			return Promise.resolve(false);
		}, { label: "silent page", timeout: 150 }), /silent page/);
		assert.equal(reads, 1);
	} finally {
		await browser.close();
	}
});

Deno.test("late image loads and Web Animations wake visual checks", async () => {
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		const image = Promise.withResolvers<void>();
		await page.route("http://fixture.test/image", async (route) => {
			await image.promise;
			await route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
		});
		await page.evaluate(() => {
			const img = document.body.appendChild(new Image());
			img.src = "http://fixture.test/image";
		});
		await until(page, async () => {
			const ready = await page.evaluate(visualAssetsReady);
			image.resolve();
			return ready;
		}, { timeout: 2000 });
		await page.evaluate(() => document.body.animate({ opacity: [0, 1] }, 60_000).ready.then(() => true));
		await until(page, async () => {
			const ready = await page.evaluate(visualAssetsReady);
			if (!ready) await page.evaluate(() => document.getAnimations()[0].finish());
			return ready;
		}, { timeout: 2000 });
	} finally {
		await browser.close();
	}
});

Deno.test("browser waits reattach after navigation and preserve predicate errors", async () => {
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		await page.route("http://fixture.test/**", (route) => route.fulfill({ body: "next" }));
		await until(page, async () => {
			if (page.url() !== "about:blank") return true;
			await page.goto("http://fixture.test/next");
			return false;
		}, { timeout: 2000 });
		await assert.rejects(until(page, async () => {
			await page.reload();
			throw Error("oracle failed");
		}), /oracle failed/);
	} finally {
		await browser.close();
	}
});
