import { chromium } from "npm:playwright@1.65.1";
import { expect } from "npm:@playwright/test@1.65.1";
import { localOrigin } from "./readiness.ts";

const url = new URL("/en/about", localOrigin(Deno.args[0])).href;
const profile = await Deno.makeTempDir({ prefix: "snapcards-offline-" });
try {
	for (const offline of [false, true]) {
		const browser = await chromium.launchPersistentContext(profile, {
			locale: "en-US", offline, ignoreHTTPSErrors: true,
		});
		try {
			const page = await browser.newPage();
			await page.goto(url);
			const screen = page.locator('.shell-screen:not([data-served]) [data-screen="about"]');
			const device = screen.locator(".device-scope");
			await expect(device).toHaveAttribute("data-theme", offline ? "dark" : "auto");
			const next = offline ? "light" : "dark";
			await screen.locator("#theme-" + next).click();
			await expect(device).toHaveAttribute("data-theme", next);
			if (!offline) {
				await expect.poll(() => page.evaluate(async () =>
					Boolean(await (await caches.open("pronto-entries-v2")).match(location.href))
				)).toBe(true);
			}
			const images = await screen.locator("img").evaluateAll((nodes: HTMLImageElement[]) =>
				nodes.map(node => ({ url: node.currentSrc, loaded: node.naturalWidth > 0 }))
			);
			console.log(JSON.stringify({ url, offline, theme: next, images }));
		} finally {
			await browser.close();
		}
	}
} finally {
	await Deno.remove(profile, { recursive: true });
}
