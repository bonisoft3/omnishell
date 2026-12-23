import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import "@test/harness";
import { parseHTML } from "linkedom";
import { checkApp, type Finding } from "../check-i18n.ts";
import { CHROME_KEYS, chromeText } from "../interpreter/chrome.js";
import { providersOffered, renderLogin, renderSession, renderSignin, withStepUp } from "../interpreter/signin.js";

const settle = (ms = 25) => new Promise((r) => setTimeout(r, ms));

// A device whose one passkey the server no longer holds: the sign-in comes
// back as a device with nothing of this app's, the case that makes an account
// where passkeys sign up and is told where one is added where they are only
// enrolled.
async function deviceWithNone(passkeys: string | undefined) {
	const prev = {
		document: (globalThis as any).document,
		location: Object.getOwnPropertyDescriptor(globalThis, "location"),
		credentials: Object.getOwnPropertyDescriptor(navigator, "credentials"),
		fetch: globalThis.fetch,
	};
	const { window } = parseHTML("<!doctype html><html><body><div id=mount></div></body></html>");
	(globalThis as any).document = window.document;
	Object.defineProperty(globalThis, "location", { configurable: true, value: new URL("https://app.test/") });
	const buf = new Uint8Array([1, 2, 3]).buffer;
	Object.defineProperty(navigator, "credentials", {
		configurable: true,
		value: {
			get: async () => ({
				id: "AQID", rawId: buf, type: "public-key", getClientExtensionResults: () => ({}),
				response: { clientDataJSON: buf, authenticatorData: buf, signature: buf, userHandle: null },
			}),
		},
	});
	const asked: string[] = [];
	globalThis.fetch = (async (url: string | URL) => {
		const p = new URL(String(url), "https://app.test").pathname;
		asked.push(p);
		if (p === "/auth/login/start") return Response.json({ challenge: "AQID", rpId: "app.test", state: "s" });
		if (p === "/auth/login/verify") return Response.json({ error: "unknown credential", unknownCredential: true }, { status: 401 });
		return Response.json({ error: "unexpected" }, { status: 500 });
	}) as typeof fetch;
	try {
		const mount = window.document.getElementById("mount")!;
		const cfg = { app: "test", auth: { required: true, guests: false, service: "/auth", providers: ["google"], ...(passkeys ? { passkeys } : {}) } };
		void renderLogin(mount, cfg, (k: string) => chromeText(k));
		mount.querySelector("form")!.dispatchEvent(new window.Event("submit", { cancelable: true }));
		await settle(50);
		return {
			error: mount.querySelector(".login-error") as HTMLElement,
			named: mount.querySelector(".shell-name-back") !== null,
			asked,
		};
	} finally {
		(globalThis as any).document = prev.document;
		if (prev.location) Object.defineProperty(globalThis, "location", prev.location);
		else delete (globalThis as any).location;
		if (prev.credentials) Object.defineProperty(navigator, "credentials", prev.credentials);
		else delete (navigator as any).credentials;
		globalThis.fetch = prev.fetch;
	}
}

Deno.test("a device with no passkey is asked a name where passkeys sign up, and told where one is added where they are enrolled", async () => {
	const signup = await deviceWithNone(undefined);
	assert.equal(signup.named, true);
	const enrolled = await deviceWithNone("enrolled");
	assert.equal(enrolled.named, false);
	assert.equal(enrolled.error.hasAttribute("hidden"), false);
	assert.equal(enrolled.error.querySelector(".login-error-text")!.textContent, chromeText("chrome_passkey_enrolled_only"));
	assert.ok(!enrolled.asked.includes("/auth/register/start"), "an enrolled-only app asked to make an account");
});

Deno.test("checkI18n requires CHROME_KEYS.enrolled only where passkeys are enrolled", async () => {
	const dir = await Deno.makeTempDir({ prefix: "i18n-enrolled-" });
	try {
		await Deno.mkdir(`${dir}/shell/screens`, { recursive: true });
		await Deno.mkdir(`${dir}/messages`, { recursive: true });
		await Deno.writeTextFile(`${dir}/shell/screens/home.html`, `<main><h1>Home</h1></main>`);
		await Deno.writeTextFile(`${dir}/shell/screens/home.css`, ``);
		const shell = (passkeys: string) => ({
			app: "test",
			nav: "none",
			tables: ["deck"],
			i18n: { default: "en", locales: { en: { path: "/" }, es: { path: "/es" } } },
			routes: [{ path: "/", screen: "home", files: { html: "shell/screens/home.html", css: "shell/screens/home.css" } }],
			auth: { required: false, providers: [], passkeys },
		});
		await Deno.writeTextFile(`${dir}/messages/en.json`, JSON.stringify({}));
		await Deno.writeTextFile(`${dir}/messages/es.json`, JSON.stringify({}));
		const missing = async () => (await checkApp(pathToFileURL(dir + "/"))).findings
			.filter((f: Finding) => CHROME_KEYS.enrolled.some((k) => f.message.includes(`"${k}"`))).length;
		await Deno.writeTextFile(`${dir}/shell/shell.json`, JSON.stringify(shell("signup")));
		assert.equal(await missing(), 0);
		await Deno.writeTextFile(`${dir}/shell/shell.json`, JSON.stringify(shell("enrolled")));
		assert.equal(await missing(), CHROME_KEYS.enrolled.length * 2);
	} finally {
		await Deno.remove(dir, { recursive: true });
	}
});

// The auth service keeps the link an admitting app lets the account's passkeys
// in by; "sign in again" would send the reader round to the same refusal.
Deno.test("removing the link that admits the account's passkeys says it is kept, not that the session is stale", async () => {
	const prev = { document: (globalThis as any).document, location: Object.getOwnPropertyDescriptor(globalThis, "location"), fetch: globalThis.fetch };
	const { window } = parseHTML("<!doctype html><html><body></body></html>");
	(globalThis as any).document = window.document;
	Object.defineProperty(globalThis, "location", { configurable: true, value: new URL("https://app.test/") });
	try {
		const passkey = { kind: "passkey", id: "k1", current: true };
		const google = { kind: "provider", provider: "google", issuer: "https://accounts.google.com", sub: "g1", email: "ada@example.test", current: false };
		globalThis.fetch = (async (url: string | URL) => {
			const p = new URL(String(url), "https://app.test").pathname;
			if (p === "/auth/ways") return Response.json({ ways: [passkey, google], recent: true, recovery: true, recoveryCodes: { remaining: 0, total: 0 } });
			if (p === "/auth/ways/remove") return Response.json({ error: "the link that admits this account's passkeys" }, { status: 409 });
			return new Response("not found", { status: 404 });
		}) as typeof fetch;
		const cfg = { app: "test", auth: { service: "/auth", admission: true, passkeys: "enrolled", providers: ["google"] }, routes: [], i18n: { default: "en" } };
		const store = { subscribe: () => () => {}, query: async () => [] };
		const box = renderSession({ token: "t", user: { id: "u1", handle: "ada-1" } }, cfg, store, (k: string) => chromeText(k), null, async () => {}) as HTMLElement & { _dispose: () => void };
		window.document.body.append(box);
		await settle();
		box.querySelector(".shell-account-security")!.dispatchEvent(new window.Event("click", { bubbles: true }));
		await settle();
		const dialog = window.document.querySelector("dialog.shell-account-dialog")!;
		dialog.querySelector(".shell-way-remove")!.dispatchEvent(new window.Event("click", { bubbles: true }));
		await settle(50);
		assert.equal(dialog.querySelector(".shell-ways-note")!.textContent, chromeText("chrome_way_admits_passkeys"));
		box._dispose();
	} finally {
		(globalThis as any).document = prev.document;
		if (prev.location) Object.defineProperty(globalThis, "location", prev.location);
		else delete (globalThis as any).location;
		globalThis.fetch = prev.fetch;
	}
});

Deno.test("checkI18n requires CHROME_KEYS.admission only where the app admits sign-ins", async () => {
	const dir = await Deno.makeTempDir({ prefix: "i18n-admission-" });
	try {
		await Deno.mkdir(`${dir}/shell/screens`, { recursive: true });
		await Deno.mkdir(`${dir}/messages`, { recursive: true });
		await Deno.writeTextFile(`${dir}/shell/screens/home.html`, `<main><h1>Home</h1></main>`);
		await Deno.writeTextFile(`${dir}/shell/screens/home.css`, ``);
		await Deno.writeTextFile(`${dir}/messages/en.json`, JSON.stringify({}));
		const shell = (auth: object) => ({
			app: "test", nav: "none", tables: ["deck"],
			i18n: { default: "en", locales: { en: { path: "/" } } },
			routes: [{ path: "/", screen: "home", files: { html: "shell/screens/home.html", css: "shell/screens/home.css" } }],
			auth: { required: true, providers: ["google"], ...auth },
		});
		const missing = async () => (await checkApp(pathToFileURL(dir + "/"))).findings
			.filter((f: Finding) => CHROME_KEYS.admission.some((k) => f.message.includes(`"${k}"`))).length;
		await Deno.writeTextFile(`${dir}/shell/shell.json`, JSON.stringify(shell({})));
		assert.equal(await missing(), 0);
		await Deno.writeTextFile(`${dir}/shell/shell.json`, JSON.stringify(shell({ admission: true })));
		assert.equal(await missing(), CHROME_KEYS.admission.length);
	} finally {
		await Deno.remove(dir, { recursive: true });
	}
});

// One shell runs the dev stack, whose passkeys sign up, and the release that
// enrolls them: the mode is the deployment's, as its auth service says, not
// the program's the shell was built with.
Deno.test("the passkeys mode is the auth service's, whatever the shell was built with", async () => {
	const prev = globalThis.fetch;
	const answering = (body: object) => {
		globalThis.fetch = (async () => Response.json(body)) as typeof fetch;
	};
	try {
		const cfg = { auth: { service: "/auth", providers: ["google"], passkeys: "enrolled" } };
		answering({ providers: [], credential: {}, passkeys: "signup" });
		assert.deepEqual(await providersOffered(cfg), { providers: [], credential: {}, passkeys: "signup" });
		answering({ providers: ["google"], credential: {}, passkeys: "enrolled" });
		assert.equal((await providersOffered({ auth: { service: "/auth", providers: ["google"] } })).passkeys, "enrolled");
		// An auth service mid-rollout, of the release before, says none: the built mode stands.
		answering({ providers: ["google"], credential: {} });
		assert.deepEqual(await providersOffered(cfg), { providers: ["google"], credential: {} });
		answering({ providers: ["google"], credential: {}, passkeys: "step-up" });
		assert.deepEqual(await providersOffered(cfg), { providers: ["google"], credential: {}, passkeys: "step-up" });
		answering({ providers: ["google"], credential: {}, passkeys: "off" });
		assert.deepEqual(await providersOffered(cfg), { providers: ["google"], credential: {}, passkeys: "off" });
		answering({ providers: ["google"], credential: {}, passkeys: "never" });
		await assert.rejects(providersOffered(cfg), /says passkeys "never", not signup, enrolled, step-up, or off/);
	} finally {
		globalThis.fetch = prev;
	}
});

Deno.test("passkeys off hides passkey controls, login hint, and enroll button, and skips askAhead", async () => {
	const prev = {
		window: (globalThis as any).window,
		document: (globalThis as any).document,
		location: Object.getOwnPropertyDescriptor(globalThis, "location"),
		pkc: Object.getOwnPropertyDescriptor(globalThis, "PublicKeyCredential"),
		fetch: globalThis.fetch,
	};
	const { window } = parseHTML("<!doctype html><html><body><div id=mount></div></body></html>");
	(globalThis as any).window = window;
	(globalThis as any).document = window.document;
	Object.defineProperty(globalThis, "location", { configurable: true, value: new URL("https://app.test/") });
	Object.defineProperty(globalThis, "PublicKeyCredential", { configurable: true, value: class {} });
	const asked: string[] = [];
	globalThis.fetch = (async (url: string | URL) => {
		const p = new URL(String(url), "https://app.test").pathname;
		asked.push(p);
		if (p === "/auth/ways") {
			return Response.json({
				ways: [{ kind: "provider", provider: "google", issuer: "https://accounts.google.com", sub: "g1", email: "ada@example.test", current: true }],
				recent: true,
				recovery: false,
				recoveryCodes: { remaining: 0, total: 0 },
			});
		}
		return Response.json({ error: "unexpected" }, { status: 500 });
	}) as typeof fetch;
	try {
		const cfg = { app: "test", auth: { required: true, guests: false, service: "/auth", passkeys: "off", providers: ["google"] }, routes: [], i18n: { default: "en" } };
		// Nav sign-in keeps opener visible for Google, keeps device button hidden, skips askAhead.
		const box = renderSignin(cfg);
		window.document.body.append(box);
		await settle();
		assert.equal((box.querySelector(".shell-signin") as HTMLElement).hidden, false);
		assert.equal((box.querySelector(".shell-passkey") as HTMLElement).hidden, true);
		assert.ok(box.querySelector('.shell-provider[data-provider="google"]'));
		assert.ok(!asked.includes("/auth/login/start"), "renderSignin pre-fetched a passkey challenge when passkeys are off");

		// Full-page login gate omits passkey button and hint, keeps Google link, skips askAhead, ignores submit.
		const mount = window.document.getElementById("mount")!;
		void renderLogin(mount, cfg, (k: string) => chromeText(k));
		mount.querySelector("form")!.dispatchEvent(new window.Event("submit", { cancelable: true }));
		await settle();
		assert.equal(mount.querySelector(".login-passkey"), null);
		assert.equal(mount.querySelector(".login-hint"), null);
		assert.equal(mount.querySelector("form")!.getAttribute("aria-describedby"), null);
		assert.ok(mount.querySelector('.login-provider[data-provider="google"]'));
		assert.ok(!asked.includes("/auth/login/start"), "renderLogin requested a passkey challenge when passkeys are off");

		// Ways in dialog omits + Passkey enroll button.
		const store = { subscribe: () => () => {}, query: async () => [] };
		const sessionBox = renderSession({ token: "t", user: { id: "u1", handle: "ada-1" } }, cfg, store, (k: string) => chromeText(k), null, async () => {}) as HTMLElement & { _dispose: () => void };
		window.document.body.append(sessionBox);
		await settle();
		sessionBox.querySelector(".shell-account-security")!.dispatchEvent(new window.Event("click", { bubbles: true }));
		await settle();
		const dialog = window.document.querySelector("dialog.shell-account-dialog")!;
		assert.equal(dialog.querySelector(".shell-way-passkey"), null);
		sessionBox._dispose();
	} finally {
		(globalThis as any).window = prev.window;
		(globalThis as any).document = prev.document;
		if (prev.location) Object.defineProperty(globalThis, "location", prev.location);
		else delete (globalThis as any).location;
		if (prev.pkc) Object.defineProperty(globalThis, "PublicKeyCredential", prev.pkc);
		else delete (globalThis as any).PublicKeyCredential;
		globalThis.fetch = prev.fetch;
	}
});

// Stored passkeys remain listed for removal in off mode, so canStepUp must
// ignore them on a stale provider session and offer broker reauth instead.
Deno.test("passkeys off offers broker reauth instead of passkey step-up when stored passkeys exist", async () => {
	const prev = {
		window: (globalThis as any).window,
		document: (globalThis as any).document,
		location: Object.getOwnPropertyDescriptor(globalThis, "location"),
		pkc: Object.getOwnPropertyDescriptor(globalThis, "PublicKeyCredential"),
		fetch: globalThis.fetch,
	};
	const { window } = parseHTML("<!doctype html><html><body></body></html>");
	(globalThis as any).window = window;
	(globalThis as any).document = window.document;
	Object.defineProperty(globalThis, "location", { configurable: true, value: new URL("https://app.test/") });
	Object.defineProperty(globalThis, "PublicKeyCredential", { configurable: true, value: class {} });
	globalThis.fetch = (async (url: string | URL) => {
		const p = new URL(String(url), "https://app.test").pathname;
		if (p === "/auth/ways") {
			return Response.json({
				ways: [
					{ kind: "passkey", id: "k1", current: false },
					{ kind: "provider", provider: "google", issuer: "https://accounts.google.com", sub: "g1", email: "ada@example.test", current: true, manageUrl: "/auth/oidc/google/manage" },
				],
				recent: false,
				recovery: false,
				recoveryCodes: { remaining: 0, total: 0 },
			});
		}
		return Response.json({ error: "unexpected" }, { status: 500 });
	}) as typeof fetch;
	try {
		const cfg = { app: "test", auth: { service: "/auth", passkeys: "off", providers: ["google"] }, routes: [], i18n: { default: "en" } };
		const store = { subscribe: () => () => {}, query: async () => [] };
		const sessionBox = renderSession({ token: "t", user: { id: "u1", handle: "ada-1" } }, cfg, store, (k: string) => chromeText(k), null, async () => {}) as HTMLElement & { _dispose: () => void };
		window.document.body.append(sessionBox);
		await settle();
		sessionBox.querySelector(".shell-account-security")!.dispatchEvent(new window.Event("click", { bubbles: true }));
		await settle();
		const dialog = window.document.querySelector("dialog.shell-account-dialog")!;
		assert.equal(dialog.querySelector(".shell-way-passkey"), null);
		assert.equal(dialog.querySelector(".shell-way-remove"), null);
		assert.equal((dialog.querySelector(".shell-way-reauth") as HTMLElement).hidden, false);
		sessionBox._dispose();
	} finally {
		(globalThis as any).window = prev.window;
		(globalThis as any).document = prev.document;
		if (prev.location) Object.defineProperty(globalThis, "location", prev.location);
		else delete (globalThis as any).location;
		if (prev.pkc) Object.defineProperty(globalThis, "PublicKeyCredential", prev.pkc);
		else delete (globalThis as any).PublicKeyCredential;
		globalThis.fetch = prev.fetch;
	}
});

Deno.test("passkeys step-up hides login passkey controls and hint while keeping Ways in enroll and step-up active", async () => {
	const prev = {
		window: (globalThis as any).window,
		document: (globalThis as any).document,
		location: Object.getOwnPropertyDescriptor(globalThis, "location"),
		pkc: Object.getOwnPropertyDescriptor(globalThis, "PublicKeyCredential"),
		fetch: globalThis.fetch,
	};
	const { window } = parseHTML("<!doctype html><html><body><div id=mount></div></body></html>");
	(globalThis as any).window = window;
	(globalThis as any).document = window.document;
	Object.defineProperty(globalThis, "location", { configurable: true, value: new URL("https://app.test/") });
	Object.defineProperty(globalThis, "PublicKeyCredential", { configurable: true, value: class {} });
	const asked: string[] = [];
	let waysPayload: Array<Record<string, unknown>> = [
		{ kind: "passkey", id: "k1", current: false, removable: true },
		{ kind: "provider", provider: "google", issuer: "https://accounts.google.com", sub: "g1", email: "ada@example.test", current: true, removable: false, manageUrl: "/auth/oidc/google/manage" },
	];
	let isRecent = false;
	let removed = false;
	const prevCredentials = Object.getOwnPropertyDescriptor(navigator, "credentials");
	const buf = new Uint8Array([1, 2, 3]).buffer;
	Object.defineProperty(navigator, "credentials", {
		configurable: true,
		value: {
			get: async () => ({
				id: "k2", rawId: buf, type: "public-key", getClientExtensionResults: () => ({}),
				response: { clientDataJSON: buf, authenticatorData: buf, signature: buf, userHandle: null },
			}),
		},
	});
	globalThis.fetch = (async (url: string | URL) => {
		const p = new URL(String(url), "https://app.test").pathname;
		asked.push(p);
		if (p === "/auth/ways") {
			return Response.json({ ways: waysPayload, recent: isRecent, recovery: false, recoveryCodes: { remaining: 0, total: 0 } });
		}
		if (p === "/auth/ways/remove") {
			if (!isRecent) return Response.json({ error: "insufficient_user_authentication", max_age: 600 }, { status: 401 });
			removed = true;
			waysPayload = waysPayload.filter((w) => w.id !== "k1");
			return Response.json({ removed: true });
		}
		if (p === "/auth/step-up/start") return Response.json({ state: "s", challenge: "AQID", rpId: "app.test", allowCredentials: [{ id: "k1" }, { id: "k2" }] });
		if (p === "/auth/step-up/verify") {
			isRecent = true;
			waysPayload = waysPayload.map((w) => ({ ...w, current: w.id === "k2", removable: w.kind === "passkey" && w.id !== "k2" }));
			return Response.json({ token: "fresh", user: { id: "u1", handle: "ada-1" } });
		}
		return Response.json({ error: "unexpected" }, { status: 500 });
	}) as typeof fetch;
	try {
		const cfg = { app: "test", auth: { required: true, guests: false, service: "/auth", passkeys: "step-up", providers: ["google"] }, routes: [], i18n: { default: "en" } };
		const box = renderSignin(cfg);
		window.document.body.append(box);
		await settle();
		assert.equal((box.querySelector(".shell-signin") as HTMLElement).hidden, false);
		assert.equal((box.querySelector(".shell-passkey") as HTMLElement).hidden, true);
		assert.ok(!asked.includes("/auth/login/start"), "renderSignin pre-fetched a passkey challenge in step-up mode");

		const mount = window.document.getElementById("mount")!;
		void renderLogin(mount, cfg, (k: string) => chromeText(k));
		mount.querySelector("form")!.dispatchEvent(new window.Event("submit", { cancelable: true }));
		await settle();
		assert.equal(mount.querySelector(".login-passkey"), null);
		assert.equal(mount.querySelector(".login-hint"), null);
		assert.ok(mount.querySelector('.login-provider[data-provider="google"]'));
		assert.ok(!asked.includes("/auth/login/start"), "renderLogin requested a passkey challenge in step-up mode");

		const store = { subscribe: () => () => {}, query: async () => [] };
		const sessionBox = renderSession({ token: "t", user: { id: "u1", handle: "ada-1" } }, cfg, store, (k: string) => chromeText(k), null, async () => {}) as HTMLElement & { _dispose: () => void };
		window.document.body.append(sessionBox);
		await settle();
		sessionBox.querySelector(".shell-account-security")!.dispatchEvent(new window.Event("click", { bubbles: true }));
		await settle();
		const dialog = window.document.querySelector("dialog.shell-account-dialog")!;
		assert.ok(dialog.querySelector(".shell-way-passkey"), "step-up mode keeps + Passkey enroll button");
		assert.equal(dialog.querySelector(".shell-way-remove"), null, "sole passkey cannot be removed via itself when stale");
		assert.equal((dialog.querySelector(".shell-way-reauth") as HTMLElement).hidden, true, "step-up mode keeps canStepUp active");
		sessionBox._dispose();

		// With two passkeys, stepping up with the second lets Remove succeed for the first.
		waysPayload = [
			{ kind: "passkey", id: "k1", current: false, removable: true },
			{ kind: "passkey", id: "k2", current: false, removable: true },
			{ kind: "provider", provider: "google", issuer: "https://accounts.google.com", sub: "g1", email: "ada@example.test", current: true, removable: false, manageUrl: "/auth/oidc/google/manage" },
		];
		const twoBox = renderSession({ token: "t", user: { id: "u1", handle: "ada-1" } }, cfg, store, (k: string) => chromeText(k), null, async () => {}) as HTMLElement & { _dispose: () => void };
		window.document.body.append(twoBox);
		await settle();
		twoBox.querySelector(".shell-account-security")!.dispatchEvent(new window.Event("click", { bubbles: true }));
		await settle();
		const twoDialogs = window.document.querySelectorAll("dialog.shell-account-dialog");
		const twoDialog = twoDialogs[twoDialogs.length - 1]!;
		const removeBtn = twoDialog.querySelector(".shell-way-remove") as HTMLElement;
		assert.ok(removeBtn, "passkey is removable via a second passkey");
		removeBtn.dispatchEvent(new window.Event("click", { bubbles: true }));
		await settle(100);
		assert.equal(removed, true);
		assert.ok(asked.includes("/auth/step-up/start"));
		assert.ok(asked.includes("/auth/step-up/verify"));
		// After stepping up, server-computed removable: false hides Remove on the sole provider link.
		assert.equal(twoDialog.querySelector(".shell-way-remove"), null, "sole provider cannot be removed after step-up");
		twoBox._dispose();
		// Server removable: true still governs even when provider name is absent from cfg.auth.providers.
		waysPayload = [
			{ kind: "passkey", id: "k2", current: false, removable: true },
			{ kind: "provider", provider: "broker-alias", issuer: "https://accounts.google.com", sub: "g1", email: "ada@example.test", current: true, removable: false },
		];
		isRecent = true;
		const aliasBox = renderSession({ token: "t", user: { id: "u1", handle: "ada-1" } }, cfg, store, (k: string) => chromeText(k), null, async () => {}) as HTMLElement & { _dispose: () => void };
		window.document.body.append(aliasBox);
		await settle();
		aliasBox.querySelector(".shell-account-security")!.dispatchEvent(new window.Event("click", { bubbles: true }));
		await settle();
		const aliasDialogs = window.document.querySelectorAll("dialog.shell-account-dialog");
		assert.ok(aliasDialogs[aliasDialogs.length - 1]!.querySelector(".shell-way-remove"), "honors server removable: true regardless of provider name");
		aliasBox._dispose();
	} finally {
		if (prevCredentials) Object.defineProperty(navigator, "credentials", prevCredentials);
		else delete (navigator as any).credentials;
		(globalThis as any).window = prev.window;
		(globalThis as any).document = prev.document;
		if (prev.location) Object.defineProperty(globalThis, "location", prev.location);
		else delete (globalThis as any).location;
		if (prev.pkc) Object.defineProperty(globalThis, "PublicKeyCredential", prev.pkc);
		else delete (globalThis as any).PublicKeyCredential;
		globalThis.fetch = prev.fetch;
	}
});

Deno.test("withStepUp skips WebAuthn step-up when allowStepUp is false", async () => {
	const prev = globalThis.fetch;
	const asked: string[] = [];
	globalThis.fetch = (async (url: string | URL) => {
		asked.push(new URL(String(url), "https://app.test").pathname);
		throw new Error("should not call step-up endpoint");
	}) as typeof fetch;
	try {
		const refused = Object.assign(new Error("insufficient"), { status: 401, body: { error: "insufficient_user_authentication" } });
		let calls = 0;
		await assert.rejects(
			withStepUp("/auth", () => {
				calls++;
				throw refused;
			}, () => { throw new Error("unexpected upgrade"); }, { allowStepUp: false }),
			/insufficient/,
		);
		assert.equal(calls, 1);
		assert.deepEqual(asked, []);
	} finally {
		globalThis.fetch = prev;
	}
});
