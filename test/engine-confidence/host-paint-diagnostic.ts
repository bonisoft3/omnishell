import { chromium } from "npm:playwright@1.65.1";
import { localOrigin } from "./readiness.ts";
const origin = localOrigin(Deno.args[0]);
const b = await chromium.launch({ args: ["--ignore-certificate-errors"] });
try {
	for (const variant of ["normal", "no-transition", "no-opacity", "reduced"]) {
		const c = await b.newContext({
			ignoreHTTPSErrors: true,
			reducedMotion: variant === "reduced" ? "reduce" : "no-preference",
			viewport: { width: 390, height: 844 },
		});
		const p = await c.newPage();
		if (variant.startsWith("no-")) {
			await p.addInitScript((v) => {
				addEventListener("DOMContentLoaded", () => {
					const s = document.createElement("style");
					s.textContent = v === "no-transition"
						? ".shell-screen{transition:none!important}"
						: ".shell-screen{opacity:1!important}";
					document.head.append(s);
				});
			}, variant);
		}
		await p.goto(origin + "/");
		await p.waitForFunction(
			() => {
				const s = document.querySelector(".shell-screen");
				return s && !s.hasAttribute("inert") &&
					getComputedStyle(s).opacity === "1";
			},
			{},
			{ timeout: 60000 },
		);
		await p.waitForTimeout(1200);
		console.log(
			variant,
			await p.evaluate(() =>
				performance.getEntriesByType("paint").map((x) => ({
					name: x.name,
					start: x.startTime,
				}))
			),
		);
		await c.close();
	}
} finally {
	await b.close();
}
