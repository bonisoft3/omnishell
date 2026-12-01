import { chromium } from "npm:playwright@1.65.1";
import assert from "node:assert/strict";
import { localOrigin, navigationTransport, prontoReady } from "./readiness.ts";

const base = localOrigin(Deno.args[0]);
const out = Deno.args[1];
assert(out, "Pass an evidence directory");
await Deno.mkdir(out, { recursive: true });
const browser = await chromium.launch({
	args: ["--ignore-certificate-errors"],
});
const context = await browser.newContext({ ignoreHTTPSErrors: true });
const page = await context.newPage();
page.setDefaultTimeout(30000);
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
const result: Record<string, unknown> = {};
const session = () =>
	page.evaluate(() => {
		const { user } = JSON.parse(localStorage.getItem("pronto-token")!);
		return { id: user.id, guest: Boolean(user.guest) };
	});
async function ready() {
	await page.waitForFunction(prontoReady, null, { timeout: 60000 });
}
async function signIn() {
	const strip = page.locator("body > nav .shell-signin").first();
	if (await strip.isVisible()) await strip.click();
	else await page.locator(".library-shell #btn-top-login").click();
	await page.locator(".library-shell #btn-auth-passkey").click();
	await page.locator('body > nav .shell-me[data-auth="user"] .shell-signout')
		.waitFor({ timeout: 30000 });
	await ready();
}
try {
	await page.goto(base, { waitUntil: "domcontentloaded" });
	result.protocol = await page.evaluate(navigationTransport);
	assert(["h2", "h3"].includes(String(result.protocol)));
	await ready();
	await page.locator(".card-set-item").first().waitFor();
	await page.waitForFunction(
		() =>
			[...document.images].filter((img) =>
				img.loading !== "lazy" || img.getBoundingClientRect().top < innerHeight
			).every((img) => img.complete && img.naturalWidth > 0),
		null,
		{ timeout: 30000 },
	);
	result.images = await page.evaluate(() =>
		[...document.images].filter((img) => img.complete && img.naturalWidth > 0)
			.length
	);
	const card = page.locator(".card-set-item").first();
	const id = await card.getAttribute("data-id");
	assert(id);
	await card.locator(".fav-arm.when-unset .btn-fav").click();
	await card.locator(".fav-arm.when-set .btn-fav").waitFor();
	const guest = await session();
	const cdp = await context.newCDPSession(page);
	await cdp.send("WebAuthn.enable");
	await cdp.send("WebAuthn.addVirtualAuthenticator", {
		options: {
			protocol: "ctap2",
			transport: "internal",
			hasResidentKey: true,
			hasUserVerification: true,
			isUserVerified: true,
		},
	});
	await signIn();
	const member = await session();
	assert.equal(member.guest, false);
	const selected = page.locator(`.card-set-item[data-id="${id}"]`);
	await selected.locator(".fav-arm.when-set .btn-fav").waitFor();
	await page.locator("body > nav .shell-signout").first().click();
	await page.waitForFunction(() =>
		JSON.parse(localStorage.getItem("pronto-token") ?? "{}").user?.guest ===
			true
	);
	await ready();
	const nextGuest = await session();
	assert.notEqual(nextGuest.id, member.id);
	await selected.locator(".fav-arm.when-unset .btn-fav").waitFor();
	await signIn();
	assert.deepEqual(await session(), member);
	await selected.locator(".fav-arm.when-set .btn-fav").waitFor();
	result.identity = {
		guestPromoted: guest.id === member.id,
		signedOutReaderIsDistinct: true,
		privateFavoriteAbsentAfterSignout: true,
		originalMemberAndFavoriteRestored: true,
	};
	assert.deepEqual(errors, []);
	result.status = "passed";
	await page.screenshot({ path: out + "/member-return.png" });
} catch (error) {
	result.status = "failed";
	result.failure = String(error);
	result.url = page.url();
	await page.screenshot({ path: out + "/failure.png" });
	throw error;
} finally {
	result.errors = errors;
	await Deno.writeTextFile(
		out + "/identity.json",
		JSON.stringify(result, null, 2) + "\n",
	);
	await browser.close();
}
