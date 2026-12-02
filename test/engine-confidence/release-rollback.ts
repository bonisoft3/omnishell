import { chromium, type Page } from "npm:playwright@1.65.1";
import assert from "node:assert/strict";
import * as path from "node:path";
import {
	startWorker,
	type Worker,
} from "../../../../libraries/mecha/packages/pglite-workerd/wrangler-dev.ts";
import { load } from "../../../../libraries/mecha/packages/pglite-workerd/load.ts";
import {
	prepareRollback,
	verifyArchive,
} from "../../../pronto/bundle/edge-release.ts";
import { navigationTransport, prontoReady } from "./readiness.ts";

const [before, after, evidence] = Deno.args.slice(0, 3).map((p) =>
	path.resolve(p)
);
assert(before && after && evidence && before !== after);
const control = Deno.args[3] === "upgrade" ? undefined : Deno.args[3];
const seed = path.resolve(Deno.args[4] ?? after);
assert(control === undefined || control === "before" || control === "after");

const root = path.resolve(import.meta.dirname!, "../../../..");
await Deno.mkdir(evidence);
const active = await Deno.makeTempDir({ prefix: "renderer-rollback-active-" });
const registry = await Deno.makeTempDir({
	prefix: "renderer-rollback-registry-",
});
Deno.env.set("WRANGLER_REGISTRY_PATH", registry);
const base = "https://localhost:58645";
const proxy = "renderer-rollback-proxy";
const secret = crypto.randomUUID();
const rollback = path.join(evidence, "rollback");
const forward = path.join(evidence, "forward");
await prepareRollback(before, after, rollback);
await prepareRollback(after, before, forward);
const initial = control === "after" ? forward : rollback;
const result: Record<string, unknown> = {
	mode: control ? `control-${control}` : "upgrade-rollback",
	phases: [],
};
const errors: string[] = [];
const reads: unknown[] = [];
const captures: Promise<void>[] = [];
const browser = await chromium.launch({
	args: ["--ignore-certificate-errors"],
});
const context = await browser.newContext({ ignoreHTTPSErrors: true });
context.on("response", (response) => {
	const url = new URL(response.url());
	if (
		!url.pathname.startsWith("/electric/") && !url.pathname.startsWith("/crud/")
	) return;
	const entry: Record<string, unknown> = {
		at: Date.now(),
		url: url.pathname + url.search,
		status: response.status(),
		edgeCache: response.headers()["x-edge-cache"],
	};
	reads.push(entry);
	if (
		url.pathname === "/crud/favorite" ||
		url.searchParams.get("table") === "favorite"
	) {
		captures.push(
			response.text().then((body) => {
				entry.body = body;
			}, (error) => {
				entry.bodyError = String(error);
			}),
		);
	}
});
context.on("page", (p) => {
	p.setDefaultTimeout(30000);
	p.on("pageerror", (e) => errors.push(e.message));
});
let worker: Worker | undefined;
const renderers: Worker[] = [];
let proxyCreated = false;
async function docker(args: string[]) {
	const r = await new Deno.Command("docker", {
		args,
		stdout: "piped",
		stderr: "inherit",
	}).output();
	assert(r.success, `docker ${args[0]} failed`);
}
async function configure(directory: string) {
	const config = JSON.parse(
		await Deno.readTextFile(path.join(directory, "wrangler.jsonc")),
	);
	assert(
		config.durable_objects.bindings.some((b: any) =>
			b.name === "CLUSTER" && !b.script_name
		),
		"Rehearsal requires the same embedded Cluster layout",
	);
	// This local rehearsal exercises no AI calls or remote bindings.
	delete config.ai;
	config.name = "snapcards";
	config.main = path.resolve(directory, config.main);
	if (config.base_dir) {
		config.base_dir = path.resolve(directory, config.base_dir);
	}
	config.assets.directory = path.resolve(directory, config.assets.directory);
	config.dev = { host: "localhost:58645", upstream_protocol: "https" };
	if (config.alias) {
		config.alias = Object.fromEntries(
			Object.entries(config.alias).map((
				[k, v],
			) => [
				k,
				String(v).startsWith(".") ? path.resolve(directory, String(v)) : v,
			]),
		);
	}
	await Deno.writeTextFile(
		path.join(active, "wrangler.jsonc"),
		JSON.stringify(config, null, 2),
	);
}
async function pointProxy() {
	assert(worker);
	const port = new URL(worker.origin).port;
	await Deno.writeTextFile(
		path.join(active, "Caddyfile"),
		`{
 auto_https disable_redirects
}
${base} {
 tls /tmp/localhost.pem /tmp/localhost-key.pem
 reverse_proxy host.docker.internal:${port} {
  flush_interval -1
 }
}
`,
	);
	await docker([
		"cp",
		path.join(active, "Caddyfile"),
		`${proxy}:/tmp/Caddyfile`,
	]);
}
async function switchTo(directory: string) {
	await worker!.stop();
	worker = undefined;
	await configure(directory);
	worker = await startWorker(
		new URL(`file://${active}/wrangler.jsonc`),
		path.join(evidence, "database-state"),
	);
	await pointProxy();
	await docker([
		"exec",
		proxy,
		"/usr/bin/caddy",
		"reload",
		"--config",
		"/tmp/Caddyfile",
		"--adapter",
		"caddyfile",
	]);
}
async function ready(page: Page) {
	await page.waitForFunction(prontoReady, null, { timeout: 90000 });
}
async function manifest(page: Page) {
	return await page.evaluate(() =>
		JSON.parse(document.getElementById("pronto-assets")!.textContent!)
			.imports as Record<string, string>
	);
}
async function session(page: Page) {
	return await page.evaluate(() =>
		JSON.parse(localStorage.getItem("pronto-token")!).user.id as string
	);
}
async function favorite(page: Page, id: string, expected: boolean) {
	const card = page.locator(`.card-set-item[data-id="${id}"]`);
	const selected = card.locator(".fav-arm.when-set .btn-fav");
	if (await selected.isVisible() !== expected) {
		await card.locator(
			expected ? ".fav-arm.when-unset .btn-fav" : ".fav-arm.when-set .btn-fav",
		).click();
	}
	await card.locator(
		expected ? ".fav-arm.when-set .btn-fav" : ".fav-arm.when-unset .btn-fav",
	).waitFor();
	const deadline = Date.now() + 30000;
	while (true) {
		const confirmed = await page.evaluate(async ({ id, expected }) => {
			const s = JSON.parse(localStorage.getItem("pronto-token")!);
			const response = await fetch(
				`/crud/favorite?select=id&deleted_at=is.null&user_id=eq.${
					encodeURIComponent(s.user.id)
				}&deck_id=eq.${encodeURIComponent(id)}`,
				{
					headers: { Authorization: `Bearer ${s.token}` },
					cache: "no-store",
				},
			);
			if (!response.ok) {
				throw Error(`confirmed favorite read: ${response.status}`);
			}
			return ((await response.json()).length > 0) === expected;
		}, { id, expected });
		if (confirmed) break;
		assert(
			Date.now() < deadline,
			"Favorite did not reach confirmed server state",
		);
		await new Promise((resolve) => setTimeout(resolve, 500));
	}
}
async function count(page: Page, id: string, expected: number) {
	await page.bringToFront();
	await page.waitForFunction(({ id, expected }) => {
		const row = (globalThis as any).__mechaClient.collections.deck_stats.get(
			id,
		);
		const counts = document.querySelectorAll(
			`.card-set-item[data-id="${id}"] .fav-count`,
		);
		return row?.favorite_count === expected && counts.length > 0 &&
			Array.from(counts).every((el) =>
				el.textContent?.trim() === String(expected)
			);
	}, { id, expected });
}
async function indicator(page: Page, id: string, expected: boolean) {
	await page.locator(
		`.card-set-item[data-id="${id}"] .fav-arm.${
			expected ? "when-set" : "when-unset"
		} .btn-fav`,
	).waitFor();
}
async function navigate(page: Page, id: string) {
	await page.locator(`.card-set-item[data-id="${id}"] .cover-canvas`).click();
	const route = `/explore/${id}`;
	await page.waitForURL(
		(url) => url.pathname === route || url.pathname.startsWith(route + "/"),
		{ waitUntil: "domcontentloaded" },
	);
	await ready(page);
	await page.goBack({ waitUntil: "domcontentloaded" });
	await ready(page);
}
async function verifyAssets(directory: string) {
	const manifest = await verifyArchive(directory);
	const urls = Object.keys(manifest.files).filter((name) =>
		name.startsWith("public/") && path.basename(name).startsWith("_immutable-")
	).map((name) =>
		"/" + name.slice(7).split("/").map(encodeURIComponent).join("/")
	);
	for (let i = 0; i < urls.length; i += 8) {
		await Promise.all(
			urls.slice(i, i + 8).map(async (url) => {
				const response = await context.request.get(base + url);
				assert.equal(response.status(), 200, url);
				const digest = [
					...new Uint8Array(
						await crypto.subtle.digest(
							"SHA-256",
							new Uint8Array(await response.body()),
						),
					),
				].map((n) => n.toString(16).padStart(2, "0")).join("");
				assert.equal(digest, /_immutable-([a-f0-9]{64})-/.exec(url)?.[1], url);
				await response.dispose();
			}),
		);
	}
	return urls.length;
}
try {
	await Deno.writeTextFile(
		path.join(active, ".dev.vars"),
		`JWT_SECRET=${crypto.randomUUID()}\nIMPORT_TOKEN=${secret}\nORIGIN=${base}\n`,
	);
	for (
		const directory of control
			? [control === "after" ? after : before]
			: [before, after]
	) {
		renderers.push(
			await startWorker(
				new URL(`file://${directory}/renderer.jsonc`),
				path.join(evidence, `renderer-${renderers.length}`),
			),
		);
	}
	await configure(initial);
	worker = await startWorker(
		new URL(`file://${active}/wrangler.jsonc`),
		path.join(evidence, "database-state"),
	);
	for await (const file of Deno.readDir(path.join(seed, "seed-blobs"))) {
		assert(file.isFile);
		const response = await fetch(
			`${worker.origin}/import/blob/seed/${file.name}`,
			{
				method: "PUT",
				headers: {
					Authorization: `Bearer ${secret}`,
					"Content-Type": "image/webp",
				},
				body: await Deno.readFile(path.join(seed, "seed-blobs", file.name)),
			},
		);
		assert(response.ok, `seed blob: ${response.status}`);
		await response.body?.cancel();
	}
	await load(
		path.join(seed, "pgdata"),
		(route, init) =>
			fetch(`${worker!.origin}/import/${route}`, {
				...init,
				headers: { Authorization: `Bearer ${secret}` },
			}),
	);
	await docker([
		"create",
		"--name",
		proxy,
		"-p",
		"127.0.0.1:58645:58645",
		"--entrypoint",
		"/usr/bin/caddy",
		"renderer-rc-golaberto:local",
		"run",
		"--config",
		"/tmp/Caddyfile",
		"--adapter",
		"caddyfile",
	]);
	proxyCreated = true;
	for (const name of ["localhost.pem", "localhost-key.pem"]) {
		await docker([
			"cp",
			path.join(root, "apps/snapcards/.certs", name),
			`${proxy}:/tmp/${name}`,
		]);
	}
	await pointProxy();
	await docker(["start", proxy]);
	let listening = false;
	for (let i = 0; i < 100; i++) {
		const status = await new Deno.Command("docker", {
			args: ["logs", proxy],
		}).output();
		assert(status.success, "Cannot read proxy startup logs");
		const logs = new TextDecoder().decode(status.stdout) +
			new TextDecoder().decode(status.stderr);
		if (logs.includes("serving initial configuration")) {
			listening = true;
			break;
		}
		await new Promise((r) => setTimeout(r, 100));
	}
	assert(listening, "TLS proxy did not start");
	const oldTab = await context.newPage();
	await oldTab.goto(base + "/?rehearsal=before", {
		waitUntil: "domcontentloaded",
	});
	await ready(oldTab);
	assert(["h2", "h3"].includes(await oldTab.evaluate(navigationTransport)));
	const oldMap = await manifest(oldTab);
	const id = await oldTab.locator(".card-set-item").first().getAttribute(
		"data-id",
	);
	assert(id);
	await favorite(oldTab, id, true);
	const user = await session(oldTab);
	await count(oldTab, id, 1);
	(result.phases as unknown[]).push({
		phase: "before",
		confirmedFavorite: true,
		assets: await verifyAssets(initial),
	});
	if (!control) await switchTo(forward);
	const popup = oldTab.waitForEvent("popup");
	await oldTab.evaluate((url) => window.open(url), base + "/?rehearsal=after");
	const newTab = await popup;
	await ready(newTab);
	assert.equal(await session(newTab), user);
	const newMap = await manifest(newTab);
	if (!control) {
		assert.notEqual(
			newMap["/omnishell/interpreter/vendor/mecha-client.js"],
			oldMap["/omnishell/interpreter/vendor/mecha-client.js"],
		);
	}
	await count(newTab, id, 1);
	await favorite(newTab, id, false);
	await count(oldTab, id, 0);
	await navigate(oldTab, id);
	await indicator(oldTab, id, false);
	await favorite(oldTab, id, true);
	await count(newTab, id, 1);
	await navigate(newTab, id);
	await indicator(newTab, id, true);
	(result.phases as unknown[]).push({
		phase: "after",
		bothTabsNavigate: true,
		bothTabsConfirmWrites: true,
		liveCountPropagates: true,
		serverIndicatorRefreshesOnNavigation: true,
		assets: await verifyAssets(control ? initial : forward),
	});
	if (!control) await switchTo(rollback);
	await favorite(oldTab, id, false);
	await count(newTab, id, 0);
	await navigate(newTab, id);
	await indicator(newTab, id, false);
	await favorite(newTab, id, true);
	await count(oldTab, id, 1);
	await navigate(oldTab, id);
	await indicator(oldTab, id, true);
	(result.phases as unknown[]).push({
		phase: "rollback",
		bothTabsNavigate: true,
		bothTabsConfirmWrites: true,
		liveCountPropagates: true,
		serverIndicatorRefreshesOnNavigation: true,
		assets: await verifyAssets(control ? initial : rollback),
	});
	await newTab.screenshot({ path: path.join(evidence, "after-rollback.png") });
	assert.deepEqual(errors, []);
	result.status = "passed";
} catch (error) {
	result.status = "failed";
	result.failure = String(error);
	result.pages = await Promise.all(
		context.pages().map((page) =>
			page.evaluate(() => ({
				url: location.href,
				visibility: document.visibilityState,
				favoriteRows: Array.from(
					(globalThis as any).__mechaClient?.collections?.favorite?.values() ??
						[],
				),
				busy: (globalThis as any).__prontoBusy?.(),
				pending: document.querySelectorAll('[data-pending="true"]').length,
				probes: Array.from(document.querySelectorAll(".fav-probe")).map(
					(el) => ({
						id: el.closest("[data-id]")?.getAttribute("data-id"),
						html: el.innerHTML,
					}),
				),
			}))
		),
	);
	for (const [i, page] of context.pages().entries()) {
		await page.screenshot({ path: path.join(evidence, `failure-${i}.png`) });
	}
	throw error;
} finally {
	result.errors = errors;
	result.reads = reads;
	await browser.close();
	await Promise.all(captures);
	if (worker) await worker.stop();
	for (const renderer of renderers) await renderer.stop();
	if (proxyCreated) await docker(["rm", "-fv", proxy]);
	await Deno.remove(active, { recursive: true });
	await Deno.remove(registry, { recursive: true });
	await Deno.writeTextFile(
		path.join(evidence, "rollback.json"),
		JSON.stringify(result, null, 2) + "\n",
	);
}
