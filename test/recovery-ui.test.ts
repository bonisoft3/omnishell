import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import "@test/harness";
import { parseHTML } from "linkedom";
import { checkApp, type Finding } from "../check-i18n.ts";
import { CHROME_KEYS, chromeText, hasStrip } from "../interpreter/chrome.js";
import { adoptDeviceSession, openRecoveryDialog, recoveryCodeStep, renderSession, renderSignin } from "../interpreter/signin.js";

const settle = (ms = 25) => new Promise((r) => setTimeout(r, ms));
const word = (k: string) => chromeText(k);
const fakeStore = { subscribe: () => () => {}, query: async () => [] };

function withDom(fn: (doc: Document, Ev: typeof Event) => Promise<void>) {
	const prev = {
		document: (globalThis as any).document,
		Event: (globalThis as any).Event,
		location: Object.getOwnPropertyDescriptor(globalThis, "location"),
		fetch: globalThis.fetch,
		localStorage: globalThis.localStorage,
	};
	const { window } = parseHTML("<!doctype html><html><body></body></html>");
	(globalThis as any).document = window.document;
	(globalThis as any).Event = window.Event;
	Object.defineProperty(globalThis, "location", { configurable: true, value: new URL("https://app.test/") });
	return fn(window.document, window.Event).finally(() => {
		(globalThis as any).document = prev.document;
		(globalThis as any).Event = prev.Event;
		if (prev.location) Object.defineProperty(globalThis, "location", prev.location);
		else delete (globalThis as any).location;
		globalThis.fetch = prev.fetch;
	});
}

Deno.test("renderSession waysSection manages recovery codes, pending delayed recovery, and _requestRecovery settle/cancel", async () => {
	await withDom(async (doc, Ev) => {
		let waysState = {
			ways: [{ kind: "provider", provider: "google", issuer: "https://accounts.google.com", sub: "g1", email: "alice@example.test", current: true }],
			recent: true,
			recovery: false,
			canRequestRecovery: true,
			recoveryCodes: { remaining: 0, total: 0, createdAt: null as string | null },
			pendingRecovery: null as null | { id: string; readyAt: string; expiresAt: string; ready: boolean },
		};
		const calls: string[] = [];
		globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
			const p = new URL(String(url), "https://app.test").pathname;
			calls.push(`${init?.method ?? "GET"} ${p}`);
			if (p === "/auth/ways") return Response.json(waysState);
			if (p === "/auth/ways/recovery-codes") {
				waysState = { ...waysState, recoveryCodes: { remaining: 10, total: 10, createdAt: new Date().toISOString() } };
				return Response.json({ codes: ["AAAA-BBBB-CCCC-DDDD", "EEEE-FFFF-GGGG-HHHH"], total: 10, remaining: 10 });
			}
			if (p === "/auth/ways/recovery-codes/revoke") {
				waysState = { ...waysState, recoveryCodes: { remaining: 0, total: 0, createdAt: null } };
				return Response.json({ revoked: true });
			}
			if (p === "/auth/recovery/request") {
				waysState = {
					...waysState,
					canRequestRecovery: false,
					pendingRecovery: { id: "rec-1", readyAt: new Date(Date.now() + 86400_000).toISOString(), expiresAt: new Date(Date.now() + 7 * 86400_000).toISOString(), ready: false },
				};
				return Response.json(waysState.pendingRecovery, { status: 201 });
			}
			if (p === "/auth/recovery/cancel") {
				waysState = { ...waysState, canRequestRecovery: true, pendingRecovery: null };
				return Response.json({ cancelled: true, id: "rec-1" });
			}
			return new Response("not found", { status: 404 });
		}) as typeof fetch;

		const cfg = { app: "test", auth: { service: "/auth", recovery: { delay: "24h", codes: true } }, routes: [], i18n: { default: "en" } };
		const session = { token: "t1", user: { id: "u1", handle: "alice-1234", email: "alice@example.test" } };
		const box = renderSession(session, cfg, fakeStore, word, null, async () => {}) as HTMLElement & { _requestRecovery: () => Promise<void> };
		doc.body.append(box);
		await settle();

		const panel = box.querySelector(":scope > .shell-signin-panel") as HTMLElement;
		assert.equal(panel.querySelector(".shell-delete"), null, "Delete account removed from top-level popover");
		assert.equal(panel.querySelector(".shell-ways"), null, "Ways section moved out of top-level popover");
		const securityBtn = panel.querySelector(".shell-account-security") as HTMLElement;
		assert(securityBtn !== null, "Account & security button sits in popover");

		// Open Account & security dialog manually
		securityBtn.dispatchEvent(new Ev("click", { bubbles: true }));
		await settle();
		assert.equal(panel.hidden, true, "opening security dialog closes popover");
		let dialog = doc.querySelector("dialog.shell-account-dialog") as HTMLElement;
		assert(dialog !== null && dialog.hasAttribute("open"));
		let section = dialog.querySelector(".shell-ways") as HTMLElement;
		assert.equal((section.querySelector(".shell-recovery-start") as HTMLElement).hidden, false);
		assert(dialog.querySelector(".shell-danger-zone .shell-delete") !== null, "Delete account sits in isolated Danger zone");

		// Close dialog, then start _requestRecovery: opens centered dialog and waits until codes generated
		dialog.querySelector(".shell-signin-close")!.dispatchEvent(new Ev("click", { bubbles: true }));
		await settle();
		const reqPromise = box._requestRecovery();
		await settle();
		dialog = doc.querySelector("dialog.shell-account-dialog") as HTMLElement;
		assert(dialog !== null && dialog.hasAttribute("open"));
		section = dialog.querySelector(".shell-ways") as HTMLElement;

		// Generate recovery codes -> reveals codes & resolves _requestRecovery
		section.querySelector(".shell-recovery-codes-generate")!.dispatchEvent(new Ev("click", { bubbles: true }));
		await settle();
		await reqPromise;
		const revealed = [...section.querySelectorAll(".shell-recovery-codes-list code")].map((el) => el.textContent);
		assert.deepEqual(revealed, ["AAAA-BBBB-CCCC-DDDD", "EEEE-FFFF-GGGG-HHHH"]);
		assert.match(section.querySelector(".shell-recovery-codes-status")!.textContent ?? "", /10 \/ 10/);

		// Revoke codes -> clears remaining, next _requestRecovery cancels when dialog closes
		section.querySelector(".shell-recovery-codes-revoke")!.dispatchEvent(new Ev("click", { bubbles: true }));
		await settle();
		const secondReq = box._requestRecovery();
		await settle();
		dialog.querySelector(".shell-signin-close")!.dispatchEvent(new Ev("click", { bubbles: true }));
		await assert.rejects(secondReq, (err: Error) => err.name === "AbortError");

		// Delayed recovery request & cancel inside reopened security dialog
		securityBtn.dispatchEvent(new Ev("click", { bubbles: true }));
		await settle();
		section = (doc.querySelector("dialog.shell-account-dialog .shell-ways") as HTMLElement);
		section.querySelector(".shell-recovery-start")!.dispatchEvent(new Ev("click", { bubbles: true }));
		await settle();
		assert.equal((section.querySelector(".shell-pending-recovery") as HTMLElement).hidden, false);
		section.querySelector(".shell-recovery-cancel")!.dispatchEvent(new Ev("click", { bubbles: true }));
		await settle();
		assert.equal((section.querySelector(".shell-pending-recovery") as HTMLElement).hidden, true);
		assert(calls.includes("POST /auth/ways/recovery-codes"));
		assert(calls.includes("POST /auth/recovery/request"));
		assert(calls.includes("POST /auth/recovery/cancel"));
		doc.querySelector("dialog.shell-account-dialog .shell-signin-close")!.dispatchEvent(new Ev("click", { bubbles: true }));
	});
});

Deno.test("recoveryCodeStep and renderSignin gate toggle handle sign-in, invalid codes, and login_required held offers", async () => {
	await withDom(async (doc, Ev) => {
		const cfg = { app: "test", auth: { service: "/auth", required: false, providers: [], recovery: { delay: "24h", codes: true } }, routes: [] };
		const box = renderSignin(cfg, null, null);
		doc.body.append(box);
		const toggle = box.querySelector('.shell-recovery-code-toggle[data-auth-action="recovery-code"]');
		assert(toggle !== null, "recovery code toggle rendered when recovery is enabled");

		const plainBox = renderSignin({ app: "test", auth: { service: "/auth", required: false, providers: [] }, routes: [] }, null, null);
		assert.equal(plainBox.querySelector(".shell-recovery-code-toggle"), null, "recovery code toggle omitted when auth.recovery is absent");

		// Recovery-only sign-in keeps opener visible even when passkeys and providers are unavailable
		const opener = box.querySelector(":scope > .shell-signin") as HTMLElement;
		assert.equal(opener.hidden, false, "sign-in opener remains visible when only recovery codes are enabled");
		const plainOpener = plainBox.querySelector(":scope > .shell-signin") as HTMLElement;
		assert.equal(plainOpener.hidden, true, "sign-in opener stays hidden when passkeys, providers, and recovery codes are all unavailable");

		// Account panel hides recovery codes when cfg.auth.recovery is omitted
		globalThis.fetch = (async (url: string | URL) => {
			const p = new URL(String(url), "https://app.test").pathname;
			if (p === "/auth/ways") {
				return Response.json({
					ways: [{ kind: "passkey", id: "p1", current: true }],
					recent: true,
					recovery: false,
					recoverable: false,
					recoveryCodes: { enabled: false, remaining: 0, total: 0, createdAt: null },
					pendingRecovery: null,
				});
			}
			return new Response("not found", { status: 404 });
		}) as typeof fetch;
		const plainSessionBox = renderSession(
			{ token: "t1", user: { id: "u1", handle: "alice-1234" } },
			{ app: "test", auth: { service: "/auth", required: false, providers: [] }, routes: [] },
			fakeStore,
			word,
			null,
			async () => {},
		) as HTMLElement & { _dispose: () => void };
		doc.body.append(plainSessionBox);
		await settle();
		plainSessionBox.querySelector(".shell-account-security")!.dispatchEvent(new Ev("click", { bubbles: true }));
		await settle();
		assert.equal((doc.querySelector("dialog.shell-account-dialog .shell-recovery-codes") as HTMLElement).hidden, true);
		plainSessionBox._dispose();

		let mode: "invalid" | "held" | "ok" = "invalid";
		globalThis.fetch = (async () => {
			if (mode === "invalid") return Response.json({ error: "invalid recovery code" }, { status: 401 });
			if (mode === "held") return Response.json({ error: "login_required", user: { handle: "alice-1" }, offer: "off-1" }, { status: 409 });
			return Response.json({ token: "tok-rec", user: { id: "u1", handle: "alice-1" }, remaining: 9 });
		}) as typeof fetch;

		const settled: unknown[] = [];
		const held: unknown[] = [];
		const form = recoveryCodeStep(word, "/auth", {
			hint: () => "guest-tok",
			onSession: (s: unknown) => { settled.push(s); },
			onHeld: (h: unknown) => { held.push(h); },
		});
		doc.body.append(form);
		const input = form.querySelector("input")!;
		input.value = "bad-code";
		form.dispatchEvent(new Ev("submit", { bubbles: true, cancelable: true }));
		await settle();
		assert.equal((form.querySelector(".shell-auth-error") as HTMLElement).hidden, false);

		mode = "held";
		input.value = "AAAA-BBBB-CCCC-DDDD";
		form.dispatchEvent(new Ev("submit", { bubbles: true, cancelable: true }));
		await settle();
		assert.equal(held.length, 1);

		mode = "ok";
		form.dispatchEvent(new Ev("submit", { bubbles: true, cancelable: true }));
		await settle();
		assert.equal(settled.length, 1);
	});
});

Deno.test("checkI18n requires CHROME_KEYS.recovery only when shell.auth.recovery is declared", async () => {
	const dir = await Deno.makeTempDir({ prefix: "i18n-recovery-" });
	try {
		await Deno.mkdir(`${dir}/shell/screens`, { recursive: true });
		await Deno.mkdir(`${dir}/messages`, { recursive: true });
		await Deno.writeTextFile(`${dir}/shell/screens/home.html`, `<main><h1>Home</h1></main>`);
		await Deno.writeTextFile(`${dir}/shell/screens/home.css`, ``);
		const baseShell = {
			app: "test",
			nav: "none",
			tables: ["deck"],
			i18n: { default: "en", locales: { en: { path: "/" }, es: { path: "/es" } } },
			routes: [{ path: "/", screen: "home", files: { html: "shell/screens/home.html", css: "shell/screens/home.css" } }],
			auth: { required: false, providers: [], recovery: { delay: "24h", codes: true } },
		};
		await Deno.writeTextFile(`${dir}/shell/shell.yaml`, JSON.stringify(baseShell));
		await Deno.writeTextFile(`${dir}/messages/en.json`, JSON.stringify({}));
		await Deno.writeTextFile(`${dir}/messages/es.json`, JSON.stringify({}));
		const { findings: missing } = await checkApp(pathToFileURL(dir + "/"));
		const missingRecovery = missing.filter((f: Finding) => CHROME_KEYS.recovery.some((k) => f.message.includes(`"${k}"`)));
		assert.equal(missingRecovery.length, CHROME_KEYS.recovery.length * 2);

		const allKeys = Object.fromEntries(CHROME_KEYS.recovery.map((k) => [k, `translated-${k}`]));
		await Deno.writeTextFile(`${dir}/messages/en.json`, JSON.stringify(allKeys));
		await Deno.writeTextFile(`${dir}/messages/es.json`, JSON.stringify(allKeys));
		const { findings: ok } = await checkApp(pathToFileURL(dir + "/"));
		assert.equal(ok.filter((f: Finding) => CHROME_KEYS.recovery.some((k) => f.message.includes(`"${k}"`))).length, 0);
	} finally {
		await Deno.remove(dir, { recursive: true });
	}
});

Deno.test("requestRecovery respects recoverable flag, rejects close-during-load with AbortError, and openRecoveryDialog works for nav: none", async () => {
	await withDom(async (doc, Ev) => {
		let resolveLoad!: (res: Response) => void;
		globalThis.fetch = ((url: string | URL) => {
			const p = new URL(String(url), "https://app.test").pathname;
			if (p === "/auth/ways") {
				return new Promise<Response>((resolve) => {
					resolveLoad = resolve;
				});
			}
			return Promise.resolve(new Response("not found", { status: 404 }));
		}) as typeof fetch;

		const cfg = { app: "test", nav: "none", auth: { service: "/auth", recovery: { delay: "24h", codes: true } }, routes: [] };
		const box = renderSession({ token: "t1", user: { id: "u1", handle: "alice-1" } }, cfg, fakeStore, word, null, async () => {}) as HTMLElement & {
			_requestRecovery: () => Promise<void>;
		};
		doc.body.append(box);
		// Wait for initial load from renderSession to settle cleanly
		await settle();
		resolveLoad(Response.json({ ways: [{ kind: "passkey", id: "p1", current: true }], recent: true, recovery: false, recoverable: false, recoveryCodes: { remaining: 0, total: 0 } }));
		await settle();

		// Close dialog while requestRecovery load is still in flight -> must reject AbortError instead of hanging
		const raceReq = box._requestRecovery();
		await settle();
		doc.querySelector("dialog.shell-account-dialog .shell-signin-close")!.dispatchEvent(new Ev("click", { bubbles: true }));
		resolveLoad(Response.json({ ways: [{ kind: "passkey", id: "p1", current: true }], recent: true, recovery: false, recoverable: false, recoveryCodes: { remaining: 0, total: 0 } }));
		await assert.rejects(raceReq, (err: Error) => err.name === "AbortError");
		(box as unknown as { _dispose: () => void })._dispose();

		// Unconfigured extra provider returns ways.length === 2 but recoverable: false -> must still block/wait; then recoverable: true resolves
		globalThis.fetch = (async () => Response.json({
			ways: [
				{ kind: "passkey", id: "p1", current: true },
				{ kind: "provider", provider: "legacy", issuer: "https://old.test", sub: "1", current: false },
			],
			recent: true,
			recovery: true,
			recoverable: false,
			recoveryCodes: { remaining: 0, total: 0 },
		})) as typeof fetch;

		const dialogPromise = openRecoveryDialog(cfg, word, async () => {});
		await settle();
		const dialog = doc.querySelector("dialog.shell-recovery-dialog") as HTMLElement;
		assert(dialog !== null, "standalone recovery dialog mounted when nav is none");
		assert.equal(dialog.hasAttribute("open"), true);
		dialog.querySelector(".shell-signin-close")!.dispatchEvent(new Ev("click", { bubbles: true }));
		await assert.rejects(dialogPromise, (err: Error) => err.name === "AbortError");
		assert.equal(doc.querySelector("dialog.shell-recovery-dialog"), null, "standalone dialog cleaned up after settle");

		globalThis.fetch = (async () => Response.json({ ways: [], recent: true, recovery: false, recoverable: true, recoveryCodes: { remaining: 10, total: 10 } })) as typeof fetch;
		await openRecoveryDialog(cfg, word, async () => {});

		// Generating recovery codes inside openRecoveryDialog keeps the modal open until dismissed so user can save codes
		let genCalled = false;
		globalThis.fetch = (async (url: string | URL) => {
			const p = new URL(String(url), "https://app.test").pathname;
			if (p === "/auth/ways/recovery-codes") {
				genCalled = true;
				return Response.json({ codes: ["1111-2222-3333-4444"], total: 10, remaining: 10 });
			}
			return Response.json({
				ways: [{ kind: "passkey", id: "p1", current: true }],
				recent: true,
				recovery: false,
				recoverable: genCalled,
				recoveryPrerequisite: genCalled ? "contact" : null,
				recoveryCodes: { enabled: true, remaining: genCalled ? 10 : 0, total: genCalled ? 10 : 0 },
			});
		}) as typeof fetch;

		let settledCleanly = false;
		const modalPromise = openRecoveryDialog(cfg, word, async () => {}).then(() => {
			settledCleanly = true;
		});
		await settle();
		const modal = doc.querySelector("dialog.shell-recovery-dialog") as HTMLElement;
		assert(modal !== null);
		modal.querySelector(".shell-recovery-codes-generate")!.dispatchEvent(new Ev("click", { bubbles: true }));
		await settle();
		assert.equal(settledCleanly, false, "dialog stays open while revealed recovery codes are shown");
		assert.equal(
			modal.querySelector(".shell-recovery-codes-list code")?.textContent,
			"1111-2222-3333-4444",
		);
		assert.equal(
			modal.querySelector(".shell-ways-note")?.textContent,
			word("chrome_recovery_needs_contact"),
		);
		modal.querySelector(".shell-signin-close")!.dispatchEvent(new Ev("click", { bubbles: true }));
		await modalPromise;
		assert.equal(settledCleanly, true, "dismissing dialog after saving codes resolves cleanly without AbortError");
		assert.equal(doc.querySelector("dialog.shell-recovery-dialog"), null);

		// Closing openRecoveryDialog removes the message listener registered on globalThis
		genCalled = false;
		const addedMsgListeners: unknown[] = [];
		const removedMsgListeners: unknown[] = [];
		const prevAdd = globalThis.addEventListener;
		const prevRemove = globalThis.removeEventListener;
		globalThis.addEventListener = ((type: string, listener: unknown) => {
			if (type === "message") addedMsgListeners.push(listener);
		}) as typeof globalThis.addEventListener;
		globalThis.removeEventListener = ((type: string, listener: unknown) => {
			if (type === "message") removedMsgListeners.push(listener);
		}) as typeof globalThis.removeEventListener;
		try {
			const trackedModal = openRecoveryDialog(cfg, word, async () => {});
			await settle();
			assert.equal(addedMsgListeners.length, 1);
			(doc.querySelector("dialog.shell-recovery-dialog .shell-signin-close") as HTMLElement).dispatchEvent(new Ev("click", { bubbles: true }));
			await assert.rejects(trackedModal, (err: Error) => err.name === "AbortError");
			assert.equal(removedMsgListeners.length, 1);
			assert.equal(removedMsgListeners[0], addedMsgListeners[0]);
		} finally {
			globalThis.addEventListener = prevAdd;
			globalThis.removeEventListener = prevRemove;
		}

		// Failed /auth/recovery/request (503) shows chrome_recovery_failed and leaves the button ready to retry
		let pendingReqOk = false;
		let requestAttempts = 0;
		globalThis.fetch = (async (url: string | URL) => {
			const p = new URL(String(url), "https://app.test").pathname;
			if (p === "/auth/recovery/request") {
				requestAttempts++;
				if (requestAttempts === 1) return Response.json({ error: "could not send recovery notification" }, { status: 503 });
				pendingReqOk = true;
				return Response.json({
					id: "rec-retry",
					readyAt: new Date(Date.now() + 86400_000).toISOString(),
					expiresAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
					ready: false,
				}, { status: 201 });
			}
			return Response.json({
				ways: [{ kind: "provider", provider: "google", issuer: "https://accounts.google.com", sub: "g1", email: "alice@example.test", current: true }],
				recent: true,
				recovery: false,
				recoverable: false,
				canRequestRecovery: !pendingReqOk,
				recoveryCodes: { enabled: true, remaining: 0, total: 0 },
				pendingRecovery: pendingReqOk ? { id: "rec-retry", readyAt: new Date(Date.now() + 86400_000).toISOString(), expiresAt: new Date(Date.now() + 7 * 86400_000).toISOString(), ready: false } : null,
			});
		}) as typeof fetch;

		const retryModal = openRecoveryDialog(cfg, word, async () => {});
		await settle();
		const retryDlg = doc.querySelector("dialog.shell-recovery-dialog") as HTMLElement;
		retryDlg.querySelector(".shell-recovery-start")!.dispatchEvent(new Ev("click", { bubbles: true }));
		await settle();
		assert.equal(retryDlg.querySelector(".shell-ways-note")?.textContent, word("chrome_recovery_failed"));
		assert.equal((retryDlg.querySelector(".shell-pending-recovery") as HTMLElement).hidden, true);
		retryDlg.querySelector(".shell-recovery-start")!.dispatchEvent(new Ev("click", { bubbles: true }));
		await settle();
		assert.equal((retryDlg.querySelector(".shell-pending-recovery") as HTMLElement).hidden, false);
		retryDlg.querySelector(".shell-signin-close")!.dispatchEvent(new Ev("click", { bubbles: true }));
		await assert.rejects(retryModal, (err: Error) => err.name === "AbortError");

		// A dismissed openRecoveryDialog is never reopened by a late-resolving initial load()
		const pendingWays: Array<(res: Response) => void> = [];
		globalThis.fetch = (() => new Promise<Response>((resolve) => pendingWays.push(resolve))) as typeof fetch;
		const lateModal = openRecoveryDialog(cfg, word, async () => {});
		await settle();
		const lateDlg = doc.querySelector("dialog.shell-recovery-dialog") as HTMLElement;
		assert(lateDlg !== null);
		assert.equal(pendingWays.length, 2);
		lateDlg.querySelector(".shell-signin-close")!.dispatchEvent(new Ev("click", { bubbles: true }));
		pendingWays[1](Response.json({ ways: [{ kind: "passkey", id: "p1", current: true }], recent: true, recovery: true, recoverable: false, recoveryCodes: { enabled: true, remaining: 0, total: 0 } }));
		await assert.rejects(lateModal, (err: Error) => err.name === "AbortError");
		// Resolve the initial background load() after disposal with recovery: true, recent: true -> dialog must stay removed
		pendingWays[0](Response.json({ ways: [{ kind: "passkey", id: "p1", current: true }], recent: true, recovery: true, recoverable: false, recoveryCodes: { enabled: true, remaining: 0, total: 0 } }));
		await settle();
		assert.equal(doc.querySelector("dialog.shell-recovery-dialog"), null);

		// Plaintext recovery codes render immediately from POST /auth/ways/recovery-codes even if the follow-up /ways refresh fails
		globalThis.fetch = (async (url: string | URL) => {
			const p = new URL(String(url), "https://app.test").pathname;
			if (p === "/auth/ways/recovery-codes") {
				return Response.json({ codes: ["9999-8888-7777-6666"], total: 10, remaining: 10 });
			}
			return new Response("upstream error", { status: 500 });
		}) as typeof fetch;
		const revealRes = doc.body.appendChild(doc.createElement("div"));
		const revealBox = renderSession({ token: "t1", user: { id: "u1", handle: "alice-1" } }, { ...cfg, nav: "topbar" }, fakeStore, word, null, async () => {}) as HTMLElement & {
			_requestRecovery: () => Promise<void>;
			_dispose: () => void;
		};
		revealRes.append(revealBox);
		await settle();
		revealBox.querySelector(".shell-account-security")!.dispatchEvent(new Ev("click", { bubbles: true }));
		await settle();
		const revealDlg = doc.querySelector("dialog.shell-account-dialog") as HTMLElement;
		revealDlg.querySelector(".shell-recovery-codes-generate")!.dispatchEvent(new Ev("click", { bubbles: true }));
		await settle();
		assert.deepEqual(
			[...revealDlg.querySelectorAll(".shell-recovery-codes-list code")].map((el) => el.textContent),
			["9999-8888-7777-6666"],
		);
		assert.equal(revealDlg.querySelector(".shell-ways-note")?.textContent, word("chrome_recovery_failed"));
		revealBox._dispose();
		revealRes.remove();

		// hasStrip shows sign-in strip for recovery-only guest (one route, no brand/consent)
		const minimalCfg = { auth: { service: "/auth", recovery: { delay: "24h", codes: true } }, routes: [{ path: "/", nav: {} }] };
		assert.equal(hasStrip(minimalCfg, null, true), true);
		assert.equal(hasStrip(minimalCfg, null, false), false);

		// openRecoveryDialog ignores close while code rotation POST is in flight so one-time codes remain visible
		let resolveRotate!: (res: Response) => void;
		let rotatedCodes = false;
		globalThis.fetch = (async (url: string | URL) => {
			const p = new URL(String(url), "https://app.test").pathname;
			if (p === "/auth/ways/recovery-codes") {
				rotatedCodes = true;
				return new Promise<Response>((resolve) => {
					resolveRotate = resolve;
				});
			}
			return Response.json({
				ways: [{ kind: "passkey", id: "p1", current: true }],
				recent: true,
				recovery: false,
				recoverable: rotatedCodes,
				recoveryCodes: { enabled: true, remaining: rotatedCodes ? 10 : 0, total: rotatedCodes ? 10 : 0 },
			});
		}) as typeof fetch;
		let rotateModalDone = false;
		const rotateModal = openRecoveryDialog(cfg, word, async () => {}).then(() => {
			rotateModalDone = true;
		});
		await settle();
		const rotateDlg = doc.querySelector("dialog.shell-recovery-dialog") as HTMLElement;
		rotateDlg.querySelector(".shell-recovery-codes-generate")!.dispatchEvent(new Ev("click", { bubbles: true }));
		await settle();
		rotateDlg.querySelector(".shell-signin-close")!.dispatchEvent(new Ev("click", { bubbles: true }));
		await settle();
		assert.equal(rotateModalDone, false);
		assert.equal(rotateDlg.hasAttribute("open"), true);
		resolveRotate(Response.json({ codes: ["4444-5555-6666-7777"], total: 10, remaining: 10 }));
		await settle();
		assert.equal(rotateDlg.querySelector(".shell-recovery-codes-list code")?.textContent, "4444-5555-6666-7777");
		rotateDlg.querySelector(".shell-signin-close")!.dispatchEvent(new Ev("click", { bubbles: true }));
		await rotateModal;
		assert.equal(rotateModalDone, true);

		// Replacing a renderSession box via _dispose rejects a pending _requestRecovery waiter and cleans up listeners
		const prevAddDisp = globalThis.addEventListener;
		const prevRemDisp = globalThis.removeEventListener;
		const addedDisp: unknown[] = [];
		const removedDisp: unknown[] = [];
		globalThis.addEventListener = ((type: string, listener: unknown) => {
			if (type === "message") addedDisp.push(listener);
		}) as typeof globalThis.addEventListener;
		globalThis.removeEventListener = ((type: string, listener: unknown) => {
			if (type === "message") removedDisp.push(listener);
		}) as typeof globalThis.removeEventListener;
		try {
			globalThis.fetch = (async () => Response.json({
				ways: [{ kind: "passkey", id: "p1", current: true }],
				recent: true,
				recovery: false,
				recoverable: false,
				recoveryCodes: { enabled: true, remaining: 0, total: 0 },
			})) as typeof fetch;
			const dispBox = renderSession({ token: "t1", user: { id: "u1", handle: "alice-1" } }, { ...cfg, nav: "topbar" }, fakeStore, word, null, async () => {}) as HTMLElement & {
				_requestRecovery: () => Promise<void>;
				_dispose: () => void;
			};
			doc.body.append(dispBox);
			await settle();
			const pendingWait = dispBox._requestRecovery();
			await settle();
			dispBox._dispose();
			await assert.rejects(pendingWait, (err: Error) => err.name === "AbortError");
			assert.equal(addedDisp.length, 1);
			assert.equal(removedDisp.length, 1);
			assert.equal(removedDisp[0], addedDisp[0]);
			dispBox.remove();
		} finally {
			globalThis.addEventListener = prevAddDisp;
			globalThis.removeEventListener = prevRemDisp;
		}
	});
});

Deno.test("brokered Manage link, stale reauth action, Danger zone cancel, and #ways=synced session adoption", async () => {
	await withDom(async (doc, Ev) => {
		const storage = new Map<string, string>();
		const prevStorage = globalThis.localStorage;
		const prevHistory = globalThis.history;
		Object.defineProperty(globalThis, "localStorage", {
			configurable: true,
			value: {
				getItem: (k: string) => storage.get(k) ?? null,
				setItem: (k: string, v: string) => storage.set(k, v),
				removeItem: (k: string) => storage.delete(k),
			},
		});
		const replaced: string[] = [];
		Object.defineProperty(globalThis, "history", {
			configurable: true,
			value: {
				state: null,
				replaceState: (_s: unknown, _t: string, url: string) => replaced.push(url),
			},
		});
		try {
			const reauthPosts: string[] = [];
			globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
				const p = new URL(String(url), "https://app.test").pathname;
				if (p === "/auth/ways") {
					return Response.json({
						ways: [{ kind: "provider", provider: "email", issuer: "https://id.test", sub: "s1", email: "ada@old.test", current: true, manageUrl: "/auth/oidc/email/manage" }],
						recent: false,
						recovery: true,
						recoverable: false,
						recoveryCodes: { enabled: true, remaining: 0, total: 0 },
					});
				}
				if (p === "/auth/oidc/email/start" && init?.method === "POST") {
					reauthPosts.push(String(init.body));
					return Response.json({ to: "https://id.test/oauth2/auth?prompt=login&max_age=0" });
				}
				return new Response("not found", { status: 404 });
			}) as typeof fetch;

			const cfg = { app: "test", auth: { service: "/auth", providers: ["email"], recovery: { delay: "24h", codes: true } }, routes: [] };
			const box = renderSession({ token: "t1", user: { id: "u1", handle: "ada-1", email: "ada@old.test" } }, cfg, fakeStore, word, null, async () => {}) as HTMLElement & {
				_dispose: () => void;
			};
			doc.body.append(box);
			await settle();
			// Badge shows when recovery is needed
			assert.equal((box.querySelector(".shell-account-badge") as HTMLElement).hidden, false);

			box.querySelector(".shell-account-security")!.dispatchEvent(new Ev("click", { bubbles: true }));
			await settle();
			const dlg = doc.querySelector("dialog.shell-account-dialog") as HTMLElement;
			const manageLink = dlg.querySelector("a.shell-way-manage") as HTMLAnchorElement;
			assert(manageLink !== null && manageLink.getAttribute("href") === "/auth/oidc/email/manage?return=%2F");
			const reauthBtn = dlg.querySelector("button.shell-way-reauth") as HTMLElement;
			assert.equal(reauthBtn.hidden, false);

			reauthBtn.dispatchEvent(new Ev("click", { bubbles: true }));
			await settle();
			assert.equal(reauthPosts.length, 1);
			assert(reauthPosts[0].includes("reauth="));

			// Danger zone cancel resets delete confirmation state
			const drop = dlg.querySelector(".shell-danger-zone .shell-delete") as HTMLElement;
			const cancel = dlg.querySelector(".shell-danger-zone .shell-delete-cancel") as HTMLElement;
			assert.equal(cancel.hidden, true);
			drop.setAttribute("data-confirm", "");
			cancel.hidden = false;
			cancel.dispatchEvent(new Ev("click", { bubbles: true }));
			assert.equal(drop.hasAttribute("data-confirm"), false);
			assert.equal(cancel.hidden, true);
			box._dispose();

			// #ways=synced bypasses cached localStorage check and adopts fresh session from /auth/session
			doc.cookie = "mecha_session_hint=1";
			storage.set("pronto-token", JSON.stringify({ token: "tok-old", user: { id: "u1", handle: "ada-1", email: "ada@old.test" } }));
			Object.defineProperty(globalThis, "location", { configurable: true, value: new URL("https://app.test/?tab=profile#ways=synced") });
			globalThis.fetch = (async (url: string | URL) => {
				const p = new URL(String(url), "https://app.test").pathname;
				if (p === "/auth/session") return Response.json({ token: "tok-new", user: { id: "u1", handle: "ada-1", email: "ada@new.test" } });
				return Response.json([{ id: "u1" }]);
			}) as typeof fetch;
			const updated = await adoptDeviceSession(cfg);
			assert.equal(updated?.user?.email, "ada@new.test");
			assert.equal(JSON.parse(storage.get("pronto-token")!).user.email, "ada@new.test");
			assert.deepEqual(replaced, ["/?tab=profile"]);

			// P3: Account dialog relocalizes static header/close/danger-zone labels when opened after a language change.
			const ptWord = (k: string, loc?: string) => chromeText(k, {
				locale: loc,
				messages: {
					"pt-BR": {
						chrome_account_security: "Segurança da conta",
						chrome_close: "Fechar",
						chrome_danger_zone: "Zona de perigo",
						chrome_delete_account: "Excluir conta",
						chrome_delete_start: "Excluir…",
						chrome_delete_confirm: "Confirmar exclusão",
						chrome_delete_keep: "Manter minha conta",
					},
				},
			});
			doc.documentElement.lang = "en";
			globalThis.fetch = (async () => Response.json({ ways: [], recent: true, recovery: false, recoverable: true, recoveryCodes: { enabled: false, remaining: 0, total: 0 } })) as typeof fetch;
			const locBox = renderSession({ token: "t2", user: { id: "u2", handle: "bob-2" } }, cfg, fakeStore, ptWord, null, async () => {}) as HTMLElement & { _dispose: () => void };
			doc.body.append(locBox);
			await settle();
			doc.documentElement.lang = "pt-BR";
			locBox.querySelector(".shell-account-security")!.dispatchEvent(new Ev("click", { bubbles: true }));
			await settle();
			const locDlg = doc.querySelector("dialog.shell-account-dialog") as HTMLElement;
			assert.equal(locDlg.querySelector(".shell-dialog-title")?.textContent, "Segurança da conta");
			assert.equal(locDlg.querySelector(".shell-signin-close")?.textContent, "Fechar");
			assert.equal(locDlg.querySelector(".shell-signin-close")?.getAttribute("aria-label"), "Fechar");
			assert.equal(locDlg.querySelector(".shell-danger-title")?.textContent, "Zona de perigo");
			assert.equal(locDlg.querySelector(".shell-danger-about strong")?.textContent, "Excluir conta");
			assert.equal(locDlg.querySelector(".shell-delete-ask")?.textContent, "Excluir…");
			assert.equal(locDlg.querySelector(".shell-delete-confirm")?.textContent, "Confirmar exclusão");
			assert.equal(locDlg.querySelector(".shell-delete-cancel")?.textContent, "Manter minha conta");
			locBox._dispose();
		} finally {
			Object.defineProperty(globalThis, "localStorage", { configurable: true, value: prevStorage });
			Object.defineProperty(globalThis, "history", { configurable: true, value: prevHistory });
		}
	});
});

Deno.test("the account dialog's ways: Add a way only with something to add, providers named as shown, the only way told apart from codes, and delete's answers carry its question", async () => {
	await withDom(async (doc) => {
		const google = { kind: "provider", provider: "google", issuer: "https://accounts.google.com", sub: "g1", email: "ada@example.test", current: true };
		const email = { kind: "provider", provider: "email", issuer: "https://id.test", sub: "e1", email: "ada@id.test", current: false };
		const cfg = { app: "test", auth: { service: "/auth", providers: ["google", "email"], recovery: { delay: "24h", codes: true } }, routes: [], i18n: { default: "en" } };
		const open = async (answer: object) => {
			globalThis.fetch = (async (url: string | URL) =>
				new URL(String(url), "https://app.test").pathname === "/auth/ways" ? Response.json(answer) : new Response("not found", { status: 404 })) as typeof fetch;
			const box = renderSession({ token: "t", user: { id: "u1", handle: "ada-1" } }, cfg, fakeStore, word, null, async () => {}) as HTMLElement & { _dispose: () => void };
			doc.body.append(box);
			await settle();
			box.querySelector(".shell-account-security")!.dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event("click", { bubbles: true }));
			await settle();
			return { box, dialog: doc.querySelector("dialog.shell-account-dialog") as HTMLElement };
		};

		// The email broker is offered under its localized words, not shown as "Email" and read out as "More options".
		let { box, dialog } = await open({ ways: [google], recent: true, recovery: true, recoveryCodes: { remaining: 0, total: 0 } });
		const offered = dialog.querySelector('.shell-way-provider[data-provider="email"]') as HTMLElement;
		assert.equal(offered.textContent, word("chrome_signin_email"));
		assert.equal(offered.getAttribute("aria-label"), null, "the visible words are the button's name");
		assert.equal((dialog.querySelector(".shell-recovery-add") as HTMLElement).hidden, false);
		assert.equal(dialog.querySelector(".shell-way-detail")?.textContent, word("chrome_way_only"));
		box._dispose();

		// Every provider linked and no passkey to enroll here: the nudge's Add a way used to scroll to a bare heading.
		({ box, dialog } = await open({ ways: [google, email], recent: true, recovery: true, recoveryCodes: { remaining: 0, total: 0 } }));
		assert.equal((dialog.querySelector(".shell-way-add") as HTMLElement).hidden, true, "nothing to add, no Add a way");
		assert.equal((dialog.querySelector(".shell-recovery-add") as HTMLElement).hidden, true, "and no shortcut to it");
		box._dispose();

		// Unused recovery codes also sign in, so the one listed way is not the only way in.
		({ box, dialog } = await open({ ways: [google], recent: true, recovery: false, recoveryCodes: { remaining: 3, total: 10 } }));
		assert.equal(dialog.querySelector(".shell-way-detail")?.textContent, "ada@example.test");
		assert.equal(dialog.querySelector(".shell-way-remove"), null, "still the last listed way, still no Remove");

		// Focus lands on Keep my account when deleting asks, so it names what is asked.
		const keep = dialog.querySelector(".shell-danger-zone .shell-delete-cancel") as HTMLElement;
		const described = (keep.getAttribute("aria-describedby") ?? "").split(" ").map((id) => doc.getElementById(id)?.textContent);
		assert.deepEqual(described, [word("chrome_delete_title"), word("chrome_delete_body")]);
		box._dispose();
	});
});
