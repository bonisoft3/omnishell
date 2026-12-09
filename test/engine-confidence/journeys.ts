/// <reference lib="dom" />
import { chromium, type Page } from "npm:playwright@1.65.1";
const [app, base, label, out, runsText = "1"] = Deno.args;
if (!["realworld", "truco"].includes(app) || !base || !label || !out) {
	throw Error("app base label output [runs] required");
}
const runs = Number(runsText);
if (!Number.isSafeInteger(runs) || runs < 1) throw Error("invalid runs");
await Deno.mkdir(out, { recursive: true });
const browser = await chromium.launch();
const results: any[] = [];
const active = ".shell-screen:not([hidden]):not([inert]):not([data-entering])";
async function ready(p: Page, screen: string) {
	await p.waitForFunction(
		({ active, screen }) => {
			const root = document.querySelector(
				`${active} .screen[data-screen="${screen}"]`,
			);
			if (root?.getAttribute("data-state") === "network-error") {
				throw Error(
					"network-error",
				);
			}
			return root && !root.closest("[data-served]") &&
				root.getAttribute("data-state") !== "loading" &&
				!root.querySelector('[data-hydrating], [data-state="loading"]');
		},
		{ active, screen },
		{ timeout: 60000 },
	);
}
async function oracle(p: Page, path: string) {
	return await p.evaluate(async (path) => {
		const session = JSON.parse(sessionStorage.getItem("pronto-token")!);
		const response = await fetch("/crud/" + path, {
			headers: {
				Authorization: "Bearer " + session.token,
				"x-confidence-oracle": "1",
			},
		});
		if (!response.ok) {
			throw Error("oracle " + response.status + " " + await response.text());
		}
		return await response.json();
	}, path);
}
try {
	for (let run = 0; run < runs; run++) {
		const context = await browser.newContext({
			viewport: { width: 1280, height: 900 },
			locale: "en-US",
			timezoneId: "UTC",
			serviceWorkers: "block",
		});
		const page = await context.newPage();
		const errors: string[] = [];
		let phase = "boot";
		const phases: any[] = [];
		page.on("pageerror", (e) => errors.push(e.message));
		await page.addInitScript(() => {
			const w = window as any;
			w.__confidence = {
				requests: [],
				dom: { added: 0, removed: 0, attributes: 0 },
			};
			const wrap = (fn: typeof fetch): typeof fetch => async (input, init) => {
				const request = input instanceof Request ? input : null;
				const url = new URL(request?.url ?? String(input), location.href);
				const headers = new Headers(init?.headers ?? request?.headers);
				if (
					url.origin !== location.origin ||
					!/^\/(crud|auth|electric)\//.test(url.pathname) ||
					headers.has("x-confidence-oracle")
				) return fn(input, init);
				for (const key of [...url.searchParams.keys()]) {
					if (/token|secret|authorization|signature/i.test(key)) {
						url.searchParams.set(key, "REDACTED");
					}
				}
				const record: any = {
					url: url.pathname + url.search,
					method: init?.method ?? request?.method ?? "GET",
					start: performance.now(),
				};
				w.__confidence.requests.push(record);
				try {
					const response = await fn(input, init);
					record.status = response.status;
					if (response.status >= 400) {
						record.errorBody = await response.clone().text();
					}
					record.duration = performance.now() - record.start;
					return response;
				} catch (error) {
					record.failure = String(error);
					throw error;
				}
			};
			let wrapped = wrap(globalThis.fetch.bind(globalThis));
			Object.defineProperty(globalThis, "fetch", {
				configurable: true,
				get: () => wrapped,
				set: (fn) => {
					wrapped = wrap(fn);
				},
			});
			new MutationObserver((records) => {
				for (const r of records) {
					if (r.type === "attributes") w.__confidence.dom.attributes++;
					else {
						w.__confidence.dom.added += r.addedNodes.length;
						w.__confidence.dom.removed += r.removedNodes.length;
					}
				}
			}).observe(document, {
				subtree: true,
				childList: true,
				attributes: true,
			});
		});
		const measure = async (name: string, action: () => Promise<unknown>) => {
			phase = name;
			console.log(name);
			const before = await page.evaluate(() => ({
				index: (window as any).__confidence.requests.length,
				dom: { ...(window as any).__confidence.dom },
			}));
			const start = performance.now();
			await action();
			await page.evaluate(() =>
				new Promise<void>((r) =>
					requestAnimationFrame(() => requestAnimationFrame(() => r()))
				)
			);
			const after = await page.evaluate(() => ({
				requests: (window as any).__confidence.requests,
				dom: (window as any).__confidence.dom,
			}));
			const requests = after.requests.slice(before.index);
			const failed = requests.filter((q: any) => q.status >= 400);
			if (errors.length || failed.length) {
				throw Error(JSON.stringify({ errors, failed }));
			}
			phases.push({
				name,
				readyMs: performance.now() - start,
				requests,
				dom: Object.fromEntries(
					Object.keys(after.dom).map((k) => [k, after.dom[k] - before.dom[k]]),
				),
			});
		};
		try {
			const started = performance.now();
			await page.goto(
				base + (app === "truco" ? "/?seed=7&clock=manual" : "/"),
				{ waitUntil: "domcontentloaded", timeout: 90000 },
			);
			if (app === "realworld") {
				await page.locator(".login-guest").waitFor({ timeout: 60000 });
				phases.push({
					name: "boot-to-login",
					readyMs: performance.now() - started,
				});
				await measure("guest-home", async () => {
					await page.locator(".login-guest").click();
					await ready(page, "home");
					await page.waitForFunction(() =>
						document.querySelectorAll(".preview-title").length === 6
					);
				});
				const titles = await page.locator(".preview-title").allTextContents();
				const expectedTitles = [
					"A little more room for wonder",
					"The quiet ceremony of making coffee",
					"Postcards from the edge of the lake",
					"A notebook for unfinished things",
					"The books we pass along",
					"Chasing the last light",
				];
				if (
					JSON.stringify(titles.map((t) => t.trim())) !==
						JSON.stringify(expectedTitles)
				) {
					throw Error("wrong seed/order");
				}
				const timeOrigin = await page.evaluate(() => performance.timeOrigin);
				await measure("open-article", async () => {
					await page.locator(".card-open").first().click();
					await ready(page, "article");
					await page.getByRole("heading", {
						name: titles[0].trim(),
						exact: true,
					}).waitFor();
				});
				const articlePath = new URL(page.url()).pathname;
				const count = () =>
					page.locator(`${active} .controls .count:visible`).first();
				const favorite = page.locator(
					`${active} .controls [data-form="favorite"] button:visible`,
				).first();
				const before = Number(await count().innerText());
				const articles = await oracle(
					page,
					"article?select=id&title=eq." + encodeURIComponent(titles[0].trim()),
				);
				if (articles.length !== 1) throw Error("ambiguous article oracle");
				const articleId = articles[0].id;
				await measure("favorite", async () => {
					await favorite.click();
					await page.waitForFunction(
						({ active, want }) =>
							Number(
								document.querySelector(
									`${active} .controls [data-form="unfavorite"] .count`,
								)?.textContent,
							) === want,
						{ active, want: before + 1 },
					);
					await ready(page, "article");
				});
				if (
					(await oracle(
						page,
						`favorite?article_id=eq.${articleId}&deleted_at=is.null`,
					)).length !== 1
				) throw Error("favorite not persisted");
				await measure("unfavorite", async () => {
					await page.locator(
						`${active} .controls [data-form="unfavorite"] button:visible`,
					).first().click();
					await page.waitForFunction(
						({ active, want }) =>
							Number(
								document.querySelector(
									`${active} .controls [data-form="favorite"] .count`,
								)?.textContent,
							) === want,
						{ active, want: before },
					);
					await ready(page, "article");
				});
				if (
					(await oracle(
						page,
						`favorite?article_id=eq.${articleId}&deleted_at=is.null`,
					)).length !== 0
				) throw Error("unfavorite not persisted");
				const message = "Engine confidence comment";
				await measure("comment-create", async () => {
					await page.locator('[data-form="leave-comment"] textarea').fill(
						message,
					);
					await page.locator('[data-form="leave-comment"] button').click();
					await page.locator(".comment-body").filter({ hasText: message })
						.waitFor();
					await ready(page, "article");
				});
				const comments = await oracle(
					page,
					"comment?body=eq." + encodeURIComponent(message),
				);
				if (comments.length !== 1) {
					throw Error("comment not persisted exactly once");
				}
				await measure("comment-delete", async () => {
					await page.locator(".comment").filter({
						has: page.locator(".comment-body").filter({ hasText: message }),
					}).locator('[data-form="remove-comment"] button').click();
					await page.locator(".comment-body").filter({ hasText: message })
						.waitFor({ state: "detached" });
					await ready(page, "article");
				});
				if (
					(await oracle(page, "comment?body=eq." + encodeURIComponent(message)))
						.length
				) throw Error("comment delete not persisted");
				await measure("return-home", async () => {
					await page.locator('body > nav [data-route="home"]').click();
					await ready(page, "home");
					await page.waitForFunction(() =>
						document.querySelectorAll(".preview-title").length === 6
					);
				});
				await measure("revisit-article", async () => {
					await page.locator(".card-open").first().click();
					await ready(page, "article");
					if (new URL(page.url()).pathname !== articlePath) {
						throw Error("wrong return address");
					}
				});
				await measure("follow", async () => {
					await page.locator(
						`${active} .controls [data-form="follow"] button:visible`,
					).click();
					await page.locator(
						`${active} .controls [data-form="unfollow"] button:visible`,
					).waitFor();
					await ready(page, "article");
				});
				if ((await oracle(page, "follow?select=followed_id")).length !== 1) {
					throw Error("follow not persisted exactly once");
				}
				await measure("followed-feed", async () => {
					await page.locator('body > nav [data-route="feed"]').click();
					await ready(page, "feed");
					await page.waitForFunction(
						({ active }) =>
							document.querySelectorAll(`${active} .preview-title`).length ===
								2,
						{ active },
					);
				});
				if (
					!(await page.locator(`${active} .preview-title`).allTextContents())
						.includes(titles[0])
				) throw Error("followed feed lost expected article");
				await measure("author-profile", async () => {
					await page.locator(`${active} a.byline[data-route="profile"]`).first()
						.click();
					await ready(page, "profile");
					await page.waitForFunction(
						({ active }) =>
							document.querySelectorAll(`${active} .preview-title`).length ===
								2,
						{ active },
					);
				});
				await measure("search", async () => {
					await page.locator('body > nav [data-route="home"]').click();
					await ready(page, "home");
					await page.locator(`${active} [data-form="search"] input[name="q"]`)
						.fill(
							"coffee",
						);
					await page.locator(`${active} [data-form="search"] button`).click();
					await ready(page, "search");
					await page.waitForFunction(
						({ active }) =>
							document.querySelectorAll(`${active} .preview-title`).length ===
								1,
						{ active },
					);
				});
				if (
					(await page.locator(`${active} .preview-title`).innerText()) !==
						"The quiet ceremony of making coffee"
				) throw Error("wrong search result");
				if (await page.evaluate(() => performance.timeOrigin) !== timeOrigin) {
					throw Error("SPA navigation reloaded document");
				}
				if (run === 0) {
					await page.screenshot({
						path: `${out}/${app}-${label}.png`,
						fullPage: true,
					});
				}
				results.push({
					run,
					titles,
					phases,
					assertions: [
						"six ordered articles",
						"joined article",
						"favorite count +1 then restored",
						"comment create/delete persisted once",
						"SPA return/revisit",
						"follow and two-article feed",
						"two-article author profile",
						"one-result search",
					],
				});
			} else {
				await page.waitForFunction(
					() =>
						document.querySelectorAll(".seat-row.mine .card:not([disabled])")
								.length === 3 &&
						document.querySelector(".play")?.getAttribute("data-phase") ===
							"your-turn",
					{},
					{ timeout: 60000 },
				);
				phases.push({
					name: "boot-to-hand",
					readyMs: performance.now() - started,
				});
				const initial = await page.locator(".seat-row.mine .card")
					.allTextContents();
				await measure("play-card", async () => {
					await page.locator(".seat-row.mine .card:not([disabled])").first()
						.click();
					await page.waitForFunction(() =>
						document.querySelectorAll(".seat-row.mine .card").length === 2 &&
						document.querySelectorAll(".trick .played").length >= 1
					);
				});
				await measure("house-response", async () => {
					for (let n = 0; n < 100; n++) {
						await page.evaluate(() => {
							(window as any).__prontoClock.advance(100);
						});
						await page.waitForTimeout(10);
						if (
							await page.evaluate(() =>
								document.querySelectorAll(".trick .played").length >= 2 ||
								document.querySelector(".play")?.getAttribute("data-phase") ===
									"raised" ||
								!!document.querySelector(".hand")?.getAttribute(
									"data-envido-asked",
								)
							)
						) return;
					}
					throw Error("house never responded");
				});
				await measure("resign", async () => {
					await page.locator("#btn-resign").click();
					await page.waitForFunction(() =>
						document.querySelector(".play")?.getAttribute("data-phase") ===
							"over" &&
						document.querySelectorAll(".seat-row.mine .card").length === 0 &&
						!!document.querySelector("#over-say")?.textContent?.trim()
					);
				});
				if (run === 0) {
					await page.screenshot({
						path: `${out}/${app}-${label}.png`,
						fullPage: true,
					});
				}
				results.push({
					run,
					initial,
					phases,
					assertions: [
						"three playable cards",
						"playing removes one card",
						"house responds under controlled clock",
						"resign clears cards and ends game",
					],
				});
			}
			const trace = await page.evaluate(() =>
				(window as any).__confidence.requests
			);
			const failed = trace.filter((r: any) =>
				r.status >= 400 || (r.failure && !r.failure.includes("AbortError"))
			);
			if (errors.length || failed.length) {
				throw Error(JSON.stringify({ errors, failed }));
			}
			await Deno.writeTextFile(
				`${out}/${app}-${label}.json`,
				JSON.stringify(
					{
						app,
						label,
						base,
						browser: browser.version(),
						viewport: { width: 1280, height: 900 },
						results,
					},
					null,
					2,
				),
			);
			console.log(`${app} ${label}: ${run + 1}/${runs} passed`);
		} catch (error) {
			console.error({ phase, error: String(error), errors });
			await Deno.writeTextFile(
				`${out}/${app}-${label}-error.json`,
				JSON.stringify({ phase, error: String(error), errors }, null, 2),
			);
			await page.screenshot({
				path: `${out}/${app}-${label}-failure.png`,
				fullPage: true,
			});
			await Deno.writeTextFile(
				`${out}/${app}-${label}-failure.json`,
				JSON.stringify(
					{
						phase,
						error: String(error),
						errors,
						text: await page.locator("body").innerText(),
						trace: await page.evaluate(() => (window as any).__confidence),
					},
					null,
					2,
				),
			);
			throw error;
		} finally {
			await context.close();
		}
	}
} finally {
	await browser.close();
}
