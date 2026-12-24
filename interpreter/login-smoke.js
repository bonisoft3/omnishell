// Deno smoke: the terminal-owned login screen gates the app before any store
// boots, and comes down once a session exists. The WebAuthn ceremony is not
// exercised — deno has no authenticator,
// and the ceremony belongs to the auth service's own tests; the guest door
// needs none, which is what makes the second case drivable here.
import assert from "node:assert/strict";
import { parseHTML } from "npm:linkedom@0.18.15";

const CONFIG_YAML = `
app: smoke
auth:
  required: true
  service: /auth
tables: []
routes:
  - path: /
    screen: home
    nav: {label: Home}
    files: {html: shell/screens/home.html, css: shell/screens/home.css, handlers: []}
`;

// The same app with a catalogue of its own: the gate is terminal chrome, so it
// is outside every screen's markup and only the catalogue can reach it.
const TRANSLATED_YAML = `
app: smoke
auth:
  required: true
  service: /auth
i18n:
  default: pt-BR
  locales:
    pt-BR: {path: pt-br}
tables: []
routes:
  - path: /
    screen: home
    nav: {label: Home, key: nav_home}
    files: {html: shell/screens/home.html, css: shell/screens/home.css, handlers: []}
`;

const CATALOGUE = {
  chrome_signin_hint: "Um toque com sua passkey.",
  chrome_signin: "Continuar com este aparelho",
  chrome_signin_guest: "Entrar como convidado",
  chrome_signin_failed: "Não deu certo. Tente de novo.",
  nav_home: "Início",
};

// The same gate offering a provider beside the passkey.
const PROVIDER_YAML = CONFIG_YAML.replace("  service: /auth\n", "  service: /auth\n  providers: [google]\n");

const SCREEN_HTML = `<section class="screen" data-screen="home"><h2>Home</h2></section>`;

// `cookie` is the jar the auth service left; `provider` answers its session
// exchange with a status, and the requests the boot made are in `asked`.
// An account signed in by its one passkey, long enough ago that changing its
// ways needs a sign-in first, and not asked to set up recovery.
const ONE_WAY = { ways: [{ kind: "passkey", id: "c1", added: null, current: true }], recent: false, recovery: false };

function boot({ config = CONFIG_YAML, catalogue = null, guestFails = false, cookie = "", provider = 200, expiredToken = null, ways = () => ONE_WAY } = {}) {
  const { document, Event } = parseHTML(
    "<!doctype html><html><head></head><body><div id=shell></div></body></html>",
  );
  globalThis.document = document;
  globalThis.window = globalThis;
  // These are independent pages, not outbox peers; native Deno channels make
  // their stores wait for a cross-tab election before session teardown.
  globalThis.BroadcastChannel = undefined;
  globalThis.addEventListener = () => {};
  globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
  globalThis.scrollTo = () => {};
  Object.defineProperty(globalThis, "scrollY", { get: () => 0, configurable: true });
  let jar = cookie;
  Object.defineProperty(document, "cookie", {
    get: () => jar,
    // Only clearing is ever written here, and only the hint.
    set: (value) => {
      if (!/^mecha_session_hint=; Path=\/; Max-Age=0$/.test(value)) throw new Error(`unexpected cookie write ${value}`);
      jar = jar.split(";").filter((c) => !c.trim().startsWith("mecha_session_hint=")).join(";");
    },
    configurable: true,
  });
  const asked = [];
  const reloads = [];
  Object.defineProperty(globalThis, "location", {
    value: { href: "http://localhost:8080/?page=2", pathname: "/", search: "?page=2", hash: "", reload: () => reloads.push(true) },
    configurable: true,
  });
  sessionStorage.clear();
  localStorage.clear();
  globalThis.fetch = (url, init) => {
    const u = String(url);
    asked.push(`${init?.method ?? "GET"} ${u}`);
    if (u.endsWith("/auth/session")) {
      if (provider !== 200) return Promise.resolve(new Response("{}", { status: provider }));
      return Promise.resolve(new Response(JSON.stringify({ token: "g", user: { id: "u-google", handle: "amber-fox-12" } })));
    }
    if (u.endsWith("/auth/signout")) return Promise.resolve(new Response(null, { status: 204 }));
    if (u.includes("/auth/ways")) return Promise.resolve(Response.json(ways(u)));
    if (u.includes("/crud/app_user")) {
      if (expiredToken && init?.headers?.Authorization === `Bearer ${expiredToken}`) return Promise.resolve(new Response("{}", { status: 401 }));
      return Promise.resolve(new Response(JSON.stringify([{ id: "u-google" }])));
    }
    if (u.endsWith("shell.yaml")) return Promise.resolve(new Response(config));
    // The device takes up the guest minted ahead of it, and lets a session go.
    if (u.endsWith("/auth/session/adopt") || u.endsWith("/auth/signout")) return Promise.resolve(new Response(null, { status: 204 }));
    if (u.endsWith("/auth/guest")) {
      if (guestFails) return Promise.resolve(new Response("the door is bolted", { status: 500 }));
      return Promise.resolve(
        new Response(JSON.stringify({ token: "t", user: { id: "u1", handle: "sunlit-fox-01", guest: true } }), {
          headers: { "Content-Type": "application/json" },
        }),
      );
    }
    if (u.includes("/messages/")) {
      if (catalogue === null) return Promise.resolve(new Response("{}", { status: 404 }));
      return Promise.resolve(new Response(JSON.stringify(catalogue)));
    }
    if (u.endsWith(".html")) return Promise.resolve(new Response(SCREEN_HTML));
    if (u.endsWith(".css")) return Promise.resolve(new Response(""));
    if (u.endsWith("/auth/oidc")) return Promise.resolve(Response.json({ passkeys: "signup", providers: ["google", "apple", "github", "facebook"] }));
    // A consenting app with a server records the choice and the landing's clicks.
    if (u.endsWith("/crud/rpc/record_consent") || u.endsWith("/crud/rpc/record_attribution")) return Promise.resolve(new Response(null, { status: 204 }));
    return Promise.reject(new Error(`unexpected fetch ${u}`));
  };
  return { document, Event, mount: document.getElementById("shell"), asked, reloads, jar: () => jar };
}

const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));

Deno.test({
  name: "createShell gates on the login screen when auth is required",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const { mount } = boot();
    const { createShell } = await import("./shell.js");
    // Never awaited to completion: the login promise stays pending until a
    // ceremony succeeds, which this case deliberately does not drive.
    createShell({ config: "./shell.yaml", mount });
    await settle();

    const assert = (cond, msg) => {
      if (!cond) throw new Error(`smoke failed: ${msg}\n${mount.innerHTML}`);
    };
    const form = mount.querySelector(".shell-login form");
    assert(form, "login form rendered");
    assert(form.getAttribute("aria-labelledby") === "shell-login-title", "the form is named by the app heading");
    assert(form.querySelector(".login-error").getAttribute("role") === "alert", "ceremony failures are announced");
    assert(mount.querySelector(".login-mark").getAttribute("aria-hidden") === "true", "the decorative mark is silent");
    assert(mount.querySelector("h1").textContent === "smoke", "app title shown");
    // One way in, the device, which makes the account where nothing is saved,
    // and the guest door beside it (origin-independent by doctrine). This app
    // declares no catalogue, so the words are the terminal's own: what it
    // ships standalone, and what every app that never asked to be translated
    // keeps.
    const labels = [...form.querySelectorAll(".login-actions button")].map((b) => b.textContent);
    assert(labels.join("|") === "Continue with this device|Continue as guest", `device, guest; got ${labels}`);
    assert(localStorage.getItem("pronto-token") === null, "no session stored");
  },
});

Deno.test({
  name: "a person-only gate drops a previously issued guest token before mounting household screens",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const config = CONFIG_YAML.replace("required: true", "required: true\n  guests: false");
    const { mount, asked } = boot({ config, provider: 401 });
    const payload = btoa(JSON.stringify({ sub: "old", role: "app_user", iss: "mecha:stack", acr: "0" }));
    localStorage.setItem("pronto-token", JSON.stringify({ token: `header.${payload}.sig`, user: { id: "old" } }));
    const { createShell } = await import("./shell.js");
    createShell({ config: "./shell.yaml", mount });
    await settle();
    assert(mount.querySelector(".login-passkey"), "can sign in with a passkey");
    assert(!mount.querySelector(".login-guest"), "guest admission is disabled");
    assert(!mount.querySelector(".shell-screen"), "no household screen mounted");
    assert(localStorage.getItem("pronto-token") === null, "old guest cleared");
    assert(!asked.some((req) => req.includes("/crud/")), "guest never requests household data");
  },
});

Deno.test({
  name: "a kept local app reopens for its account on transport failure, never on a refused session",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const config = PROVIDER_YAML.replace("required: true", "required: true\n  guests: false").replace("screen: home", "screen: home\n    offlineReads: local");
    const { createShell } = await import("./shell.js");
    for (const status of [401, 503, 0]) {
      const { mount, document } = boot({ config, cookie: "mecha_session_hint=1" });
      document.head.innerHTML = '<meta name="pronto-kept">';
      const claims = { sub: "known", iss: "mecha:stack", role: "app_user", acr: "phr" };
      const held = JSON.stringify({ token: `h.${btoa(JSON.stringify(claims))}.s`, user: { id: "known" } });
      localStorage.setItem("pronto-token", held);
      const fetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        if (String(url) === "/auth/session" && status) return Promise.resolve(new Response(null, { status }));
        if (!status && /^\/(auth|crud)\//.test(String(url))) return Promise.reject(new TypeError("offline"));
        return fetch(url, init);
      };
      const start = createShell({ config: "./shell.yaml", mount });
      if (status === 401) {
        await settle();
        assert(mount.querySelector(".shell-login"));
        assert.equal(localStorage.getItem("pronto-token"), null);
      } else if (status) {
        await assert.rejects(start, /503 POST/);
        assert(!mount.querySelector(".shell-screen"));
      } else {
        await start;
        assert(mount.querySelector(".shell-screen"));
        assert.equal(localStorage.getItem("pronto-token"), held);
      }
    }
  },
});

Deno.test({
  name: "offline startup needs a kept local entry and an unchanged, hinted person",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const { createShell } = await import("./shell.js");
    const local = CONFIG_YAML.replace("required: true", "required: true\n  guests: false").replace("screen: home", "screen: home\n    offlineReads: local");
    for (const reason of ["fresh", "remote", "entry", "tables", "return", "hint", "guest", "mismatch", "switched", "deleted"]) {
      const config = reason === "remote" ? local.replace("offlineReads: local", "offlineReads: replicated")
        : reason === "entry" ? local.replace("guests: false", "guests: false\n  entry: {rpc: seat, admit: owner, redirect: /other}")
        : reason === "tables" ? local.replace("tables: []", "tables: [item]") : local;
      const { mount, document } = boot({ config, cookie: reason === "hint" ? "" : "mecha_session_hint=1" });
      if (reason !== "fresh") document.head.innerHTML = '<meta name="pronto-kept">';
      if (reason === "return") location.hash = "#ways=synced";
      const claims = { sub: "known", iss: "mecha:stack", role: "app_user", acr: reason === "guest" ? "0" : "phr" };
      localStorage.setItem("pronto-token", JSON.stringify({ token: `h.${btoa(JSON.stringify(claims))}.s`, user: { id: reason === "mismatch" ? "other" : "known" } }));
      const fetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        if (String(url) === "/auth/session") return Promise.reject(new TypeError("offline"));
        if (String(url).startsWith("/crud/app_user")) {
          if (reason === "switched") localStorage.removeItem("pronto-token");
          if (reason === "deleted") return Promise.resolve(Response.json([]));
        }
        return fetch(url, init);
      };
      await assert.rejects(createShell({ config: "./shell.yaml", mount }), /offline|Account changed/, reason);
      assert(!mount.querySelector(".shell-screen"), reason);
    }
  },
});

Deno.test({
  name: "the entry RPC redirects a signed-in delegate before a deep-linked payroll screen reads data",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const config = CONFIG_YAML.replace("required: true", "required: true\n  guests: false\n  entry: {rpc: access_role, admit: employer, redirect: /household}");
    const { mount, asked } = boot({ config });
    globalThis.location.pathname = "/workers";
    let to;
    globalThis.location.replace = path => { to = path; };
    const payload = btoa(JSON.stringify({ iss: "mecha:stack", role: "app_user", sub: "known" }));
    const token = `head.${payload}.sig`;
    const previous = btoa(JSON.stringify({ iss: "mecha:stack", role: "app_user", sub: "previous" }));
    localStorage.setItem("pronto-token", JSON.stringify({ token: `head.${previous}.sig`, user: { id: "previous" } }));
    sessionStorage.setItem("pronto-release-recovery", "private draft");
    const fetch = globalThis.fetch;
    globalThis.fetch = (url, init) => {
      if (String(url) === "/auth/session") return Promise.resolve(Response.json({ token, user: { id: "known" } }));
      if (String(url) !== "/crud/rpc/access_role") return fetch(url, init);
      assert.equal(init.headers.Authorization, "Bearer " + token);
      assert.equal(init.method, "POST");
      return Promise.resolve(Response.json("employee"));
    };
    const { createShell } = await import("./shell.js");
    await createShell({ config: "./shell.yaml", mount });
    assert.equal(to, "/household");
    assert.equal(sessionStorage.getItem("pronto-release-recovery"), null);
    assert(!mount.querySelector(".shell-screen"));
    assert(!asked.some(req => req.includes("/electric/")));
  },
});

Deno.test({
  name: "the gate speaks the app's language, not the terminal's",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const { mount } = boot({ config: TRANSLATED_YAML, catalogue: CATALOGUE });
    const { createShell } = await import("./shell.js");
    createShell({ config: "./shell.yaml", mount });
    await settle();

    const assert = (cond, msg) => {
      if (!cond) throw new Error(`smoke failed: ${msg}\n${mount.innerHTML}`);
    };
    const form = mount.querySelector(".shell-login form");
    assert(form, "login form rendered");
    assert(form.getAttribute("aria-labelledby") === "shell-login-title", "the form is named by the app heading");
    assert(form.querySelector(".login-error").getAttribute("role") === "alert", "ceremony failures are announced");
    assert(mount.querySelector(".login-mark").getAttribute("aria-hidden") === "true", "the decorative mark is silent");
    // The gate is up before any route is mounted, so it resolves its own
    // language off the address — and its catalogue has to be in hand before the
    // auth branch runs, not after it beside the screens.
    assert(
      mount.querySelector(".login-hint").textContent === CATALOGUE.chrome_signin_hint,
      `the hint reads ${JSON.stringify(mount.querySelector(".login-hint").textContent)}`,
    );
    const labels = [...form.querySelectorAll(".login-actions button")].map((b) => b.textContent);
    assert(
      labels.join("|") === [CATALOGUE.chrome_signin, CATALOGUE.chrome_signin_guest].join("|"),
      `the catalogue's words, got ${labels}`,
    );
  },
});

Deno.test({
  name: "a door that will not open says so in the reader's language, and tells the console why",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const { Event, mount } = boot({ config: TRANSLATED_YAML, catalogue: CATALOGUE, guestFails: true });
    const logged = [];
    const console_error = console.error;
    console.error = (e) => logged.push(e);
    try {
      const { createShell } = await import("./shell.js");
      createShell({ config: "./shell.yaml", mount });
      await settle();
      mount.querySelector(".login-guest").dispatchEvent(new Event("click", { bubbles: true }));
      await settle(200);
    } finally {
      console.error = console_error;
    }

    const assert = (cond, msg) => {
      if (!cond) throw new Error(`smoke failed: ${msg}\n${mount.innerHTML}`);
    };
    const error = mount.querySelector(".login-error-text");
    assert(!mount.querySelector(".login-error").hasAttribute("hidden"), "the failure is on screen");
    // What failed is an HTTP status and a server's sentence — the platform's
    // own language, about a ceremony the reader never asked to see the shape
    // of. Painting it inline is how English reaches a translated screen.
    assert(
      error.textContent === CATALOGUE.chrome_signin_failed,
      `the error reads ${JSON.stringify(error.textContent)}`,
    );
    assert(
      logged.some((e) => String(e?.message ?? e).includes("500")),
      `the detail never reached the console: ${JSON.stringify(logged.map(String))}`,
    );
  },
});

Deno.test({
  name: "the login screen comes down once a session exists",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const { Event, mount } = boot();
    const { createShell } = await import("./shell.js");
    createShell({ config: "./shell.yaml", mount });
    await settle();

    const guest = [...mount.querySelectorAll(".shell-login button")].find(
      (b) => b.textContent === "Continue as guest",
    );
    if (!guest) throw new Error("smoke failed: no guest button");
    guest.dispatchEvent(new Event("click", { bubbles: true }));
    await settle(200);

    // The navigation stack appends its screens beside whatever is already
    // mounted rather than replacing it, so the gate has to take its own chrome
    // down. Left alone, the form outlives the sign-in it gated and sits above
    // every screen for the rest of the session.
    if (mount.querySelector(".shell-login")) {
      throw new Error(`smoke failed: login screen outlived the session\n${mount.innerHTML}`);
    }
    // A boot failure also empties the mount (the banner replaces its
    // children), so an absent form proves nothing on its own: the screen the
    // gate was guarding has to be the thing standing in its place.
    if (!mount.querySelector('[data-screen="home"]')) {
      throw new Error(`smoke failed: no screen behind the gate\n${mount.innerHTML}`);
    }
    if (localStorage.getItem("pronto-token") === null) {
      throw new Error("smoke failed: session not stored");
    }
  },
});

const check = (mount) => (cond, msg) => {
  if (!cond) throw new Error(`smoke failed: ${msg}\n${mount.innerHTML}`);
};

Deno.test({
  name: "a provider is a way in at the gate, a link that comes back to this address",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const { mount, asked } = boot({ config: PROVIDER_YAML.replace("providers: [google]", "providers: [google, github, facebook]") });
    const { createShell } = await import("./shell.js");
    createShell({ config: "./shell.yaml", mount });
    await settle();
    const assert = check(mount);
    const form = mount.querySelector(".shell-login form");
    assert(form, "login form rendered");
    assert(form.getAttribute("aria-labelledby") === "shell-login-title", "the form is named by the app heading");
    assert(form.querySelector(".login-error").getAttribute("role") === "alert", "ceremony failures are announced");
    assert(mount.querySelector(".login-mark").getAttribute("aria-hidden") === "true", "the decorative mark is silent");
    const google = form.querySelector(".login-provider");
    assert(form.querySelector(".login-actions").firstElementChild.matches(".login-provider"), "providers lead the action hierarchy");
    assert(google?.textContent === "Continue with Google", `the provider's word, got ${google?.textContent}`);
    assert(
      google.getAttribute("href") === "/auth/oidc/google/start?return=%2F%3Fpage%3D2",
      `the start, returning here, got ${google.getAttribute("href")}`,
    );
    const { providerName } = await import("./chrome.js");
    for (const [id, label] of [["github", "GitHub"], ["facebook", "Facebook"]]) {
      const link = form.querySelector(`.login-provider[data-provider="${id}"]`);
      assert(link?.textContent === `Continue with ${label}`, `the ${label} word, got ${link?.textContent}`);
      assert(link.getAttribute("href") === `/auth/oidc/${id}/start?return=%2F%3Fpage%3D2`, `wrong start for ${label}`);
      assert(providerName(id) === label, `wrong account label for ${id}`);
    }
    // The passkey's gesture and the guest door are as they were.
    const labels = [...form.querySelectorAll(".login-actions button")].map((b) => b.textContent);
    assert(labels.join("|") === "Continue with this device|Continue as guest", `buttons unchanged, got ${labels}`);
    // No hint, so nothing was asked of the auth service.
    assert(!asked.some((a) => a.includes("/oidc/")), `asked ${asked}`);
  },
});

Deno.test({
  name: "a reader sent back by the provider is signed in without the gate, and signs out of the provider too",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const { Event, mount, asked, reloads } = boot({ config: PROVIDER_YAML, cookie: "mecha_session_hint=1" });
    const { createShell } = await import("./shell.js");
    createShell({ config: "./shell.yaml", mount });
    await settle(200);
    const assert = check(mount);
    assert(!mount.querySelector(".shell-login"), "the gate stayed down");
    assert(mount.querySelector('[data-screen="home"]'), "the screen is up");
    assert(JSON.parse(localStorage.getItem("pronto-token")).user.id === "u-google", "the provider's session is the tab's");
    assert(asked.includes("POST /auth/session"), `asked ${asked}`);

    const out = document.querySelector(".shell-signout");
    assert(out, "a way out");
    out.dispatchEvent(new Event("click", { bubbles: true }));
    await settle();
    // Without the provider's cookie cleared, the reload adopts the session again.
    assert(asked.indexOf("POST /auth/signout") > asked.indexOf("POST /auth/session"), `asked ${asked}`);
    assert(reloads.length === 1, "reloaded once");
    assert(localStorage.getItem("pronto-token") === null, "the tab's session forgotten");
  },
});

Deno.test({
  name: "signing out forgets the account in place: no reload, the screens drawn again, the nav a visitor's without minting a guest",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const { document: doc, Event, mount, asked, reloads } = boot({ config: GUEST_YAML, cookie: "mecha_session_hint=1" });
    localStorage.setItem("pronto-token", JSON.stringify({ token: "tok-ada", user: { id: "u7", handle: "Ada-1a2b" }, passkey: { rpId: "localhost", userId: "dTc" } }));
    sessionStorage.setItem("pronto-release-recovery", JSON.stringify({ owner: '["subject","u7"]', screens: { home: {} } }));
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (url, init) => {
      const u = String(url);
      if (u.endsWith("/auth/signout")) {
        asked.push("POST /auth/signout");
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (u.endsWith("/auth/guest")) {
        asked.push("POST /auth/guest");
        return Promise.resolve(Response.json({ token: "tok-next", user: { id: "u8", handle: "pear-otter-0c1d", guest: true } }));
      }
      return prevFetch(url, init);
    };
    const { createShell } = await import("./shell.js");
    createShell({ config: "./shell.yaml", mount });
    await settle(200);
    const assert = check(mount);
    const before = mount.querySelector('[data-screen="home"]');
    assert(before && doc.body.dataset.auth === "user", "a person's screen is up");
    doc.querySelector("nav .shell-person").dispatchEvent(new Event("click", { bubbles: true }));
    doc.querySelector("nav .shell-signout").dispatchEvent(new Event("click", { bubbles: true }));
    await settle(200);
    assert(asked.includes("POST /auth/signout"), `the device's cookie is cleared, asked ${asked}`);
    assert(!asked.includes("POST /auth/guest"), `signing out mints no guest, asked ${asked}`);
    assert(reloads.length === 0, "nothing reloads");
    assert(!doc.documentElement.hasAttribute("data-signing-out"), "the visitor can opt in again");
    // The screen the person saw is gone, and the address drawn again.
    const after = mount.querySelector('[data-screen="home"]');
    assert(after && after !== before && !before.isConnected, "the screen is drawn again, not kept");
    assert(sessionStorage.getItem("pronto-release-recovery") === null, "the person's drafts are not the visitor's");
    assert(localStorage.getItem("pronto-token") === null, "no guest token minted on sign-out");
    assert(doc.body.dataset.auth === "anonymous", `the page is a visitor's, got ${doc.body.dataset.auth}`);
    assert(!doc.querySelector("nav .shell-person") && doc.querySelector("nav .shell-signin"), "the nav offers Sign in");
  },
});

Deno.test({
  name: "sign-out attempts every push subscription under the opt-in lock, even if one refuses",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const { document: doc, Event, mount, reloads, asked } = boot({ config: PROVIDER_YAML, cookie: "mecha_session_hint=1" });
    const { createShell } = await import("./shell.js");
    await createShell({ config: "./shell.yaml", mount });
    const calls = [];
    const registration = (name, result) => ({
      pushManager: {
        getSubscription: async () => ({
          unsubscribe: async () => {
            calls.push(name);
            return result;
          },
        }),
      },
    });
    const serviceWorker = { getRegistrations: async () => [
      registration("first", false), {}, { pushManager: { getSubscription: async () => null } }, registration("second", true),
    ] };
    const locks = { request: async (name, _options, run) => {
      assert.ok(asked.includes("POST /auth/signout"));
      assert.equal(localStorage.getItem("pronto-token"), null);
      assert.ok(doc.documentElement.hasAttribute("data-signing-out"));
      calls.push(name);
      await run();
    } };
    let failure;
    doc.addEventListener("omnishell:push-revocation-failed", (event) => {
      event.preventDefault();
      failure = event.error;
    });
    Object.defineProperty(navigator, "serviceWorker", { value: serviceWorker, configurable: true });
    Object.defineProperty(navigator, "locks", { value: locks, configurable: true });
    try {
      doc.querySelector(".shell-signout").dispatchEvent(new Event("click", { bubbles: true }));
      await settle();
      assert.deepEqual(calls, ["omnishell:push", "first", "second"]);
      assert.match(failure.errors[0].message, /unsubscribe/);
      assert.equal(localStorage.getItem("pronto-token"), null);
      assert.equal(reloads.length, 1);
    } finally {
      delete navigator.serviceWorker;
      delete navigator.locks;
    }
  },
});

Deno.test("push cleanup without Web Locks skips empty registrations and revokes live subscriptions", async () => {
  const { revokePush } = await import("./signin.js");
  let count = 0;
  const subscription = { unsubscribe: async () => { count++; return true; } };
  await revokePush({ serviceWorker: { getRegistrations: async () => [
    {}, { pushManager: { getSubscription: async () => null } },
    { pushManager: { getSubscription: async () => subscription } },
  ] } });
  assert.equal(count, 1);
});

Deno.test("a stalled push lookup times out and cannot unsubscribe the next account when it resumes", async () => {
  const { revokePush } = await import("./signin.js");
  const pending = Promise.withResolvers();
  const serviceWorker = { getRegistrations: async () => [{ pushManager: { getSubscription: () => pending.promise } }] };
  await assert.rejects(revokePush({ serviceWorker }, 5), /timed out/);
  let revoked = false;
  pending.resolve({ unsubscribe: async () => { revoked = true; return true; } });
  await pending.promise;
  assert.equal(revoked, false);
});

Deno.test({
  name: "a stale hint gates as before and is cleared, and a passkey's session is never traded",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    {
      const { mount, jar } = boot({ config: PROVIDER_YAML, cookie: "a=1; mecha_session_hint=1", provider: 401 });
      const { createShell } = await import("./shell.js");
      createShell({ config: "./shell.yaml", mount });
      await settle();
      const assert = check(mount);
      assert(mount.querySelector(".shell-login form"), "the gate is up");
      assert(jar() === "a=1", `the hint cleared, the rest kept: ${jar()}`);
    }
    {
      const { mount, asked } = boot({ config: PROVIDER_YAML, cookie: "mecha_session_hint=1" });
      localStorage.setItem("pronto-token", JSON.stringify({ token: `p.${btoa(JSON.stringify({ sub: "u-passkey" }))}.s`, user: { id: "u-passkey", handle: "passkey-held" } }));
      const { createShell } = await import("./shell.js");
      createShell({ config: "./shell.yaml", mount });
      await settle(200);
      const assert = check(mount);
      assert(!asked.includes("POST /auth/session"), `asked ${asked}`);
      assert(JSON.parse(localStorage.getItem("pronto-token")).user.handle === "passkey-held", "the passkey's session stands");
    }
  },
});

Deno.test("the nav's Sign in opens one panel in place: each provider, then Passkey, each provider's address written with the page", async () => {
  const { document } = parseHTML("<!doctype html><html><body><nav></nav></body></html>");
  const { signinBox, localizeStrip } = await import("./chrome.js");
  const cfg = { routes: [], auth: { service: "/auth", providers: ["google"] } };
  const nav = document.querySelector("nav");
  nav.append(signinBox(document, cfg));
  localizeStrip(nav, cfg, { here: "/chapter/8", messages: { "pt-BR": { chrome_signin_google: "Entrar com Google" } }, locale: "pt-BR" });
  const open = nav.querySelector(":scope > .shell-me > .shell-signin");
  if (open?.getAttribute("aria-expanded") !== "false") throw new Error("smoke failed: Sign in is a closed disclosure");
  const panel = nav.querySelector(`#${open.getAttribute("aria-controls")}`);
  if (!panel?.hasAttribute("hidden")) throw new Error("smoke failed: the panel waits for Sign in");
  const ways = [...panel.querySelectorAll(".shell-signin-ways > *")].map((el) => `${el.getAttribute("aria-label") ?? ""}:${el.textContent}`);
  if (ways.join("|") !== "Entrar com Google:GGoogle|:Passkey") throw new Error(`smoke failed: the provider first, then Passkey, got ${ways}`);
  const said = panel.querySelector(".shell-signin-with").textContent;
  if (said !== "Continue with") throw new Error(`smoke failed: one "Continue with" over every way, got ${said}`);
  const a = panel.querySelector(".shell-provider");
  if (a.getAttribute("href") !== "/auth/oidc/google/start?return=%2Fchapter%2F8") throw new Error(`smoke failed: got ${a.getAttribute("href")}`);
  const device = panel.querySelector('[data-auth-action="accounts"]');
  if (!device?.hasAttribute("hidden")) throw new Error("smoke failed: My device waits to learn the browser has passkeys");
  if (panel.querySelector('[data-auth-action="signout"]')) throw new Error("smoke failed: a visitor has nothing to sign out of");
});

const GUEST_YAML = CONFIG_YAML
  .replace("  required: true\n", "  required: false\n")
  .replace("tables: []", "tables: [note]\nread: [note]");

// A tag whose consent asks nobody, and the signup it reports (pronto's
// meta.ads.buy.google.conversions).
const CONVERSION_YAML = `
consent:
  mode: none
  none: {advertising: denied}
  policy: {url: "https://smoke.example/privacy", version: "1"}
  tag: true
conversions:
  signup: AW-1/label
`;

// An app whose one destination is Meta's server-side conversions has no tag:
// the terminal threw at boot on the missing bridge, so it never asked.
const META_ONLY_YAML = `
consent:
  mode: none
  none: {advertising: granted}
  policy: {url: "https://smoke.example/privacy", version: "1"}
  tag: false
`;

Deno.test({
  name: "consent with no tag boots without a bridge, defers for passive visitors, and records once a session opens",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    if (typeof globalThis.gtag === "function") throw new Error("a test left a gtag behind");
    const { mount, asked } = boot({ config: GUEST_YAML + META_ONLY_YAML });
    const { createShell } = await import("./shell.js");
    const shell = await createShell({ config: "./shell.yaml", mount });
    await settle(200);
    if (asked.includes("POST /auth/guest") || asked.includes("POST /crud/rpc/record_consent")) {
      throw new Error(`smoke failed: passive visitor must not mint or record consent, asked ${asked}`);
    }
    await shell.sessionLifecycle.commitGuest();
    await settle(200);
    if (!asked.includes("POST /crud/rpc/record_consent")) throw new Error(`smoke failed: the choice is recorded once a session opens, asked ${asked}`);
  },
});

Deno.test({
  name: "the nav's My device is offered wherever the browser has passkeys",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const origCred = globalThis.PublicKeyCredential;
    try {
      const { createShell } = await import("./shell.js");
      // No passkeys and no provider: nothing to offer, so not even Sign in.
      delete globalThis.PublicKeyCredential;
      const { document: doc, mount } = boot({ config: GUEST_YAML });
      await createShell({ config: "./shell.yaml", mount });
      if (doc.querySelector("nav .shell-signin:not([hidden]), nav .shell-passkey:not([hidden])")) {
        throw new Error(`smoke failed: a way in the browser cannot take\n${doc.querySelector("nav")?.outerHTML}`);
      }

      // Passkeys through the browser's dialog, never asked alone: My device
      // opens onto accounts, and asks the browser only once one is chosen.
      for (const cred of [class {}, class { static getClientCapabilities() { return Promise.resolve({ immediateGet: false }); } }]) {
        globalThis.PublicKeyCredential = cred;
        const { document: doc2, mount: mount2 } = boot({ config: GUEST_YAML });
        await createShell({ config: "./shell.yaml", mount: mount2 });
        if (!doc2.querySelector('nav .shell-signin:not([hidden])') || !doc2.querySelector('nav .shell-passkey[data-auth-action="accounts"]:not([hidden])')) {
          throw new Error(`smoke failed: My device where the browser has passkeys\n${doc2.querySelector("nav")?.outerHTML}`);
        }
      }
    } finally {
      globalThis.PublicKeyCredential = origCred;
    }
  },
});

Deno.test({
  name: "a provider cookie renews an expired bearer before the first boot gates or mints a guest",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const token = `e.${btoa(JSON.stringify({ sub: "u-google", exp: 1 }))}.s`;
    for (const config of [PROVIDER_YAML, PROVIDER_YAML.replace("required: true", "required: false").replace("tables: []", "tables: [example]\nread: [example]")]) {
      const { mount, asked } = boot({ config, cookie: "mecha_session_hint=1", expiredToken: token });
      localStorage.setItem("pronto-token", JSON.stringify({ token, user: { id: "u-google" } }));
      const { createShell } = await import("./shell.js");
      await createShell({ config: "./shell.yaml", mount });
      const assert = check(mount);
      assert(!mount.querySelector(".shell-login"), "the provider renews without a login gate");
      assert(mount.querySelector('[data-screen="home"]'), "the screen is up");
      assert(asked.includes("POST /auth/session"), `asked ${asked}`);
      assert(!asked.includes("POST /auth/guest"), `asked ${asked}`);
      assert(JSON.parse(localStorage.getItem("pronto-token")).token === "g", "the expired bearer was replaced");
    }
  },
});

Deno.test({
  name: "a kept guest is \"Guest\" on this device, never its generated handle, and its panel offers to keep it and a quiet way out, opening and closing in place",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const origCred = globalThis.PublicKeyCredential;
    globalThis.PublicKeyCredential = class {};
    const AUTH_YAML = GUEST_YAML.replace("  required: false\n", "  required: false\n  providers: [google]\n");
    const SCREEN = `<section class="screen" data-screen="home">
      <strong class="status-name" data-auth-field="handle">Not signed in</strong>
      <button type="button" id="btn-auth-google" data-auth-provider="google">Google</button>
    </section>`;
    try {
      const { document: doc, Event, mount } = boot({ config: AUTH_YAML });
      // A guest who has written something: the posture a guest reaches.
      localStorage.setItem("pronto-token", JSON.stringify({ token: "t", user: { id: "u1", handle: "sunlit-fox-3fa2", guest: true }, committed: true }));
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => String(url).endsWith(".html") ? Promise.resolve(new Response(SCREEN)) : prevFetch(url, init);
      const { createShell } = await import("./shell.js");
      createShell({ config: "./shell.yaml", mount });
      await settle(200);
      const assert = check(mount);

      assert(doc.body.dataset.auth === "guest", `expected guest, got ${doc.body.dataset.auth}`);
      assert(!doc.querySelector("nav .shell-person"), "a guest is no person");
      assert(!doc.querySelector("nav .shell-signout"), "a guest's way out is in its panel, not the person's");
      assert(mount.querySelector('[data-auth-field="handle"]')?.textContent === "sunlit-fox-3fa2", "the app's own field still names the guest");

      const open = doc.querySelector("nav .shell-me > .shell-signin.shell-guest");
      const panel = doc.querySelector("nav .shell-signin-panel");
      assert(open?.querySelector(".handle")?.textContent === "Guest" && !open.textContent.includes("sunlit"), `the guest sees itself as Guest, never its handle, got ${open?.textContent}`);
      assert(open.querySelector(".shell-chip-label")?.textContent === "This device" && panel.hidden, "one closed chip, on this device");
      open.dispatchEvent(new Event("click", { bubbles: true }));
      assert(open.getAttribute("aria-expanded") === "true" && !panel.hidden, "the chip opens its panel in place");
      const out = panel.querySelector('.shell-guest-signout[data-auth-action="signout"]');
      assert(out?.textContent === "Sign out" && out.getAttribute("title") === "Its work can't be recovered", `a quiet way out that says what it costs, got ${out?.textContent} / ${out?.getAttribute("title")}`);
      assert(panel.querySelector(".shell-provider"), "the guest is offered the visitor's ways in");
      assert(panel.querySelector(".shell-signin-title")?.textContent === "Signed in as guest" && panel.querySelector(".shell-signin-with")?.textContent === "Keep it with", `the panel is about keeping the guest, got ${panel.querySelector(".shell-signin-title")?.textContent} / ${panel.querySelector(".shell-signin-with")?.textContent}`);
      assert(!panel.querySelector('[data-auth-action="rename"]'), "only a person renames");
      const esc = new Event("keydown", { bubbles: true });
      esc.key = "Escape";
      panel.querySelector(".shell-provider").dispatchEvent(esc);
      assert(open.getAttribute("aria-expanded") === "false" && panel.hidden, "Escape closes it");
      open.dispatchEvent(new Event("click", { bubbles: true }));
      panel.querySelector(".shell-signin-close").dispatchEvent(new Event("click", { bubbles: true }));
      assert(open.getAttribute("aria-expanded") === "false" && panel.hidden, "so does its close button");

      // A kept guest leaves for the provider with its token as id_token_hint,
      // posted, so the token is in no address. Regression: posted by a form,
      // the start's redirect to the provider was one the page's CSP
      // (form-action 'self') refused, so the page fetches it and goes itself.
      const posted = [];
      const priorFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        if (String(url).endsWith("/auth/oidc/google/start")) {
          posted.push({ url: String(url), init });
          return Promise.resolve(Response.json({ to: "https://provider.test/authorize?state=s" }));
        }
        return priorFetch(url, init);
      };
      mount.querySelector("#btn-auth-google").dispatchEvent(new Event("click", { bubbles: true }));
      await settle(30);
      globalThis.fetch = priorFetch;
      const sent = posted[0];
      assert(sent?.init?.method === "POST" && sent.init.headers.accept === "application/json", `a POST to the start, got ${sent?.init?.method} ${sent?.url}`);
      const fields = Object.fromEntries(new URLSearchParams(String(sent.init.body)));
      assert(fields.id_token_hint === "t" && fields.return === "/?page=2", `the guest's token and the way back, got ${JSON.stringify(fields)}`);
      assert(!sent.url.includes("id_token_hint"), `the token went in no address, got ${sent.url}`);
      assert(String(globalThis.location.href) === "https://provider.test/authorize?state=s", `the page goes where the start answers, got ${globalThis.location.href}`);
    } finally {
      globalThis.PublicKeyCredential = origCred;
    }
  },
});

Deno.test({
  name: "the device is one way in: where nothing is saved it makes the account there, the guest's, and a dismissal makes nothing",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const origCred = globalThis.PublicKeyCredential;
    const origNavCreds = globalThis.navigator?.credentials;
    const signaled = [];
    const createdOptions = [];
    const askedWith = [];
    let immediate = false;
    globalThis.PublicKeyCredential = class {
      static getClientCapabilities() {
        return Promise.resolve({ immediateGet: immediate });
      }
      static signalUnknownCredential(opts) {
        signaled.push(["unknown", opts]);
        return Promise.resolve();
      }
      static signalAllAcceptedCredentials(opts) {
        signaled.push(["accepted", opts]);
        return Promise.resolve();
      }
      static signalCurrentUserDetails(opts) {
        signaled.push(["details", opts]);
        return Promise.resolve();
      }
    };
    const b64u = (str) => btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const credIdDead = b64u("dead-cred");
    const credIdLive = b64u("live-cred");
    let getBehavior = "dead";
    Object.defineProperty(globalThis.navigator, "credentials", {
      value: {
        get: async (opts) => {
          askedWith.push(opts.uiMode ?? "default");
          if (getBehavior === "none") {
            const err = new Error("nothing saved here");
            err.name = "NotAllowedError";
            throw err;
          }
          return {
            id: credIdDead,
            rawId: new Uint8Array([1, 2, 3]).buffer,
            type: "public-key",
            getClientExtensionResults: () => ({}),
            response: {
              clientDataJSON: new Uint8Array([4]).buffer,
              authenticatorData: new Uint8Array([5]).buffer,
              signature: new Uint8Array([6]).buffer,
            },
          };
        },
        create: async (opts) => {
          createdOptions.push(opts);
          return {
            id: credIdLive,
            rawId: new Uint8Array([7, 8, 9]).buffer,
            type: "public-key",
            getClientExtensionResults: () => ({}),
            response: {
              clientDataJSON: new Uint8Array([10]).buffer,
              attestationObject: new Uint8Array([11]).buffer,
              getTransports: () => ["internal"],
            },
          };
        },
      },
      configurable: true,
    });
    // An app's own sign-in, beside nothing else.
    const SCREEN = `<section class="screen" data-screen="home">
      <p class="keep"><button type="button" id="keep" data-auth-action="device">Sign in</button></p>
    </section>`;
    try {
      const { document: doc, Event, mount, asked } = boot({ config: GUEST_YAML });
      const tokens = [];
      const namedAs = [];
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.endsWith(".html")) return Promise.resolve(new Response(SCREEN));
        if (u.endsWith("/auth/guest")) {
          return Promise.resolve(new Response(JSON.stringify({ token: "tok-guest", user: { id: "u1", handle: "amber-fox-01", guest: true } })));
        }
        if (u.endsWith("/auth/login/start")) {
          asked.push("POST /auth/login/start");
          return Promise.resolve(new Response(JSON.stringify({ state: "st-login", rpId: "localhost", challenge: b64u("chal-login") })));
        }
        if (u.endsWith("/auth/login/verify")) {
          asked.push("POST /auth/login/verify");
          if (getBehavior === "expired-state") return Promise.resolve(Response.json({ error: "invalid state" }, { status: 401 }));
          return Promise.resolve(Response.json({ error: "authentication verification failed", unknownCredential: true }, { status: 401 }));
        }
        if (u.endsWith("/auth/register/start")) {
          asked.push("POST /auth/register/start");
          tokens.push(init.headers.Authorization);
          namedAs.push(JSON.parse(init.body).name);
          return Promise.resolve(new Response(JSON.stringify({
            state: "st-reg",
            rp: { id: "localhost", name: "localhost" },
            challenge: b64u("chal-reg"),
            user: { id: b64u("u1"), name: "amber-fox-01", displayName: "amber-fox-01" },
            excludeCredentials: [],
          })));
        }
        if (u.endsWith("/auth/register/verify")) {
          asked.push("POST /auth/register/verify");
          return Promise.resolve(new Response(JSON.stringify({
            token: "tok-passkey",
            user: { id: "u1", handle: "amber-fox-01" },
            passkey: { rpId: "localhost", userId: b64u("u1") },
          })));
        }
        return prevFetch(url, init);
      };
      const { createShell } = await import("./shell.js");
      createShell({ config: "./shell.yaml", mount });
      await settle(200);
      const assert = check(mount);
      assert(!doc.querySelector("nav .shell-passkey")?.hidden, "a browser with passkeys offers My device in the nav");
      const keep = mount.querySelector("#keep");

      // 1. An expired challenge is no empty device: no signal, nothing made.
      getBehavior = "expired-state";
      keep.dispatchEvent(new Event("click", { bubbles: true }));
      await settle(100);
      assert(signaled.length === 0, `signalled on an expired state: ${JSON.stringify(signaled)}`);
      assert(mount.querySelector(".keep > .shell-auth-feedback[role=alert] .shell-auth-error")?.textContent === "Sign-in did not go through", "a plain failure is said beside the control");
      assert(!asked.includes("POST /auth/register/start"), `an expired challenge started a registration: ${asked}`);

      // 2. Asked as usual, a refusal is the reader's dismissal, which says
      // nothing about the device: nothing is made.
      getBehavior = "none";
      keep.dispatchEvent(new Event("click", { bubbles: true }));
      await settle(100);
      assert(askedWith.join() === "default,default", `a browser without immediate mode asks as usual, got ${askedWith}`);
      assert(!asked.includes("POST /auth/register/start"), `a dismissal started a registration: ${asked}`);
      assert(createdOptions.length === 0, "nothing created on a dismissal");

      // 3. The device answers with a passkey the server no longer holds: the
      // device is told to drop it, and holding nothing of this app's, a name
      // is asked beside the control; Back returns to it, and nothing is made
      // until Continue.
      getBehavior = "dead";
      keep.dispatchEvent(new Event("click", { bubbles: true }));
      await settle(200);
      assert(signaled.some(([kind, o]) => kind === "unknown" && o.credentialId === credIdDead),
        `expected signalUnknownCredential for the dead credential, got ${JSON.stringify(signaled)}`);
      let named = mount.querySelector(".keep > .shell-name-form");
      const input = named?.querySelector('input[autocomplete="given-name"]');
      assert(input && named.querySelector(".shell-name-label")?.textContent === "What should we call you?", "the name is asked");
      assert(createdOptions.length === 0, "nothing is made before the name");
      named.querySelector(".shell-name-back").dispatchEvent(new Event("click", { bubbles: true }));
      assert(!mount.querySelector(".shell-name-form"), "Back returns to the way in");
      keep.dispatchEvent(new Event("click", { bubbles: true }));
      await settle(200);
      named = mount.querySelector(".keep > .shell-name-form");
      named.querySelector("input").value = "  Ada ";
      named.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await settle(200);
      // The account is made there under that name — the guest's, which keeps
      // its identity — and the nav turns to the person in place.
      assert(createdOptions.length === 1, "navigator.credentials.create ran once");
      assert(JSON.stringify(createdOptions[0].publicKey.hints) === '["client-device"]', `the browser is asked to lead with this device, got ${JSON.stringify(createdOptions[0].publicKey.hints)}`);
      assert(namedAs.join() === "Ada", `the name made with the passkey, got ${namedAs}`);
      assert(tokens.at(-1) === "Bearer tok-guest", `the guest's token asks for the passkey, got ${tokens.at(-1)}`);
      // The device is told the name, never which passkeys still sign in: no
      // list held here is current once another tab may have added one.
      assert(signaled.some(([kind, o]) => kind === "details" && o.userId === b64u("u1") && o.name === "amber fox 01"), `signalCurrentUserDetails, got ${JSON.stringify(signaled)}`);
      assert(!signaled.some(([kind]) => kind === "accepted"), `a list of passkeys was signalled: ${JSON.stringify(signaled)}`);
      assert(doc.body.dataset.auth === "user", `the guest is a person now, got ${doc.body.dataset.auth}`);
      assert(doc.querySelector("nav .shell-signout"), "a person can sign out");
      assert(!doc.querySelector("nav .shell-signin"), "and has no Sign in");
      const kept = JSON.parse(localStorage.getItem("pronto-device-accounts"));
      assert(JSON.stringify(kept) === JSON.stringify([{ id: "u1", handle: "amber-fox-01", credential: credIdLive }]), `the account is among the device's, by its passkey, got ${JSON.stringify(kept)}`);
    } finally {
      globalThis.PublicKeyCredential = origCred;
      if (origNavCreds !== undefined) {
        Object.defineProperty(globalThis.navigator, "credentials", { value: origNavCreds, configurable: true });
      }
    }
  },
});

Deno.test({
  name: "where the browser can, the device is asked alone with a challenge already in hand, and one with nothing saved asks the name to make the account under",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const origCred = globalThis.PublicKeyCredential;
    const origNavCreds = globalThis.navigator?.credentials;
    const askedWith = [];
    const created = [];
    globalThis.PublicKeyCredential = class {
      static getClientCapabilities() {
        return Promise.resolve({ immediateGet: true });
      }
      static signalCurrentUserDetails() {
        return Promise.resolve();
      }
    };
    Object.defineProperty(globalThis.navigator, "credentials", {
      value: {
        get: async (opts) => {
          askedWith.push(opts.uiMode ?? "default");
          throw Object.assign(new Error("nothing saved here"), { name: "NotAllowedError" });
        },
        create: async (opts) => {
          created.push(opts);
          return {
            id: "bmV3",
            rawId: new Uint8Array([7]).buffer,
            type: "public-key",
            getClientExtensionResults: () => ({}),
            response: { clientDataJSON: new Uint8Array([1]).buffer, attestationObject: new Uint8Array([2]).buffer, getTransports: () => ["internal"] },
          };
        },
      },
      configurable: true,
    });
    const SCREEN = `<section class="screen" data-screen="home">
      <p class="keep"><button type="button" id="keep" data-auth-action="device">Sign in</button></p>
    </section>`;
    try {
      const { document: doc, Event, mount } = boot({ config: GUEST_YAML });
      const prevFetch = globalThis.fetch;
      const registeredWith = [];
      let mint;
      globalThis.fetch = (url, init) => {
        if (String(url).endsWith(".html")) return Promise.resolve(new Response(SCREEN));
        // A slow network: the challenge takes longer than a click's activation
        // lasts here.
        if (String(url).endsWith("/auth/login/start")) {
          return new Promise((resolve) => setTimeout(() => resolve(new Response(JSON.stringify({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }))), 300));
        }
        // A guest mint that has not answered yet.
        if (String(url).endsWith("/auth/guest")) return new Promise((resolve) => (mint = resolve));
        if (String(url).endsWith("/auth/register/start")) {
          registeredWith.push(`${init.headers.Authorization} ${JSON.parse(init.body).name}`);
          return Promise.resolve(Response.json({ state: "st-reg", rp: { id: "localhost", name: "localhost" }, challenge: "Y2hhbA", user: { id: "dTE", name: "sunlit-fox-01", displayName: "sunlit-fox-01" } }));
        }
        if (String(url).endsWith("/auth/register/verify")) {
          return Promise.resolve(Response.json({ token: "tok-made", user: { id: "u1", handle: "sunlit-fox-01" }, passkey: { rpId: "localhost", userId: "dTE" } }));
        }
        return prevFetch(url, init);
      };
      const { createShell } = await import("./shell.js");
      createShell({ config: "./shell.yaml", mount });
      await settle(500);
      const assert = check(mount);
      mount.querySelector("#keep").dispatchEvent(new Event("click", { bubbles: true }));
      await settle(30);
      // Regression: a sign-in once waited for the guest's mint, and then for
      // its challenge, before asking the device, spending the click's
      // activation immediate mode needs live.
      assert(askedWith.join() === "immediate", `the device asked alone at once, without waiting on a guest or a challenge, got ${askedWith}`);
      assert(mint === undefined, "signing in on visitor state mints no guest upfront");
      assert(created.length === 0, "nothing is made before the guest it is made for");
      // Asked alone, the device's refusal is its emptiness: the name is asked
      // beside the way in, and no phone is offered.
      const named = mount.querySelector(".keep > .shell-name-form");
      assert(named, "the name is asked beside the way in");
      named.querySelector("input").value = "Ada";
      named.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await settle(30);
      mint(Response.json({ token: "tok-guest", user: { id: "u1", handle: "sunlit-fox-01", guest: true } }));
      await settle(200);
      // Continue makes the account there, for the guest, under the name.
      assert(created.length === 1, `the device made the account, got ${created.length}`);
      assert(registeredWith.join() === "Bearer tok-guest Ada", `for the guest, named, got ${registeredWith}`);
      assert(!doc.querySelector("nav .shell-auth-choice"), "no choice is offered on an empty device");
      assert(doc.body.dataset.auth === "user", `the guest is a person now, got ${doc.body.dataset.auth}`);
    } finally {
      globalThis.PublicKeyCredential = origCred;
      if (origNavCreds !== undefined) {
        Object.defineProperty(globalThis.navigator, "credentials", { value: origNavCreds, configurable: true });
      }
    }
  },
});

Deno.test({
  name: "a kept guest's passkey sign-in into another account offers that account or the guest, and switches only when asked",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const origCred = globalThis.PublicKeyCredential;
    const origNavCreds = globalThis.navigator?.credentials;
    globalThis.PublicKeyCredential = class {
      static getClientCapabilities() {
        return Promise.resolve({ immediateGet: true });
      }
      static isConditionalMediationAvailable() {
        return Promise.resolve(true);
      }
      static signalCurrentUserDetails() {
        return Promise.resolve();
      }
    };
    const browser = passkeyBrowser();
    Object.defineProperty(globalThis.navigator, "credentials", { value: browser.credentials, configurable: true });
    try {
      const { document: doc, Event, mount, reloads } = boot({ config: GUEST_YAML });
      localStorage.setItem("pronto-token", JSON.stringify({ token: "tok-guest", user: { id: "u1", handle: "sunlit-fox-3fa2", guest: true }, committed: true }));
      const prevFetch = globalThis.fetch;
      const verifiedWith = [];
      const held = [];
      const owner = { id: "u9", handle: "amber-otter-77aa" };
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.endsWith("/auth/login/start")) return Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }));
        if (u.endsWith("/auth/login/verify")) {
          verifiedWith.push(init.headers.Authorization);
          // The account is held in the device's cookie, not handed over.
          return Promise.resolve(Response.json({ error: "login_required", user: { handle: owner.handle } }, { status: 409 }));
        }
        if (u.endsWith("/auth/session/stay")) {
          held.push("stay");
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        if (u.endsWith("/auth/session/switch")) {
          held.push("switch");
          return Promise.resolve(Response.json({ token: "tok-owner", user: owner }));
        }
        if (u.includes("/crud/app_user")) return Promise.resolve(Response.json([{ id: "u1" }]));
        return prevFetch(url, init);
      };
      const { createShell } = await import("./shell.js");
      createShell({ config: "./shell.yaml", mount });
      await settle(300);
      const assert = check(mount);
      // The reader picks the passkey in the field's autofill.
      const ask = async () => {
        if (!doc.querySelector("nav .shell-accounts")) doc.querySelector("nav .shell-passkey").dispatchEvent(new Event("click", { bubbles: true }));
        await settle(60);
        browser.pick("b3du");
        await settle(100);
        return doc.querySelector("nav .shell-signin-panel > .shell-auth-feedback[role=alert]");
      };
      let offer = await ask();
      assert(verifiedWith.join() === "Bearer tok-guest", `the guest signs in with its token, got ${verifiedWith}`);
      assert(offer?.querySelector(".shell-auth-error")?.textContent === "Already an account", "the account is said to be another's");
      assert(offer.querySelector(".shell-auth-taken .handle")?.textContent === "amber otter", `the account is named as its person sees it, got ${offer.querySelector(".shell-auth-taken")?.textContent}`);
      const choices = [...offer.querySelectorAll(".shell-auth-choice")].map((b) => `${b.dataset.authChoice}:${b.textContent}`);
      assert(choices.join("|") === "switch:Switch to it|stay:Stay here", `the two choices, got ${choices}`);
      // Staying keeps the guest, untouched.
      offer.querySelector('[data-auth-choice="stay"]').dispatchEvent(new Event("click", { bubbles: true }));
      await settle(30);
      assert(!doc.querySelector("nav .shell-auth-feedback"), "the offer is gone");
      assert(JSON.parse(localStorage.getItem("pronto-token")).token === "tok-guest", "the guest is still the device's");
      assert(reloads.length === 0, "staying reloads nothing");
      assert(held.join() === "stay", `staying lets the held account go, got ${held}`);
      // Staying takes the field's autofill up again, where the reader picks
      // the passkey once more; switching makes the account the device's.
      offer = await ask();
      offer.querySelector('[data-auth-choice="switch"]').dispatchEvent(new Event("click", { bubbles: true }));
      await settle(30);
      assert(held.join() === "stay,switch", `switching takes the held account, got ${held}`);
      assert(JSON.parse(localStorage.getItem("pronto-token")).token === "tok-owner", "the account is the device's now");
      assert(reloads.length === 0 && doc.querySelector("nav .shell-person .handle")?.textContent === "amber otter", "and the page is its, in place");
      const kept = JSON.parse(localStorage.getItem("pronto-device-accounts"));
      assert(kept?.[0]?.id === "u9" && kept[0].credential === "b3du", `the account is first among the device's, got ${JSON.stringify(kept)}`);
    } finally {
      globalThis.PublicKeyCredential = origCred;
      if (origNavCreds !== undefined) {
        Object.defineProperty(globalThis.navigator, "credentials", { value: origNavCreds, configurable: true });
      }
    }
  },
});

Deno.test({
  name: "a kept guest's provider sign-in into another account opens its panel on the choice, and switches only when asked",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const AUTH_YAML = GUEST_YAML.replace("  required: false\n", "  required: false\n  providers: [google]\n");
    for (const choice of ["stay", "switch"]) {
      const { document: doc, Event, mount, asked, reloads } = boot({ config: AUTH_YAML, cookie: "mecha_session_hint=1" });
      localStorage.setItem("pronto-token", JSON.stringify({ token: "tok-guest", user: { id: "u1", handle: "sunlit-fox-3fa2", guest: true }, committed: true }));
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.endsWith("/auth/session")) {
          asked.push("POST /auth/session");
          return Promise.resolve(Response.json({ error: "login_required", user: { handle: "amber-otter-77aa", name: "Alice" } }, { status: 409 }));
        }
        if (u.endsWith("/auth/session/switch")) {
          asked.push("POST /auth/session/switch");
          return Promise.resolve(Response.json({ token: "tok-owner", user: { id: "u9", handle: "amber-otter-77aa", name: "Alice" } }));
        }
        if (u.endsWith("/auth/session/stay")) {
          asked.push("POST /auth/session/stay");
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        if (u.includes("/crud/app_user")) return Promise.resolve(Response.json([{ id: "u1" }]));
        return prevFetch(url, init);
      };
      const { createShell } = await import("./shell.js");
      createShell({ config: "./shell.yaml", mount });
      await settle(300);
      const assert = check(mount);
      const panel = doc.querySelector("nav .shell-signin-panel");
      assert(!panel.hidden, "the panel is open on the choice");
      const offer = panel.querySelector(":scope > .shell-auth-feedback[role=alert]");
      assert(offer?.querySelector(".shell-auth-taken .handle")?.textContent === "Alice", `the account is named by its person's name, got ${offer?.querySelector(".shell-auth-taken")?.textContent}`);
      assert(JSON.parse(localStorage.getItem("pronto-token")).token === "tok-guest", "nothing is switched unasked");
      offer.querySelector(`[data-auth-choice="${choice}"]`).dispatchEvent(new Event("click", { bubbles: true }));
      await settle(60);
      if (choice === "stay") {
        // Staying lets the held sign-in go and keeps the guest's own session.
        assert(asked.includes("POST /auth/session/stay") && !asked.includes("POST /auth/session/switch"), `staying lets the held sign-in go, got ${asked}`);
        assert(JSON.parse(localStorage.getItem("pronto-token")).token === "tok-guest" && reloads.length === 0, "and keeps the guest in place");
      } else {
        assert(asked.includes("POST /auth/session/switch"), `switching takes the held sign-in, got ${asked}`);
        assert(JSON.parse(localStorage.getItem("pronto-token")).token === "tok-owner" && reloads.length === 0, "and the account is the device's, in place");
        assert(localStorage.getItem("pronto-device-accounts") === null, "a provider's account is no face of My device's");
      }
    }
  },
});

Deno.test({
  name: "a person's chip names them by their name alone, never the suffix others see, and opens onto Rename and Sign out, and no other account",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const { document: doc, Event, mount } = boot({ config: GUEST_YAML });
    localStorage.setItem("pronto-token", JSON.stringify({ token: "tok", user: { id: "u1", handle: "Ada-3fa2" }, passkey: { rpId: "localhost", userId: "dTE" } }));
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (url, init) => String(url).includes("/crud/app_user") ? Promise.resolve(Response.json([{ id: "u1" }])) : prevFetch(url, init);
    const { createShell } = await import("./shell.js");
    createShell({ config: "./shell.yaml", mount });
    await settle(300);
    const assert = check(mount);
    const open = doc.querySelector("nav .shell-me > .shell-person");
    assert(open?.querySelector(".handle")?.textContent === "Ada" && !open.textContent.includes("3fa2"), `the name alone, got ${open?.textContent}`);
    assert(open.querySelector(".shell-chip-label")?.textContent === "Passkey", "signed in with a passkey");
    assert(!doc.querySelector("nav .shell-signin"), "a person has no Sign in");
    const panel = doc.querySelector("nav #shell-account-panel");
    assert(panel.hidden && open.getAttribute("aria-controls") === "shell-account-panel", "one closed chip");
    open.dispatchEvent(new Event("click", { bubbles: true }));
    assert(!panel.hidden, "the chip opens its panel in place");
    const items = [...panel.querySelectorAll(":scope > button")].map((b) => b.dataset.authAction);
    assert(items.join("|") === "rename|account-security|signout", `Rename, Account & security, then Sign out, got ${items}`);
    assert(!panel.querySelector(".shell-delete"), "Delete account stays out of the top-level account popover");
    assert(!panel.querySelector(".shell-ways"), "Ways to sign in stays out of the top-level account popover");
    // Deleting lives in the centered Account & security dialog Danger zone: first press asks, closing takes it back.
    panel.querySelector(".shell-account-security").dispatchEvent(new Event("click", { bubbles: true }));
    await settle(50);
    assert(panel.hidden, "opening Account & security closes the top-level popover");
    const dialog = doc.querySelector("dialog.shell-account-dialog");
    assert(dialog && dialog.hasAttribute("open"), "centered Account & security dialog opens");
    const drop = dialog.querySelector(".shell-danger-zone .shell-delete");
    let deleted = false;
    globalThis.fetch = (url, init) => {
      if (String(url).endsWith("/account") && init?.method === "DELETE") deleted = true;
      return Promise.resolve(Response.json([{ id: "u1" }]));
    };
    drop.dispatchEvent(new Event("click", { bubbles: true }));
    await settle(50);
    const cancelDrop = dialog.querySelector(".shell-danger-zone .shell-delete-cancel");
    assert(drop.hasAttribute("data-confirm") && !cancelDrop.hidden && !deleted, "the first press asks, shows Cancel, and deletes nothing");
    cancelDrop.dispatchEvent(new Event("click", { bubbles: true }));
    assert(!drop.hasAttribute("data-confirm") && cancelDrop.hidden, "Cancel clears the confirmation without closing the dialog");
    drop.dispatchEvent(new Event("click", { bubbles: true }));
    await settle(50);
    assert(drop.hasAttribute("data-confirm") && !cancelDrop.hidden && !deleted, "second attempt asks again before deleting");
    dialog.querySelector(".shell-signin-close").dispatchEvent(new Event("click", { bubbles: true }));
    assert(!doc.querySelector("dialog.shell-account-dialog") && !drop.hasAttribute("data-confirm") && cancelDrop.hidden, "closing the dialog takes the question back");
    globalThis.fetch = prevFetch;
    assert(!panel.querySelector(".shell-faces, .shell-passkey"), "a person's panel offers no other account");
  },
});

Deno.test({
  name: "a rename edits the name in place on the chip: Escape leaves it, the suffix others see stays, and the session is the renamed one",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const origCred = globalThis.PublicKeyCredential;
    globalThis.PublicKeyCredential = class {
      static signalCurrentUserDetails() {
        return Promise.resolve();
      }
    };
    try {
      const { document: doc, Event, mount } = boot({ config: GUEST_YAML });
      localStorage.setItem("pronto-token", JSON.stringify({ token: "tok-person", user: { id: "u1", handle: "sunlit-fox-3fa2" } }));
      localStorage.setItem("pronto-device-accounts", JSON.stringify([{ id: "u1", handle: "sunlit-fox-3fa2", credential: "Y3I" }]));
      const asked = [];
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.includes("/crud/app_user")) return Promise.resolve(Response.json([{ id: "u1" }]));
        if (u.endsWith("/auth/rename")) {
          const name = JSON.parse(init.body).name;
          asked.push(`${init.headers.Authorization} ${name}`);
          if (name === "Taken") return Promise.resolve(Response.json({ error: "name taken" }, { status: 409 }));
          return Promise.resolve(Response.json({ token: "tok-renamed", user: { id: "u1", handle: `${name}-3fa2` }, passkey: { rpId: "localhost", userId: "dTE" } }));
        }
        return prevFetch(url, init);
      };
      const { createShell } = await import("./shell.js");
      createShell({ config: "./shell.yaml", mount });
      await settle(300);
      const assert = check(mount);
      const rename = () => doc.querySelector('nav .shell-signin-panel [data-auth-action="rename"]').dispatchEvent(new Event("click", { bubbles: true }));
      rename();
      await settle(30);
      let form = doc.querySelector("nav .shell-me > .shell-rename-form");
      const input = form?.querySelector('input[name="nickname"]');
      assert(input?.value === "sunlit fox" && !form.querySelector(".suffix"), `the name to edit, and no suffix, got ${form?.textContent}`);
      assert(doc.querySelector("nav .shell-me > .shell-person").hidden, "in place of the chip");
      const esc = new Event("keydown", { bubbles: true });
      esc.key = "Escape";
      input.dispatchEvent(esc);
      assert(!doc.querySelector(".shell-rename-form") && !doc.querySelector("nav .shell-me > .shell-person").hidden, "Escape leaves the name as it was");
      rename();
      await settle(30);
      form = doc.querySelector("nav .shell-rename-form");
      form.querySelector("input").value = "Taken";
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await settle(60);
      assert(form.querySelector(".shell-auth-error")?.textContent === "Another account here has that name", "a name another account holds is said so");
      form.querySelector("input").value = " Mango ";
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await settle(60);
      assert(asked.join("|") === "Bearer tok-person Taken|Bearer tok-person Mango", `the session renames, got ${asked}`);
      assert(doc.querySelector("nav .shell-me > .shell-person .handle")?.textContent === "Mango", "the chip is the new name");
      const stored = JSON.parse(localStorage.getItem("pronto-token"));
      assert(stored.token === "tok-renamed" && stored.passkey === undefined, `the renamed session is the device's, got ${JSON.stringify(stored)}`);
      assert(JSON.parse(localStorage.getItem("pronto-device-accounts"))[0].handle === "Mango-3fa2", "My device shows the new name");
    } finally {
      globalThis.PublicKeyCredential = origCred;
    }
  },
});

Deno.test({
  name: "the gate asks the name where the device holds nothing, and makes the account under it",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const origCred = globalThis.PublicKeyCredential;
    const origNavCreds = globalThis.navigator?.credentials;
    const created = [];
    globalThis.PublicKeyCredential = class {
      static getClientCapabilities() {
        return Promise.resolve({ immediateGet: true });
      }
      static signalCurrentUserDetails() {
        return Promise.resolve();
      }
    };
    Object.defineProperty(globalThis.navigator, "credentials", {
      value: {
        get: async () => {
          throw Object.assign(new Error("nothing saved here"), { name: "NotAllowedError" });
        },
        create: async (opts) => {
          created.push(opts);
          return {
            id: "bmV3", rawId: new Uint8Array([7]).buffer, type: "public-key", getClientExtensionResults: () => ({}),
            response: { clientDataJSON: new Uint8Array([1]).buffer, attestationObject: new Uint8Array([2]).buffer, getTransports: () => ["internal"] },
          };
        },
      },
      configurable: true,
    });
    const tagged = [];
    globalThis.gtag = (...args) => tagged.push(args);
    try {
      const { mount, Event, asked } = boot({ config: CONFIG_YAML + CONVERSION_YAML });
      const named = [];
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.endsWith("/auth/login/start")) return Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }));
        if (u.endsWith("/auth/register/start")) {
          named.push(`${init.headers.Authorization ?? "nobody"} ${JSON.parse(init.body).name}`);
          return Promise.resolve(Response.json({ state: "st-reg", rp: { id: "localhost", name: "localhost" }, challenge: "Y2hhbA", user: { id: "dTE", name: "x", displayName: "x" } }));
        }
        if (u.endsWith("/auth/register/verify")) return Promise.resolve(Response.json({ token: "tok-made", user: { id: "u1", handle: "Ada-3fa2" }, passkey: { rpId: "localhost", userId: "dTE" } }));
        return prevFetch(url, init);
      };
      const { createShell } = await import("./shell.js");
      createShell({ config: "./shell.yaml", mount });
      await settle(300);
      const assert = check(mount);
      mount.querySelector(".shell-login form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await settle(60);
      const form = mount.querySelector(".shell-login .shell-name-form");
      assert(form && mount.querySelector(".shell-login form:not(.shell-name-form)").hidden, "the gate asks the name in place of its way in");
      form.querySelector("input").value = "Ada";
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await settle(300);
      assert(created.length === 1 && named.join() === "nobody Ada", `the account is made under the name, got ${named}`);
      assert(JSON.parse(localStorage.getItem("pronto-token")).token === "tok-made", "and is the device's");
      assert(!mount.querySelector(".shell-login"), "the gate comes down");
      const reported = tagged.filter(([command]) => command === "event");
      assert(JSON.stringify(reported) === JSON.stringify([["event", "conversion", { send_to: "AW-1/label", transaction_id: "u1" }]]), `the account made is one signup, got ${JSON.stringify(reported)}`);
      // Regression: the recorder waited for tables, so an app whose server is
      // its sign-in alone never recorded the choice its 804 step is for.
      assert(asked.includes("POST /crud/rpc/record_consent"), `a signed-in app without tables records the choice, asked ${asked}`);
    } finally {
      delete globalThis.gtag;
      globalThis.PublicKeyCredential = origCred;
      if (origNavCreds !== undefined) {
        Object.defineProperty(globalThis.navigator, "credentials", { value: origNavCreds, configurable: true });
      }
    }
  },
});

Deno.test("a name tells the device the name alone, never a list of passkeys", async () => {
  // Regression: a rename, or a ceremony's answer landing late, sent a list of
  // passkeys that missed one another tab had added since, which the device
  // may delete.
  const origCred = globalThis.PublicKeyCredential;
  const calls = [];
  globalThis.PublicKeyCredential = class {
    static signalAllAcceptedCredentials(o) {
      calls.push(["accepted", o]);
      return Promise.resolve();
    }
    static signalCurrentUserDetails(o) {
      calls.push(["details", o]);
      return Promise.resolve();
    }
  };
  try {
    const signals = await import("./passkey-signals.js");
    if ("signalPasskeys" in signals) throw new Error("smoke failed: a way to signal a list of passkeys is back");
    const session = { token: "t", user: { id: "u1", handle: "amber-fox" }, passkey: { rpId: "localhost", userId: "dTE" } };
    signals.signalName(session, "Alice");
    // The account name is the person's own, never the handle others see.
    if (JSON.stringify(calls) !== JSON.stringify([["details", { rpId: "localhost", userId: "dTE", name: "Alice", displayName: "Alice" }]])) {
      throw new Error(`smoke failed: a rename said ${JSON.stringify(calls)}`);
    }
    calls.length = 0;
    const signalName = signals.signalName;
    signalName({ token: "t", user: { id: "u2", handle: "via-google" } }, "Bob");
    if (calls.length !== 0) throw new Error("smoke failed: a provider's session has no passkeys to name");
  } finally {
    globalThis.PublicKeyCredential = origCred;
  }
});

Deno.test("a refused signal is the program's error, not a failed request", async () => {
  // Regression: unowned, it reached the shell's stray-rejection handler,
  // which turned the screen to network-error after a sign-in that worked.
  const origCred = globalThis.PublicKeyCredential;
  globalThis.PublicKeyCredential = class {
    static signalCurrentUserDetails() {
      return Promise.reject(Object.assign(new Error("rpId is not a registrable suffix"), { name: "SecurityError" }));
    }
  };
  try {
    const { signal } = await import("./passkey-signals.js");
    const { ProgramError } = await import("./fragment.js");
    const err = await signal("signalCurrentUserDetails", { rpId: "elsewhere" }).then(() => null, (e) => e);
    if (!(err instanceof ProgramError) || !String(err.message).includes("SecurityError")) {
      throw new Error(`smoke failed: refused as ${err?.constructor?.name}: ${err?.message}`);
    }
  } finally {
    globalThis.PublicKeyCredential = origCred;
  }
});

Deno.test({
  name: "a guest minted after a sign-in landed does not take the person's place",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    // Regression: a sign-in no longer waits for the guest minted at boot, and
    // that guest, arriving after, wrote its token over the person's.
    const origCred = globalThis.PublicKeyCredential;
    const origNavCreds = globalThis.navigator?.credentials;
    globalThis.PublicKeyCredential = class {
      static getClientCapabilities() {
        return Promise.resolve({ immediateGet: true });
      }
      static isConditionalMediationAvailable() {
        return Promise.resolve(true);
      }
    };
    const b64u = (str) => btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    Object.defineProperty(globalThis.navigator, "credentials", {
      value: {
        get: async () => ({
          id: b64u("cred"),
          rawId: new Uint8Array([1]).buffer,
          type: "public-key",
          getClientExtensionResults: () => ({}),
          response: { clientDataJSON: new Uint8Array([2]).buffer, authenticatorData: new Uint8Array([3]).buffer, signature: new Uint8Array([4]).buffer },
        }),
      },
      configurable: true,
    });
    try {
      const { document: doc, Event, mount, reloads } = boot({ config: GUEST_YAML });
      let releaseGuest = null;
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.endsWith("/auth/guest")) {
          return new Promise((resolve) => {
            releaseGuest = () => resolve(new Response(JSON.stringify({ token: "tok-guest", user: { id: "g1", handle: "late-guest", guest: true } })));
          });
        }
        if (u.endsWith("/auth/login/start")) return Promise.resolve(new Response(JSON.stringify({ state: "st", rpId: "localhost", challenge: "Y2hhbA" })));
        if (u.endsWith("/auth/login/verify")) {
          return Promise.resolve(new Response(JSON.stringify({ token: "tok-person", user: { id: "p1", handle: "amber-fox" }, passkey: { rpId: "localhost", userId: b64u("p1") } })));
        }
        return prevFetch(url, init);
      };
      const { createShell } = await import("./shell.js");
      const shell = await createShell({ config: "./shell.yaml", mount });
      await settle(100);
      const assert = check(mount);
      // A slow guest mint started by a write, while the reader signs in via passkey.
      const pendingCommit = shell.sessionLifecycle.commitGuest();
      await settle(20);
      assert(typeof releaseGuest === "function", "lazy mint started when commit requested");
      // The passkey is picked in the field's autofill.
      doc.querySelector("nav .shell-passkey").dispatchEvent(new Event("click", { bubbles: true }));
      await settle(100);
      assert(JSON.parse(localStorage.getItem("pronto-token")).user.id === "p1", "the person's session is the tab's");
      assert(reloads.length === 0 && doc.body.dataset.auth === "user", "another owner's sign-in is the page's in place");
      releaseGuest();
      await pendingCommit.catch(() => {});
      await settle(100);
      assert(JSON.parse(localStorage.getItem("pronto-token")).user.id === "p1", "the late guest took the person's place");
    } finally {
      globalThis.PublicKeyCredential = origCred;
      if (origNavCreds !== undefined) {
        Object.defineProperty(globalThis.navigator, "credentials", { value: origNavCreds, configurable: true });
      }
    }
  },
});

Deno.test({
  name: "a click before the challenge is in hand asks the device as usual, never alone",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    // Regression: the device was asked alone after waiting on a challenge
    // still on its way, by when the click's activation could have run out;
    // refused, it read as a device with nothing saved.
    const origCred = globalThis.PublicKeyCredential;
    const origNavCreds = globalThis.navigator?.credentials;
    const askedWith = [];
    globalThis.PublicKeyCredential = class {
      static getClientCapabilities() {
        return Promise.resolve({ immediateGet: true });
      }
    };
    Object.defineProperty(globalThis.navigator, "credentials", {
      value: {
        get: async (opts) => {
          askedWith.push(opts.uiMode ?? "default");
          throw Object.assign(new Error("dismissed"), { name: "NotAllowedError" });
        },
      },
      configurable: true,
    });
    try {
      const { document: doc, Event, mount } = boot({ config: GUEST_YAML });
      const prevFetch = globalThis.fetch;
      let answerChallenge;
      globalThis.fetch = (url, init) => {
        if (String(url).endsWith(".html")) return Promise.resolve(new Response(`<section class="screen" data-screen="home"><button type="button" id="keep" data-auth-action="device">Sign in</button></section>`));
        if (String(url).endsWith("/auth/login/start")) {
          return new Promise((resolve) => { answerChallenge = () => resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" })); });
        }
        return prevFetch(url, init);
      };
      const { createShell } = await import("./shell.js");
      await createShell({ config: "./shell.yaml", mount });
      const assert = check(mount);
      const answerPendingChallenge = answerChallenge;
      mount.querySelector("#keep").dispatchEvent(new Event("click", { bubbles: true }));
      answerPendingChallenge();
      await settle(500);
      assert(askedWith.join() === "default", `a challenge on its way is waited for and the device asked as usual, got ${askedWith}`);
    } finally {
      globalThis.PublicKeyCredential = origCred;
      if (origNavCreds !== undefined) {
        Object.defineProperty(globalThis.navigator, "credentials", { value: origNavCreds, configurable: true });
      }
    }
  },
});

// A browser whose passkey autofill the test drives: a conditional request
// waits until `pick` answers it with a passkey, or its signal lets it go.
function passkeyBrowser() {
  const b64u = (str) => btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const asked = [];
  let waiting = null;
  let refusing = null;
  const cred = (id) => ({
    id,
    rawId: new Uint8Array([1]).buffer,
    type: "public-key",
    getClientExtensionResults: () => ({}),
    response: { clientDataJSON: new Uint8Array([2]).buffer, authenticatorData: new Uint8Array([3]).buffer, signature: new Uint8Array([4]).buffer },
  });
  const browser = {
    b64u,
    asked,
    created: [],
    released: 0,
    pick: (id) => waiting?.(cred(id)),
    refuse: (name) => refusing?.(Object.assign(new Error(name), { name })),
    credentials: {
      get: (opts) => {
        if (opts.mediation === "conditional") {
          asked.push("conditional");
          return new Promise((resolve, reject) => {
            waiting = resolve;
            refusing = reject;
            opts.signal.addEventListener("abort", () => {
              browser.released++;
              waiting = null;
              reject(Object.assign(new Error("released"), { name: "AbortError" }));
            });
          });
        }
        const allowed = opts.publicKey.allowCredentials.map((c) => b64u(String.fromCharCode(...new Uint8Array(c.id))));
        asked.push(allowed.join() || "list");
        return Promise.resolve(cred(allowed[0]));
      },
      create: (opts) => {
        browser.created.push(opts);
        return Promise.resolve({
          id: b64u("cred-new"),
          rawId: new Uint8Array([7]).buffer,
          type: "public-key",
          getClientExtensionResults: () => ({}),
          response: { clientDataJSON: new Uint8Array([1]).buffer, attestationObject: new Uint8Array([2]).buffer, getTransports: () => ["internal"] },
        });
      },
    },
  };
  return browser;
}

Deno.test({
  name: "Passkey: faces that ask for their own passkey alone, then one field whose autofill offers the rest and whose new name makes one",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const origCred = globalThis.PublicKeyCredential;
    const origNavCreds = globalThis.navigator?.credentials;
    globalThis.PublicKeyCredential = class {
      static isConditionalMediationAvailable() {
        return Promise.resolve(true);
      }
      static signalCurrentUserDetails() {
        return Promise.resolve();
      }
    };
    const browser = passkeyBrowser();
    const { b64u } = browser;
    Object.defineProperty(globalThis.navigator, "credentials", { value: browser.credentials, configurable: true });
    const people = { [b64u("cred-ana")]: { id: "ana", handle: "Ana-3fa2" }, [b64u("cred-marta")]: { id: "marta", handle: "Marta-c4d8" } };
    const tagged = [];
    globalThis.gtag = (...args) => tagged.push(args);
    try {
      const { document: doc, Event, mount, reloads } = boot({ config: GUEST_YAML + CONVERSION_YAML });
      const conversions = () => tagged.filter(([command]) => command === "event");
      const registered = [];
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.endsWith("/auth/login/start")) return Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }));
        if (u.endsWith("/auth/login/verify")) {
          const user = people[JSON.parse(init.body).response.id];
          return Promise.resolve(Response.json({ token: `tok-${user.id}`, user, passkey: { rpId: "localhost", userId: b64u(user.id) } }));
        }
        if (u.endsWith("/auth/register/start")) {
          registered.push(JSON.parse(init.body).name);
          return Promise.resolve(Response.json({ state: "st-reg", rp: { id: "localhost", name: "localhost" }, challenge: "Y2hhbA", user: { id: "dTE", name: "Zed", displayName: "Zed" } }));
        }
        // The device's guest, promoted: its id kept.
        if (u.endsWith("/auth/register/verify")) return Promise.resolve(Response.json({ token: "tok-zed", user: { id: "g1", handle: "Zed-5e21" }, passkey: { rpId: "localhost", userId: "dTE" } }));
        if (u.endsWith("/auth/guest")) return Promise.resolve(Response.json({ token: "tok-guest", user: { id: "g1", handle: "sunlit-fox-01", guest: true } }));
        if (u.includes("/crud/app_user")) return Promise.resolve(Response.json([{ id: "x" }]));
        return prevFetch(url, init);
      };
      localStorage.setItem("pronto-device-accounts", JSON.stringify([{ id: "ana", handle: "Ana-3fa2", credential: b64u("cred-ana") }]));
      const { createShell } = await import("./shell.js");
      await createShell({ config: "./shell.yaml", mount });
      const assert = check(mount);
      const click = (el) => el.dispatchEvent(new Event("click", { bubbles: true }));
      const openPasskey = async () => {
        click(doc.querySelector("nav .shell-signin"));
        click(doc.querySelector("nav .shell-passkey"));
        await settle(60);
        return doc.querySelector("nav .shell-signin-panel > .shell-accounts");
      };

      // Someone signed in here before: Sign in asks, and Passkey shows them.
      let step = await openPasskey();
      assert(step && doc.querySelector("nav .shell-signin-ways").hidden, "Passkey opens in place of the ways in");
      assert([...step.querySelectorAll(".shell-face")].map((f) => f.getAttribute("aria-label")).join() === "Ana", "Ana's face, by her name alone");
      const field = step.querySelector('.shell-passkey-form input[autocomplete="username webauthn"]');
      assert(field && step.querySelector(".shell-passkey-go")?.getAttribute("aria-label") === "Create a passkey", "one field marked for passkey autofill, and → to make one");
      assert(browser.asked.join() === "conditional", `the field holds the browser's passkey autofill open, got ${browser.asked}`);

      // A face asks for its own passkey alone, the autofill let go first.
      click(step.querySelector(".shell-face-pick"));
      await settle(300);
      assert(browser.released === 1 && browser.asked.join() === `conditional,${b64u("cred-ana")}`, `the autofill let go, then Ana's passkey alone, got ${browser.asked} released ${browser.released}`);
      assert(reloads.length === 0 && doc.querySelector("nav .shell-person .handle")?.textContent === "Ana", "Ana's page, in place");

      // Signed out, a passkey picked in the field's autofill signs in.
      click(doc.querySelector("nav .shell-person"));
      click(doc.querySelector('nav [data-auth-action="signout"]'));
      await settle(300);
      step = await openPasskey();
      browser.pick(b64u("cred-marta"));
      await settle(300);
      assert(doc.querySelector("nav .shell-person .handle")?.textContent === "Marta", "Marta's page, from the autofill");
      assert(JSON.parse(localStorage.getItem("pronto-device-accounts")).map((a) => a.id).join() === "marta,ana", "Marta first now");
      assert(conversions().length === 0, `a returning sign-in is no signup, got ${JSON.stringify(conversions())}`);

      // A new name in the field makes a passkey under it, the autofill let go.
      click(doc.querySelector("nav .shell-person"));
      click(doc.querySelector('nav [data-auth-action="signout"]'));
      await settle(300);
      step = await openPasskey();
      const released = browser.released;
      step.querySelector("input").value = " Zed ";
      step.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await settle(300);
      assert(browser.released === released + 1, "the autofill let go before the passkey is made");
      assert(registered.join() === "Zed" && browser.created.length === 1, `made under the name, got ${registered}`);
      assert(doc.querySelector("nav .shell-person .handle")?.textContent === "Zed", "Zed's page, in place");
      assert(JSON.stringify(conversions()) === JSON.stringify([["event", "conversion", { send_to: "AW-1/label", transaction_id: "g1" }]]), `the guest made a person is one signup, got ${JSON.stringify(conversions())}`);

      // Regression: an autofill that failed fell through to adopt no session,
      // and the shell threw. The reader's no is quiet; any other failure is
      // said; neither asks again nor signs anyone in.
      click(doc.querySelector("nav .shell-person"));
      click(doc.querySelector('nav [data-auth-action="signout"]'));
      await settle(300);
      for (const [name, said] of [["NotAllowedError", false], ["SecurityError", true]]) {
        step = await openPasskey();
        const asked = browser.asked.length;
        browser.refuse(name);
        await settle(300);
        assert(step.querySelector(".shell-auth-error").hidden === !said && step.isConnected, `${name} ${said ? "is said" : "is quiet"}, in the step still open`);
        assert(browser.asked.length === asked && !doc.querySelector("nav .shell-person"), `nobody signed in, and nothing asked again, got ${browser.asked.slice(asked)}`);
        click(step.querySelector(".shell-accounts-back"));
        click(doc.querySelector("nav .shell-signin"));
      }
    } finally {
      delete globalThis.gtag;
      globalThis.PublicKeyCredential = origCred;
      if (origNavCreds !== undefined) Object.defineProperty(globalThis.navigator, "credentials", { value: origNavCreds, configurable: true });
    }
  },
});

Deno.test({
  name: "Sign in on a device nobody signed in on makes the reader the guest at once, and that guest, having written nothing, becomes an account it reaches silently",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const origCred = globalThis.PublicKeyCredential;
    const origNavCreds = globalThis.navigator?.credentials;
    globalThis.PublicKeyCredential = class {
      static isConditionalMediationAvailable() {
        return Promise.resolve(true);
      }
      static signalCurrentUserDetails() {
        return Promise.resolve();
      }
    };
    const browser = passkeyBrowser();
    const { b64u } = browser;
    Object.defineProperty(globalThis.navigator, "credentials", { value: browser.credentials, configurable: true });
    try {
      const { document: doc, Event, mount, reloads } = boot({ config: GUEST_YAML });
      const verifiedWith = [];
      const prevFetch = globalThis.fetch;
      let guestMints = 0;
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.endsWith("/auth/login/start")) return Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }));
        if (u.endsWith("/auth/login/verify")) {
          verifiedWith.push(init.headers.Authorization ?? "no token");
          return Promise.resolve(Response.json({ token: "tok-owner", user: { id: "u9", handle: "amber-otter-77aa" }, passkey: { rpId: "localhost", userId: "dTk" } }));
        }
        if (u.endsWith("/auth/guest")) {
          guestMints++;
          return Promise.resolve(Response.json({ token: "tok-guest", user: { id: "g1", handle: "sunlit-fox-01", guest: true } }));
        }
        if (u.includes("/crud/app_user")) return Promise.resolve(Response.json([{ id: "x" }]));
        return prevFetch(url, init);
      };
      const { createShell } = await import("./shell.js");
      createShell({ config: "./shell.yaml", mount });
      await settle(200);
      const assert = check(mount);
      const click = (el) => el.dispatchEvent(new Event("click", { bubbles: true }));
      click(doc.querySelector("nav .shell-signin"));
      await settle(60);
      const chip = doc.querySelector("nav .shell-me > .shell-signin.shell-guest");
      const panel = doc.querySelector("nav .shell-signin-panel");
      assert(chip?.querySelector(".handle")?.textContent === "Guest" && !panel.hidden && guestMints === 1, "Sign in mints a guest on first device login and opens its panel");
      assert(JSON.parse(localStorage.getItem("pronto-token")).shown === true, "and the device remembers it");

      // Staying with device login, logging out, and clicking Sign in again mints a fresh device login.
      click(panel.querySelector('.shell-guest-signout[data-auth-action="signout"]'));
      await settle(200);
      assert(localStorage.getItem("pronto-token") === null, "guest sign-out clears session");
      click(doc.querySelector("nav .shell-signin"));
      await settle(60);
      const panel2 = doc.querySelector("nav .shell-signin-panel");
      assert(guestMints === 2, `re-entering after guest sign-out mints a fresh guest session, got ${guestMints}`);
      assert(doc.querySelector("nav .shell-me > .shell-signin.shell-guest .handle")?.textContent === "Guest", "new Guest chip shown after sign-out + Sign in");
      assert(!panel2?.hidden, "panel opens on new device session");

      // A passkey sign-in authenticates directly with no guest token carried along.
      click(panel2.querySelector(".shell-passkey"));
      await settle(60);
      browser.pick(b64u("cred-owner"));
      await settle(300);
      assert(verifiedWith.join() === "no token", `the untouched guest is not carried along, got ${verifiedWith}`);
      assert(!doc.querySelector("nav .shell-auth-choice") && reloads.length === 0, "no Switch or Stay, no reload");
      assert(doc.querySelector("nav .shell-person .handle")?.textContent === "amber otter", "the account's page, in place");
    } finally {
      globalThis.PublicKeyCredential = origCred;
      if (origNavCreds !== undefined) Object.defineProperty(globalThis.navigator, "credentials", { value: origNavCreds, configurable: true });
    }
  },
});

Deno.test({
  name: "a served Sign in another release drew gives way to this one's, whose My device opens its accounts",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    // Regression: a document rendered before My device opened onto accounts
    // held its older box, which the shell bound and found no My device in.
    const origCred = globalThis.PublicKeyCredential;
    globalThis.PublicKeyCredential = class {};
    try {
      const { document: doc, Event, mount } = boot({ config: GUEST_YAML });
      const { drawStrip, signinBox } = await import("./chrome.js");
      const cfg = { routes: [{ path: "/", screen: "home", nav: { label: "Home" } }], auth: { service: "/auth" } };
      const served = drawStrip(doc, cfg);
      const older = signinBox(doc, cfg);
      older.querySelector('[data-auth-action="accounts"]').setAttribute("data-auth-action", "device");
      served.append(older);
      mount.before(served);
      const { createShell } = await import("./shell.js");
      await createShell({ config: "./shell.yaml", mount });
      const assert = check(mount);
      assert(!doc.querySelector('nav [data-auth-action="device"]'), "the older box is gone");
      doc.querySelector("nav .shell-signin").dispatchEvent(new Event("click", { bubbles: true }));
      doc.querySelector('nav [data-auth-action="accounts"]').dispatchEvent(new Event("click", { bubbles: true }));
      assert(doc.querySelector("nav .shell-signin-panel > .shell-accounts"), "and this release's My device opens its accounts");
    } finally {
      globalThis.PublicKeyCredential = origCred;
    }
  },
});

Deno.test("the nav's Sign in puts Passkey ahead of More options (email) while keeping primary providers first", async () => {
  const { document } = parseHTML("<!doctype html><html><body><nav></nav></body></html>");
  const { signinBox, localizeStrip } = await import("./chrome.js");
  for (const [providers, expected] of [
    [["google", "email"], ["google", "accounts", "email"]],
    [["email"], ["accounts", "email"]],
  ]) {
    const cfg = { routes: [], auth: { service: "/auth", providers } };
    const nav = document.createElement("nav");
    nav.append(signinBox(document, cfg));
    localizeStrip(nav, cfg, { here: "/deck", messages: {}, locale: "en" });
    const order = [...nav.querySelectorAll(".shell-signin-ways > *")].map((el) => el.dataset.provider ?? el.dataset.authAction);
    if (order.join("|") !== expected.join("|")) {
      throw new Error(`smoke failed: expected ${expected.join("|")}, got ${order.join("|")}`);
    }
    const more = nav.querySelector('.shell-provider[data-provider="email"]');
    if (more?.textContent !== "More options" || more.getAttribute("aria-label") !== "More options") {
      throw new Error(`smoke failed: expected More options, got ${more?.textContent} / ${more?.getAttribute("aria-label")}`);
    }
  }
});

Deno.test({
  name: "a credential provider keeps its styled link and overlays FedCM when IdentityCredential is available, and falls back to redirect without it",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const origCred = globalThis.PublicKeyCredential;
    const origIdentity = globalThis.IdentityCredential;
    globalThis.PublicKeyCredential = class {};
    globalThis.IdentityCredential = class {};
    try {
      const { document: doc, Event, mount } = boot({ config: GUEST_YAML.replace("  service: /auth\n", "  service: /auth\n  providers: [google]\n") });
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) =>
        String(url).endsWith("/auth/oidc") ? Promise.resolve(Response.json({ passkeys: "signup", providers: ["google"], credential: { google: "client-123" } })) : prevFetch(url, init);
      const { createShell } = await import("./shell.js");
      await createShell({ config: "./shell.yaml", mount });
      const assert = check(mount);
      const wrap = doc.querySelector('nav .shell-provider-wrap[data-provider="google"]');
      const link = wrap?.querySelector('a.shell-provider[data-provider="google"]');
      assert(wrap && link, "Google keeps its styled link inside a wrap without rendering flips");
      assert(!doc.querySelector("nav .shell-provider-button"), "no GIS button holder replaces the link");
      assert(!wrap.querySelector("iframe"), "a visitor who has not opened the panel loads no FedCM frame");
      doc.querySelector("nav .shell-signin").dispatchEvent(new Event("click", { bubbles: true }));
      const frame = wrap.querySelector("iframe.shell-provider-active");
      assert(frame?.getAttribute("src")?.startsWith("/auth/oidc/google/button?prompt="), `opening the panel mounts the active+prompt FedCM frame, got ${frame?.getAttribute("src")}`);
      assert(frame.getAttribute("allow") === "identity-credentials-get", "which may ask FedCM");
      assert(frame.hasAttribute("data-pending"), "and waits for ready before intercepting clicks");
      assert(!doc.querySelector('script[src*="accounts.google.com"]'), "and the terminal loads no Google script itself");
      wrap.closest(".shell-signin-panel").querySelector(".shell-signin-close").dispatchEvent(new Event("click", { bubbles: true }));
      assert(!wrap.querySelector("iframe"), "closing the panel removes the FedCM frame");
    } finally {
      globalThis.IdentityCredential = origIdentity;
    }

    // Without IdentityCredential (e.g. Safari/Firefox), no FedCM frame mounts and the styled link stays plain.
    delete globalThis.IdentityCredential;
    try {
      const { document: doc, Event, mount } = boot({ config: GUEST_YAML.replace("  service: /auth\n", "  service: /auth\n  providers: [google]\n") });
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) =>
        String(url).endsWith("/auth/oidc") ? Promise.resolve(Response.json({ passkeys: "signup", providers: ["google"], credential: { google: "client-123" } })) : prevFetch(url, init);
      const { createShell } = await import("./shell.js");
      await createShell({ config: "./shell.yaml", mount });
      const assert = check(mount);
      doc.querySelector("nav .shell-signin").dispatchEvent(new Event("click", { bubbles: true }));
      assert(!doc.querySelector("nav .shell-provider-wrap"), "without FedCM no overlay wrap is added");
      assert(doc.querySelector('nav a.shell-provider[data-provider="google"]'), "the styled redirect link stands directly");
      assert(!doc.querySelector("nav iframe.shell-provider-active"), "no FedCM frame mounts");
    } finally {
      globalThis.PublicKeyCredential = origCred;
      globalThis.IdentityCredential = origIdentity;
    }
  },
});

Deno.test({
  name: "a provider's prompt stays off by default and is framed on interaction only when opted in",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const origCred = globalThis.PublicKeyCredential;
    const origIdentity = globalThis.IdentityCredential;
    globalThis.PublicKeyCredential = class {};
    globalThis.IdentityCredential = class {};
    try {
      // Off by default: even after a trusted press outside the panel, no prompt opens.
      {
        const { document: doc, Event, mount } = boot({ config: GUEST_YAML.replace("  service: /auth\n", "  service: /auth\n  providers: [google]\n") });
        const prevFetch = globalThis.fetch;
        globalThis.fetch = (url, init) =>
          String(url).endsWith("/auth/oidc") ? Promise.resolve(Response.json({ passkeys: "signup", providers: ["google"], credential: { google: "client-123" } })) : prevFetch(url, init);
        const { createShell } = await import("./shell.js");
        await createShell({ config: "./shell.yaml", mount });
        const assert = check(mount);
        const ev = new Event("pointerdown", { bubbles: true });
        Object.defineProperty(ev, "isTrusted", { value: true });
        mount.dispatchEvent(ev);
        assert(doc.querySelector("body > iframe.shell-provider-prompt") === null, "no prompt without auth.prompt: true");
      }

      const { document: doc, Event, mount } = boot({ config: GUEST_YAML.replace("  service: /auth\n", "  service: /auth\n  prompt: true\n  providers: [google]\n") });
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) =>
        String(url).endsWith("/auth/oidc") ? Promise.resolve(Response.json({ passkeys: "signup", providers: ["google"], credential: { google: "client-123" } })) : prevFetch(url, init);
      const { createShell } = await import("./shell.js");
      await createShell({ config: "./shell.yaml", mount });
      const assert = check(mount);
      const prompt = () => doc.querySelector("body > iframe.shell-provider-prompt");
      // A crawler or a visit no one touches pays nothing of Google's.
      assert(prompt() === null, "no prompt before a person is there");
      const press = (el) => {
        const e = new Event("pointerdown", { bubbles: true });
        Object.defineProperty(e, "isTrusted", { value: true });
        el.dispatchEvent(e);
      };
      mount.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      assert(prompt() === null, "a script's press is no person's");
      // Regression: a press on the way to the panel spent the prompt for good.
      press(doc.querySelector("nav .shell-signin"));
      assert(prompt() === null, "the panel's own button serves a press on Sign in");
      press(mount);
      assert(prompt()?.getAttribute("src")?.startsWith("/auth/oidc/google/button?prompt="), `a person's first press frames the prompt, got ${prompt()?.getAttribute("src")}`);
      assert(prompt().getAttribute("allow") === "identity-credentials-get", "which may ask FedCM");
      // Regression: a prompt framed while signed out outlived a passkey
      // sign-in and could sign Google in over the account.
      const { renderSession } = await import("./signin.js");
      renderSession({ user: { id: "u1", handle: "ana", guest: false }, passkey: true }, { app: "t", auth: { service: "/auth" } }, null, (k) => k);
      assert(prompt() === null, "signing in another way withdraws the prompt");
    } finally {
      globalThis.PublicKeyCredential = origCred;
      globalThis.IdentityCredential = origIdentity;
    }
  },
});

Deno.test({
  name: "an app's own control for a credential provider redirects cleanly without swapping into an iframe",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const origCred = globalThis.PublicKeyCredential;
    globalThis.PublicKeyCredential = class {};
    const SCREEN = `<section class="screen" data-screen="home"><button type="button" id="btn-auth-google" data-auth-provider="google">Google</button></section>`;
    try {
      const { Event, mount } = boot({ config: GUEST_YAML.replace("  service: /auth\n", "  service: /auth\n  providers: [google]\n") });
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        if (String(url).endsWith("/auth/oidc")) return Promise.resolve(Response.json({ passkeys: "signup", providers: ["google"], credential: { google: "client-123" } }));
        return String(url).endsWith(".html") ? Promise.resolve(new Response(SCREEN)) : prevFetch(url, init);
      };
      const { createShell } = await import("./shell.js");
      createShell({ config: "./shell.yaml", mount });
      await settle(300);
      const assert = check(mount);
      mount.querySelector("#btn-auth-google").dispatchEvent(new Event("click", { bubbles: true }));
      assert(!mount.querySelector("iframe.shell-provider-frame, iframe.shell-provider-active"), "app control does not swap into a Google iframe");
      assert(String(globalThis.location.href).endsWith("/auth/oidc/google/start?return=%2F%3Fpage%3D2"), `clicking starts the OIDC redirect, got ${globalThis.location.href}`);
    } finally {
      globalThis.PublicKeyCredential = origCred;
    }
  },
});

Deno.test({
  name: "a served panel drawn with the program's providers keeps only those this deployment turns on",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    // Regression: a prerendered document's panel held Google for a deployment
    // that turns on none, and its link led to a 404.
    const origCred = globalThis.PublicKeyCredential;
    globalThis.PublicKeyCredential = class {};
    try {
      const { document: doc, mount } = boot({ config: GUEST_YAML.replace("  service: /auth\n", "  service: /auth\n  providers: [google]\n") });
      const { drawStrip, signinBox } = await import("./chrome.js");
      const cfg = { routes: [{ path: "/", screen: "home", nav: { label: "Home" } }], auth: { service: "/auth", providers: ["google"] } };
      const served = drawStrip(doc, cfg);
      served.append(signinBox(doc, cfg));
      mount.before(served);
      const assert = check(mount);
      assert(served.querySelector('.shell-provider[data-provider="google"]'), "the document was drawn with Google");
      const prevFetch = globalThis.fetch;
      // A visitor's guest, as the auth service answers one: still a visitor's panel.
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.endsWith("/auth/oidc")) return Promise.resolve(Response.json({ passkeys: "signup", providers: [] }));
        if (u.endsWith("/auth/guest")) return Promise.resolve(Response.json({ token: "t", user: { id: "u1", handle: "sunlit-fox-01", guest: true } }));
        return prevFetch(url, init);
      };
      const { createShell } = await import("./shell.js");
      createShell({ config: "./shell.yaml", mount });
      await settle(300);
      assert(doc.querySelector("nav .shell-signin-panel"), "the visitor's panel stands");
      assert(!doc.querySelector("nav .shell-provider"), "a deployment with no provider keeps no provider's link");
      assert(doc.querySelector('nav [data-auth-action="accounts"]'), "and keeps this device's way in");
    } finally {
      globalThis.PublicKeyCredential = origCred;
    }
  },
});

Deno.test({
  name: "a guest taken up again from the device's cookie keeps what the device knows of it: that it wrote, that it was shown",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    // Regression: the boot stored the cookie's fresh guest token over the
    // device's, and a shown guest was a visitor's Sign in again on reload.
    const origCred = globalThis.PublicKeyCredential;
    globalThis.PublicKeyCredential = class {};
    try {
      const { document: doc, mount } = boot({ config: GUEST_YAML, cookie: "mecha_session_hint=1" });
      localStorage.setItem("pronto-token", JSON.stringify({ token: "tok-old", user: { id: "g1", handle: "sunlit-fox-01", guest: true }, committed: true, shown: true }));
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.endsWith("/auth/session")) return Promise.resolve(Response.json({ token: "tok-fresh", user: { id: "g1", handle: "sunlit-fox-01", guest: true } }));
        if (u.includes("/crud/app_user")) return Promise.resolve(Response.json([{ id: "g1" }]));
        return prevFetch(url, init);
      };
      const { createShell } = await import("./shell.js");
      createShell({ config: "./shell.yaml", mount });
      await settle(300);
      const assert = check(mount);
      const stored = JSON.parse(localStorage.getItem("pronto-token"));
      assert(stored.token === "tok-fresh" && stored.committed === true && stored.shown === true, `the fresh token, the device's knowledge kept, got ${JSON.stringify(stored)}`);
      assert(doc.querySelector("nav .shell-me > .shell-signin.shell-guest .handle")?.textContent === "Guest", "still the guest's chip");
    } finally {
      globalThis.PublicKeyCredential = origCred;
    }
  },
});

Deno.test({
  name: "Tabs of one device share its guest: one minting takes the guest another kept first, and only a change of account reloads a tab",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    // Regression: two tabs opened together each minted a guest, and the first
    // reloaded when the second stored its own.
    const { mount, reloads } = boot({ config: GUEST_YAML });
    const adopted = [];
    // Another tab's write, as the browser tells this one: the storage event.
    const onStorage = [];
    const prevListen = globalThis.addEventListener;
    globalThis.addEventListener = (type, fn, opts) => type === "storage" ? onStorage.push(fn) : prevListen.call(globalThis, type, fn, opts);
    let answerMint;
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (url, init) => {
      const u = String(url);
      if (u.endsWith("/auth/guest")) return new Promise((resolve) => (answerMint = () => resolve(Response.json({ token: "tok-mine", user: { id: "g-mine", handle: "sunlit-fox-01", guest: true } }))));
      if (u.endsWith("/auth/session/adopt")) {
        adopted.push(init.headers.Authorization);
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (u.includes("/crud/app_user")) return Promise.resolve(Response.json([{ id: "x" }]));
      return prevFetch(url, init);
    };
    const stored = (value) => {
      const newValue = JSON.stringify(value);
      localStorage.setItem("pronto-token", newValue);
      for (const fn of onStorage) fn({ key: "pronto-token", newValue });
    };
    const { createShell } = await import("./shell.js");
    const shell = await createShell({ config: "./shell.yaml", mount });
    await settle(100);
    const assert = check(mount);
    assert(answerMint === undefined, "no guest is minted before a write");
    const pendingCommit = shell.sessionLifecycle.commitGuest();
    await settle(50);
    const theirs = { token: "tok-theirs", user: { id: "g-theirs", handle: "amber-otter-02", guest: true } };
    stored(theirs);
    answerMint();
    await pendingCommit;
    await settle(200);
    assert(reloads.length === 0, `a tab still minting reloads for no guest kept first, got ${reloads.length}`);
    assert(JSON.parse(localStorage.getItem("pronto-token")).user.id === "g-theirs" && adopted.length === 0, `the guest kept first is this tab's too, and its own is not adopted, got ${localStorage.getItem("pronto-token")} / ${adopted}`);
    stored({ ...theirs, token: "tok-theirs-renewed" });
    await settle(20);
    assert(reloads.length === 0, "a token renewed elsewhere keeps the account, and the page");
    stored({ token: "tok-person", user: { id: "u1", handle: "Ana-3fa2" } });
    await settle(20);
    assert(reloads.length === 1, `an account changed elsewhere reloads the tab, got ${reloads.length}`);
    globalThis.addEventListener = prevListen;
  },
});

Deno.test({
  name: "A visitor tab adopts another tab's newly stored guest session in place without reloading",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const { mount, reloads } = boot({ config: GUEST_YAML });
    const onStorage = [];
    const prevListen = globalThis.addEventListener;
    globalThis.addEventListener = (type, fn, opts) => type === "storage" ? onStorage.push(fn) : prevListen.call(globalThis, type, fn, opts);
    try {
      const { createShell } = await import("./shell.js");
      const shell = await createShell({ config: "./shell.yaml", mount });
      await settle(100);
      const guest = { token: "tok-first", user: { id: "g-first", handle: "amber-otter-01", guest: true } };
      const newValue = JSON.stringify(guest);
      localStorage.setItem("pronto-token", newValue);
      for (const fn of onStorage) fn({ key: "pronto-token", newValue });
      await settle(20);
      const assert = check(mount);
      assert(reloads.length === 0, `visitor tab adopts guest storage event without reload, got ${reloads.length}`);
      assert(shell.sessionLifecycle.session()?.user?.id === "g-first", "visitor tab adopted guest session from storage");
    } finally {
      globalThis.addEventListener = prevListen;
    }
  },
});

Deno.test({
  name: "a person signed in again after an external effect, with one way in, finds the panel open on Set up recovery, until Not now",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    let later = false;
    const ways = (u) => {
      if (u.endsWith("/later")) later = true;
      return { ways: [{ kind: "provider", provider: "google", issuer: "https://accounts.google.com", sub: "g1", name: "Ada", email: "ada@example.test", added: "2026-11-20T10:00:00Z", current: true }], recent: true, recovery: !later };
    };
    const config = GUEST_YAML.replace("  required: false\n", "  required: false\n  providers: [google, apple]\n");
    const { document: doc, Event, mount, asked } = boot({ config, ways });
    localStorage.setItem("pronto-token", JSON.stringify({ token: "tok", user: { id: "u1", handle: "Ada-3fa2", email: "ada@example.test" } }));
    const { createShell } = await import("./shell.js");
    createShell({ config: "./shell.yaml", mount });
    await settle(300);
    const assert = check(mount);
    const panel = doc.querySelector("nav #shell-account-panel");
    assert(panel.hidden, "the popover itself stays shut when auto-reminding");
    const dialog = doc.querySelector("dialog.shell-account-dialog");
    assert(dialog && dialog.hasAttribute("open"), "asked, the security dialog opens itself after the sign-in");
    const section = dialog.querySelector(".shell-ways");
    assert(section.nextElementSibling === dialog.querySelector(".shell-danger-zone"), "the ways sit above the isolated Danger zone");
    assert(!section.querySelector(".shell-recovery").hidden, "Set up recovery is asked");
    const listed = [...section.querySelectorAll(".shell-way")];
    assert(listed.length === 1 && listed[0].querySelector(".shell-way-name").textContent === "Google", "its one way in, named by the provider");
    assert(listed[0].querySelector(".shell-way-current").textContent === "This device", "the way this device came in by");
    assert(listed[0].querySelector(".shell-way-detail").textContent === "Your only way in — can't be removed", "the only way in says why it has no Remove");
    assert(!listed[0].querySelector(".shell-way-remove"), "the last way in has no Remove");
    const offered = [...section.querySelectorAll(".shell-way-add .shell-way-provider")].map((b) => b.dataset.provider);
    assert(offered.join("|") === "apple", `a provider it has no link of is offered, got ${offered}`);
    section.querySelector(".shell-later").dispatchEvent(new Event("click", { bubbles: true }));
    await settle(100);
    assert(asked.includes("POST /auth/ways/later") && section.querySelector(".shell-recovery").hidden, "Not now puts the question off");
  },
});

Deno.test({
  name: "ways whose sign-in is not recent offer no change, only the sign-in that would allow one, and a device without its session cookie shows none",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const { document: doc, Event, mount } = boot({ config: GUEST_YAML });
    localStorage.setItem("pronto-token", JSON.stringify({ token: "tok", user: { id: "u1", handle: "Ada-3fa2" }, passkey: { rpId: "localhost", userId: "dTE" } }));
    const { createShell } = await import("./shell.js");
    createShell({ config: "./shell.yaml", mount });
    await settle(300);
    const assert = check(mount);
    const panel = doc.querySelector("nav #shell-account-panel");
    assert(panel.hidden && !doc.querySelector("dialog.shell-account-dialog"), "not asked, panel and dialog stay shut");
    doc.querySelector("nav .shell-me > .shell-person").dispatchEvent(new Event("click", { bubbles: true }));
    panel.querySelector(".shell-account-security").dispatchEvent(new Event("click", { bubbles: true }));
    await settle(100);
    const dialog = doc.querySelector("dialog.shell-account-dialog");
    const section = dialog.querySelector(".shell-ways");
    assert(section.querySelector(".shell-way-add").hidden, "nothing to add on a stale sign-in");
    assert(section.querySelector(".shell-ways-note").textContent === "Sign in again to change these.", "and it says what would allow it");
  },
});

Deno.test({
  name: "a stored guest recovers its device cookie without losing local work",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const { mount } = boot({ config: GUEST_YAML, cookie: "mecha_session_hint=1" });
    const held = { token: "tok-old", user: { id: "g1", handle: "guest", guest: true }, committed: true, shown: true };
    localStorage.setItem("pronto-token", JSON.stringify(held));
    const previous = globalThis.fetch;
    let adopted = 0;
    globalThis.fetch = (url, init) => {
      const path = String(url);
      if (path.endsWith("/auth/session")) return Promise.resolve(new Response(null, { status: 401 }));
      if (path.endsWith("/auth/session/adopt")) {
        adopted++;
        if (init.headers.Authorization !== "Bearer tok-old") throw new Error("adoption lost the guest's bearer");
        return Promise.resolve(Response.json({ ...held, token: "tok-fresh", committed: undefined, shown: undefined }));
      }
      if (path.includes("/crud/app_user")) return Promise.resolve(Response.json([{ id: "g1" }]));
      return previous(url, init);
    };
    const { createShell } = await import("./shell.js");
    createShell({ config: "./shell.yaml", mount });
    await settle(300);
    const assert = check(mount);
    const stored = JSON.parse(localStorage.getItem("pronto-token"));
    assert(adopted === 1, "boot adopts the guest once");
    assert(stored.token === "tok-fresh" && stored.committed && stored.shown, "renewal retains the guest's work and presentation");
  },
});

Deno.test("guest cookie recovery respects a concurrent sign-in, refuses expired bearers and retries after network failure", async () => {
  const { adoptDeviceSession } = await import("./signin.js");
  for (const outcome of ["race", "expired", "offline"]) {
    const { mount } = boot({ cookie: "mecha_session_hint=1" });
    const assert = check(mount);
    const held = { token: "guest-token", user: { id: "g1", guest: true }, committed: true };
    localStorage.setItem("pronto-token", JSON.stringify(held));
    let reads = 0;
    let attempts = 0;
    globalThis.fetch = (url) => {
      if (String(url).endsWith("/session/adopt")) {
        attempts++;
        if (outcome === "offline" && attempts === 1) return Promise.reject(new TypeError("offline"));
        if (outcome === "offline") return Promise.resolve(Response.json({ ...held, token: "fresh" }));
        return Promise.resolve(new Response(null, { status: outcome === "race" ? 409 : 401 }));
      }
      if (String(url).endsWith("/session")) {
        reads++;
        return Promise.resolve(outcome === "race" && reads === 2
          ? Response.json({ token: "account-token", user: { id: "person" } })
          : new Response(null, { status: 401 }));
      }
      throw new Error(`unexpected fetch ${url}`);
    };
    const result = await adoptDeviceSession({ auth: { service: "/auth" } });
    if (outcome === "race") {
      assert(result.user.id === "person" && !result.committed, "concurrent sign-in wins without inheriting guest metadata");
    } else {
      assert(result === null && localStorage.getItem("pronto-token") === JSON.stringify(held), "failed adoption does not overwrite the stored guest");
      if (outcome === "offline") {
        const retried = await adoptDeviceSession({ auth: { service: "/auth" } });
        assert(retried.token === "fresh" && retried.committed, "a subsequent boot retries recovery");
      }
    }
  }
});

Deno.test("a late guest recovery cannot overwrite a newer stored sign-in and adoption errors name their endpoint", async () => {
  const { adoptDeviceSession } = await import("./signin.js");
  for (const outcome of ["late", "late-refusal", "error"]) {
    const { mount, jar } = boot({ cookie: "mecha_session_hint=1" });
    const assert = check(mount);
    const guest = { token: "guest", user: { id: "guest", guest: true } };
    const person = { token: "account", user: { id: "person" } };
    localStorage.setItem("pronto-token", JSON.stringify(guest));
    globalThis.fetch = (url) => {
      if (String(url).endsWith("/session")) return Promise.resolve(new Response(null, { status: 401 }));
      if (String(url).endsWith("/session/adopt")) {
        if (outcome === "error") return Promise.resolve(new Response(null, { status: 503 }));
        localStorage.setItem("pronto-token", JSON.stringify(person));
        return Promise.resolve(outcome === "late-refusal" ? new Response(null, { status: 401 }) : Response.json(guest));
      }
      throw new Error(`unexpected fetch ${url}`);
    };
    if (outcome !== "error") {
      assert(await adoptDeviceSession({ auth: { service: "/auth" } }) === null, "a stale response does not supply the boot's session");
      assert(localStorage.getItem("pronto-token") === JSON.stringify(person), "the newer account is retained");
      assert(jar() === "mecha_session_hint=1", "the newer session hint is retained");
    } else {
      let failure;
      try { await adoptDeviceSession({ auth: { service: "/auth" } }); } catch (error) { failure = error; }
      assert(failure?.message === "503 POST /auth/session/adopt", `wrong adoption failure: ${failure}`);
    }
  }
});

Deno.test("guest adoption drains successful, raced and refused responses", async () => {
  const { adoptGuest } = await import("./signin.js");
  const previous = globalThis.fetch;
  try {
    for (const status of [200, 409, 503]) {
      const response = Response.json({ message: "adoption" }, { status });
      globalThis.fetch = () => Promise.resolve(response);
      let failure;
      try { await adoptGuest({ auth: { service: "/auth" } }, { token: "guest" }); }
      catch (error) { failure = error; }
      if (!response.bodyUsed) throw new Error(`undrained ${status} adoption response`);
      if (status === 503 ? failure?.message !== "503 POST /auth/session/adopt" : failure !== undefined) {
        throw new Error(`unexpected adoption outcome: ${failure}`);
      }
    }
  } finally {
    globalThis.fetch = previous;
  }
});

Deno.test("a provider's return reports signup when it promoted the device's guest, and not when it reached an account already made", async () => {
  const { adoptDeviceSession } = await import("./signin.js");
  const { startConversions } = await import("./conversions.js");
  const send_to = "AW-1/label";
  for (const [answered, expected] of [
    [{ token: "p", user: { id: "g1", handle: "davi-0001" } }, [["event", "conversion", { send_to, transaction_id: "g1" }]]],
    [{ token: "p", user: { id: "u2", handle: "ana-0002" } }, []],
  ]) {
    const { mount } = boot({ cookie: "mecha_session_hint=1" });
    const assert = check(mount);
    localStorage.setItem("pronto-token", JSON.stringify({ token: "g", user: { id: "g1", guest: true }, committed: true }));
    let asked = 0;
    globalThis.fetch = (url) => {
      if (String(url).endsWith("/session")) return Promise.resolve(Response.json(answered, { status: asked++ === 0 ? 200 : 500 }));
      if (String(url).includes("/crud/app_user")) return Promise.resolve(Response.json([{ id: answered.user.id }]));
      throw new Error(`unexpected fetch ${url}`);
    };
    const told = [];
    const conversions = startConversions({ conversions: { signup: send_to }, gtag: (...args) => told.push(args), storage: sessionStorage });
    await adoptDeviceSession({ auth: { service: "/auth" } }, conversions.signedIn);
    // The next boot holds the person, whose account lives: nothing is asked.
    assert(await adoptDeviceSession({ auth: { service: "/auth" } }, conversions.signedIn) === null, "the next boot keeps the person");
    assert(asked === 1, `the session was asked ${asked} times`);
    assert(JSON.stringify(told) === JSON.stringify(expected), `reported ${JSON.stringify(told)}`);
  }
});

// Regression: the recorder posted while the first screen was still mounting,
// so a failed record (offline, a 503) before boot was the boot's fatal banner.
Deno.test({
  name: "the consent record waits for the first screen",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    globalThis.gtag = () => {};
    try {
      const { mount } = boot({ config: GUEST_YAML + CONVERSION_YAML });
      localStorage.setItem("pronto-token", JSON.stringify({ token: "tok-guest", user: { id: "g1", handle: "sunlit-fox-01", guest: true } }));
      const prevFetch = globalThis.fetch;
      const screenUp = [];
      globalThis.fetch = (url, init) => {
        if (String(url).endsWith("/crud/rpc/record_consent")) screenUp.push(Boolean(mount.querySelector('[data-screen="home"]')));
        return prevFetch(url, init);
      };
      const { createShell } = await import("./shell.js");
      createShell({ config: "./shell.yaml", mount });
      await settle(300);
      check(mount)(screenUp.length === 1 && screenUp[0], `recorded once the screen was up, got ${JSON.stringify(screenUp)}`);
    } finally {
      delete globalThis.gtag;
    }
  },
});

const FRAMED_MSG = "Passkeys can't be used inside an embedded view. Open this page in a new tab to sign in.";
const OPEN_TAB_LABEL = "Open in a new tab";

function withEnv({ top, permissionsPolicy, featurePolicy, immediateGet = false, get, create }, fn) {
  const origTop = Object.getOwnPropertyDescriptor(globalThis, "top");
  const origCred = globalThis.PublicKeyCredential;
  const origNavCreds = Object.getOwnPropertyDescriptor(globalThis.navigator, "credentials");
  const origPolicy = Object.getOwnPropertyDescriptor(globalThis.document, "permissionsPolicy");
  const origFeaturePolicy = Object.getOwnPropertyDescriptor(globalThis.document, "featurePolicy");
  if (top !== undefined) Object.defineProperty(globalThis, "top", { value: top, configurable: true });
  if (permissionsPolicy !== undefined) {
    Object.defineProperty(globalThis.document, "permissionsPolicy", { value: permissionsPolicy, configurable: true });
  }
  if (featurePolicy !== undefined) {
    Object.defineProperty(globalThis.document, "featurePolicy", { value: featurePolicy, configurable: true });
  }
  globalThis.PublicKeyCredential = class {
    static getClientCapabilities() {
      return Promise.resolve({ immediateGet });
    }
    static isConditionalMediationAvailable() {
      return Promise.resolve(false);
    }
  };
  Object.defineProperty(globalThis.navigator, "credentials", {
    value: { get, create },
    configurable: true,
  });
  return Promise.resolve().then(fn).finally(() => {
    if (origTop) Object.defineProperty(globalThis, "top", origTop);
    else delete globalThis.top;
    globalThis.PublicKeyCredential = origCred;
    if (origNavCreds) Object.defineProperty(globalThis.navigator, "credentials", origNavCreds);
    else delete globalThis.navigator.credentials;
    if (origPolicy) Object.defineProperty(globalThis.document, "permissionsPolicy", origPolicy);
    else delete globalThis.document.permissionsPolicy;
    if (origFeaturePolicy) Object.defineProperty(globalThis.document, "featurePolicy", origFeaturePolicy);
    else delete globalThis.document.featurePolicy;
  });
}

function assertOpenTabLink(assert, root, label = OPEN_TAB_LABEL) {
  const link = root.querySelector(".shell-auth-open-tab");
  assert(link, "expected Open in a new tab link");
  assert(link.tagName === "A", `expected anchor element, got ${link.tagName}`);
  assert(link.getAttribute("target") === "_blank", `expected target=_blank, got ${link.getAttribute("target")}`);
  assert(link.getAttribute("rel") === "noopener noreferrer", `expected rel=noopener noreferrer, got ${link.getAttribute("rel")}`);
  assert(link.getAttribute("href") === globalThis.location.href, `expected href ${globalThis.location.href}, got ${link.getAttribute("href")}`);
  assert(link.textContent === label, `expected link text ${JSON.stringify(label)}, got ${JSON.stringify(link.textContent)}`);
}

Deno.test({
  name: "framed login gate reports blocked passkey errors with a new-tab link instead of opening nameForm",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const cases = [
      { config: CONFIG_YAML, catalogue: null, framedMsg: FRAMED_MSG, openLabel: OPEN_TAB_LABEL },
      {
        config: TRANSLATED_YAML,
        catalogue: {
          ...CATALOGUE,
          chrome_passkey_framed: "Chaves de acesso não funcionam em iframe.",
          chrome_passkey_open_tab: "Abrir em nova aba",
        },
        framedMsg: "Chaves de acesso não funcionam em iframe.",
        openLabel: "Abrir em nova aba",
      },
    ];
    for (const c of cases) {
      for (const errName of ["NotAllowedError", "SecurityError"]) {
        const { mount, Event } = boot({ config: c.config, catalogue: c.catalogue });
        const assert = check(mount);
        const prevFetch = globalThis.fetch;
        globalThis.fetch = (url, init) => {
          if (String(url).endsWith("/auth/login/start")) {
            return Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }));
          }
          return prevFetch(url, init);
        };
        await withEnv({
          top: {},
          immediateGet: true,
          get: async () => {
            throw Object.assign(new Error("blocked in iframe"), { name: errName });
          },
        }, async () => {
          const { dropAhead } = await import("./signin.js");
          dropAhead();
          const { createShell } = await import("./shell.js");
          createShell({ config: "./shell.yaml", mount });
          await settle(150);
          mount.querySelector(".shell-login form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
          await settle(100);
          const errorBox = mount.querySelector(".login-error");
          assert(!errorBox.hasAttribute("hidden"), `${errName} should show login-error`);
          assert(errorBox.querySelector(".login-error-text").textContent === c.framedMsg, `expected framed message, got ${errorBox.querySelector(".login-error-text").textContent}`);
          assertOpenTabLink(assert, errorBox, c.openLabel);
          assert(!mount.querySelector(".shell-name-form"), `${errName} inside a frame must not open nameForm`);
        });
      }
    }
  },
});

Deno.test({
  name: "gate registration ceremony reports framed or policy-blocked create errors with a new-tab link and skips verify",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const scenarios = [
      { label: "permissionsPolicy denies create in frame", top: {}, policyProp: "permissionsPolicy", policy: { allowsFeature: (f) => f !== "publickey-credentials-create" } },
      { label: "featurePolicy denies create in frame", top: {}, policyProp: "featurePolicy", policy: { allowsFeature: (f) => f !== "publickey-credentials-create" } },
      { label: "window is framed without policy API", top: {}, policyProp: null, policy: null },
    ];
    for (const s of scenarios) {
      for (const errName of ["NotAllowedError", "SecurityError"]) {
        const { mount, Event, asked } = boot({ config: CONFIG_YAML });
        const assert = check(mount);
        let policyDenied = false;
        const prevFetch = globalThis.fetch;
        globalThis.fetch = (url, init) => {
          const u = String(url);
          if (u.endsWith("/auth/login/start")) return Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }));
          if (u.endsWith("/auth/register/start")) {
            asked.push("POST /auth/register/start");
            return Promise.resolve(Response.json({
              state: "st-reg",
              rp: { id: "localhost", name: "localhost" },
              challenge: "Y2hhbA",
              user: { id: "dTE", name: "x", displayName: "x" },
            }));
          }
          if (u.endsWith("/auth/register/verify")) {
            asked.push("POST /auth/register/verify");
            return Promise.resolve(Response.json({}));
          }
          return prevFetch(url, init);
        };
        const policyEnv = s.policyProp
          ? { [s.policyProp]: { allowsFeature: (feature) => (policyDenied ? s.policy.allowsFeature(feature) : true) } }
          : {};
        await withEnv({
          top: s.top,
          ...policyEnv,
          immediateGet: true,
          get: async () => {
            throw Object.assign(new Error("nothing saved"), { name: "NotAllowedError" });
          },
          create: async () => {
            throw Object.assign(new Error("blocked"), { name: errName });
          },
        }, async () => {
          const { dropAhead } = await import("./signin.js");
          dropAhead();
          const { createShell } = await import("./shell.js");
          if (s.top !== globalThis) Object.defineProperty(globalThis, "top", { value: globalThis, configurable: true });
          createShell({ config: "./shell.yaml", mount });
          await settle(150);
          mount.querySelector(".shell-login form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
          await settle(80);
          const form = mount.querySelector(".shell-login .shell-name-form");
          assert(form, `${s.label}: nameForm should open`);
          policyDenied = true;
          if (s.top !== globalThis) Object.defineProperty(globalThis, "top", { value: s.top, configurable: true });
          form.querySelector("input").value = "Ada";
          form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
          await settle(100);
          assert(asked.includes("POST /auth/register/start"), `${s.label}: register/start called`);
          assert(!asked.includes("POST /auth/register/verify"), `${s.label}: register/verify must not be called`);
          const errorEl = form.querySelector(".shell-auth-error");
          assert(!errorEl.hidden, `${s.label} (${errName}): error shown`);
          assert(errorEl.textContent.includes(FRAMED_MSG), `${s.label} (${errName}): framed copy shown, got ${JSON.stringify(errorEl.textContent)}`);
          assertOpenTabLink(assert, errorEl);
        });
      }
    }
  },
});

Deno.test({
  name: "unframed login gate keeps cancellation silent and shows generic error without new-tab link for other failures",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    // 1. Non-immediate login NotAllowedError stays silent.
    {
      const { mount, Event } = boot({ config: CONFIG_YAML });
      const assert = check(mount);
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) =>
        String(url).endsWith("/auth/login/start")
          ? Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }))
          : prevFetch(url, init);
      await withEnv({
        top: globalThis,
        immediateGet: false,
        get: async () => {
          throw Object.assign(new Error("user cancelled"), { name: "NotAllowedError" });
        },
      }, async () => {
        const { dropAhead } = await import("./signin.js");
        dropAhead();
        const { createShell } = await import("./shell.js");
        createShell({ config: "./shell.yaml", mount });
        await settle(120);
        mount.querySelector(".shell-login form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        await settle(100);
        assert(mount.querySelector(".login-error").hasAttribute("hidden"), "unframed NotAllowedError stays silent");
      });
    }

    // 2. Unframed SecurityError shows generic error, no new-tab link, and clears any earlier link.
    {
      const { mount, Event } = boot({ config: CONFIG_YAML });
      const assert = check(mount);
      let failKind = "framed";
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) =>
        String(url).endsWith("/auth/login/start")
          ? Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }))
          : prevFetch(url, init);
      await withEnv({
        top: {},
        immediateGet: true,
        get: async () => {
          if (failKind === "framed") throw Object.assign(new Error("blocked"), { name: "NotAllowedError" });
          if (failKind === "security") throw Object.assign(new Error("bad rpId"), { name: "SecurityError" });
          throw new Error("server boom");
        },
      }, async () => {
        const { dropAhead } = await import("./signin.js");
        dropAhead();
        const { createShell } = await import("./shell.js");
        createShell({ config: "./shell.yaml", mount });
        await settle(120);
        const submit = () => mount.querySelector(".shell-login form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        submit();
        await settle(80);
        assert(mount.querySelector(".login-error .shell-auth-open-tab"), "first framed error shows link");

        Object.defineProperty(globalThis, "top", { value: globalThis, configurable: true });
        failKind = "security";
        submit();
        await settle(80);
        const errorBox = mount.querySelector(".login-error");
        assert(!errorBox.hasAttribute("hidden"), "unframed SecurityError shows error");
        assert(errorBox.querySelector(".login-error-text").textContent === "That did not go through. Try again.", "generic message shown");
        assert(!errorBox.querySelector(".shell-auth-open-tab"), "earlier new-tab link cleared");

        failKind = "other";
        submit();
        await settle(80);
        assert(errorBox.querySelector(".login-error-text").textContent === "That did not go through. Try again.", "generic message for other failures");
        assert(!errorBox.querySelector(".shell-auth-open-tab"), "no new-tab link for other failures");
      });
    }

    // 3. Unframed register NotAllowedError and AbortError stay silent.
    for (const errName of ["NotAllowedError", "AbortError"]) {
      const { mount, Event } = boot({ config: CONFIG_YAML });
      const assert = check(mount);
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.endsWith("/auth/login/start")) return Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }));
        if (u.endsWith("/auth/register/start")) {
          return Promise.resolve(Response.json({
            state: "st-reg",
            rp: { id: "localhost", name: "localhost" },
            challenge: "Y2hhbA",
            user: { id: "dTE", name: "x", displayName: "x" },
          }));
        }
        return prevFetch(url, init);
      };
      await withEnv({
        top: globalThis,
        immediateGet: true,
        get: async () => {
          throw Object.assign(new Error("nothing saved"), { name: "NotAllowedError" });
        },
        create: async () => {
          throw Object.assign(new Error("cancelled"), { name: errName });
        },
      }, async () => {
        const { dropAhead } = await import("./signin.js");
        dropAhead();
        const { createShell } = await import("./shell.js");
        createShell({ config: "./shell.yaml", mount });
        await settle(120);
        mount.querySelector(".shell-login form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        await settle(80);
        const form = mount.querySelector(".shell-login .shell-name-form");
        form.querySelector("input").value = "Ada";
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        await settle(80);
        assert(form.querySelector(".shell-auth-error").hidden, `unframed register ${errName} stays silent`);
      });
    }
  },
});

Deno.test({
  name: "nav and in-page passkey controls show framed guidance with new-tab link and keep unframed cancellation silent",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const SCREEN = `<section class="screen" data-screen="home"><p class="keep"><button type="button" id="keep" data-auth-action="device">Sign in</button></p></section>`;
    const FRAMED_GUEST_YAML = GUEST_YAML.replace("shell/screens/home.html", "shell/screens/framed-passkey.html");
    const { document: doc, Event, mount } = boot({ config: FRAMED_GUEST_YAML });
    const assert = check(mount);
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (url, init) => {
      const u = String(url);
      if (u.endsWith(".html")) return Promise.resolve(new Response(SCREEN));
      if (u.endsWith("/auth/guest")) return Promise.resolve(Response.json({ token: "tok-g", user: { id: "g1", handle: "fox-01", guest: true } }));
      if (u.endsWith("/auth/login/start")) return Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }));
      if (u.endsWith("/auth/register/start")) {
        return Promise.resolve(Response.json({
          state: "st-reg",
          rp: { id: "localhost", name: "localhost" },
          challenge: "Y2hhbA",
          user: { id: "dTE", name: "x", displayName: "x" },
        }));
      }
      return prevFetch(url, init);
    };
    await withEnv({
      top: {},
      immediateGet: true,
      get: async () => {
        throw Object.assign(new Error("blocked"), { name: "NotAllowedError" });
      },
      create: async () => {
        throw Object.assign(new Error("blocked"), { name: "NotAllowedError" });
      },
    }, async () => {
      const { dropAhead } = await import("./signin.js");
      dropAhead();
      const { createShell } = await import("./shell.js");
      await createShell({ config: "./shell.yaml", mount });
      await settle(100);
      const keep = mount.querySelector("#keep");
      assert(keep, "expected #keep button");

      // Framed in-page device button.
      keep.dispatchEvent(new Event("click", { bubbles: true }));
      await settle(100);
      const feedbackErr = mount.querySelector(".keep > .shell-auth-feedback .shell-auth-error");
      assert(feedbackErr && feedbackErr.textContent.includes(FRAMED_MSG), "framed device button shows framed message");
      assertOpenTabLink(assert, feedbackErr);
      assert(!mount.querySelector(".shell-name-form"), "framed device button does not open nameForm");

      // Framed openAccounts register submit.
      doc.querySelector("nav .shell-signin").dispatchEvent(new Event("click", { bubbles: true }));
      await settle(60);
      doc.querySelector("nav .shell-passkey").dispatchEvent(new Event("click", { bubbles: true }));
      await settle(60);
      const passkeyForm = doc.querySelector("nav .shell-passkey-form");
      assert(passkeyForm, "expected .shell-passkey-form");
      passkeyForm.querySelector("input").value = "Ada";
      passkeyForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await settle(100);
      const formErr = passkeyForm.querySelector(".shell-auth-error");
      assert(!formErr.hidden && formErr.textContent.includes(FRAMED_MSG), "framed openAccounts register shows framed message");
      assertOpenTabLink(assert, formErr);
    });

    // Fresh unframed cancellation check for both device button (non-immediate) and openAccounts submit.
    {
      const { document: doc2, Event: Event2, mount: mount2 } = boot({ config: FRAMED_GUEST_YAML });
      const assert2 = check(mount2);
      const prevFetch2 = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.endsWith(".html")) return Promise.resolve(new Response(SCREEN));
        if (u.endsWith("/auth/guest")) return Promise.resolve(Response.json({ token: "tok-g", user: { id: "g1", handle: "fox-01", guest: true } }));
        if (u.endsWith("/auth/login/start")) return Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }));
        if (u.endsWith("/auth/register/start")) {
          return Promise.resolve(Response.json({
            state: "st-reg",
            rp: { id: "localhost", name: "localhost" },
            challenge: "Y2hhbA",
            user: { id: "dTE", name: "x", displayName: "x" },
          }));
        }
        return prevFetch2(url, init);
      };
      await withEnv({
        top: globalThis,
        immediateGet: false,
        get: async () => {
          throw Object.assign(new Error("dismissed"), { name: "NotAllowedError" });
        },
        create: async () => {
          throw Object.assign(new Error("dismissed"), { name: "NotAllowedError" });
        },
      }, async () => {
        const { dropAhead } = await import("./signin.js");
        dropAhead();
        const { createShell } = await import("./shell.js");
        await createShell({ config: "./shell.yaml", mount: mount2 });
        await settle(100);
        const keep2 = mount2.querySelector("#keep");
        assert2(keep2, "expected #keep button in unframed test");

        keep2.dispatchEvent(new Event2("click", { bubbles: true }));
        await settle(80);
        assert2(!mount2.querySelector(".keep > .shell-auth-feedback"), "unframed device cancellation stays silent");

        doc2.querySelector("nav .shell-signin").dispatchEvent(new Event2("click", { bubbles: true }));
        await settle(60);
        doc2.querySelector("nav .shell-passkey").dispatchEvent(new Event2("click", { bubbles: true }));
        await settle(60);
        const passkeyForm = doc2.querySelector("nav .shell-passkey-form");
        assert2(passkeyForm, "expected .shell-passkey-form in unframed test");
        passkeyForm.querySelector("input").value = "Ada";
        passkeyForm.dispatchEvent(new Event2("submit", { bubbles: true, cancelable: true }));
        await settle(80);
        assert2(passkeyForm.querySelector(".shell-auth-error").hidden, "unframed openAccounts register cancellation stays silent");
      });
    }
  },
});

Deno.test({
  name: "permitted frames and split policies evaluate only the attempted WebAuthn operation",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    // 1. A framed page whose policy permits get() treats immediate NotAllowedError as empty and opens nameForm;
    //    when create() is separately denied, only registration shows the framed message.
    for (const policyProp of ["permissionsPolicy", "featurePolicy"]) {
      const { mount, Event } = boot({ config: CONFIG_YAML });
      const assert = check(mount);
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.endsWith("/auth/login/start")) return Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }));
        if (u.endsWith("/auth/register/start")) {
          return Promise.resolve(Response.json({
            state: "st-reg",
            rp: { id: "localhost", name: "localhost" },
            challenge: "Y2hhbA",
            user: { id: "dTE", name: "x", displayName: "x" },
          }));
        }
        return prevFetch(url, init);
      };
      await withEnv({
        top: {},
        [policyProp]: {
          allowsFeature: (feature) => feature === "publickey-credentials-get",
        },
        immediateGet: true,
        get: async () => {
          throw Object.assign(new Error("nothing saved"), { name: "NotAllowedError" });
        },
        create: async () => {
          throw Object.assign(new Error("blocked"), { name: "NotAllowedError" });
        },
      }, async () => {
        const { dropAhead } = await import("./signin.js");
        dropAhead();
        const { createShell } = await import("./shell.js");
        createShell({ config: "./shell.yaml", mount });
        await settle(150);
        mount.querySelector(".shell-login form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        await settle(80);
        assert(mount.querySelector(".login-error").hasAttribute("hidden"), `${policyProp}: permitted get does not show framed error`);
        const form = mount.querySelector(".shell-login .shell-name-form");
        assert(form, `${policyProp}: permitted framed get opens nameForm`);
        form.querySelector("input").value = "Ada";
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        await settle(80);
        const err = form.querySelector(".shell-auth-error");
        assert(!err.hidden && err.textContent.includes(FRAMED_MSG), `${policyProp}: denied create shows framed error`);
        assertOpenTabLink(assert, err);
      });
    }

    // 2. Non-immediate get() cancellation stays silent when get is permitted and create is denied.
    {
      const { mount, Event } = boot({ config: CONFIG_YAML });
      const assert = check(mount);
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) =>
        String(url).endsWith("/auth/login/start")
          ? Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }))
          : prevFetch(url, init);
      await withEnv({
        top: {},
        permissionsPolicy: {
          allowsFeature: (feature) => feature === "publickey-credentials-get",
        },
        immediateGet: false,
        get: async () => {
          throw Object.assign(new Error("dismissed"), { name: "NotAllowedError" });
        },
      }, async () => {
        const { dropAhead } = await import("./signin.js");
        dropAhead();
        const { createShell } = await import("./shell.js");
        createShell({ config: "./shell.yaml", mount });
        await settle(120);
        mount.querySelector(".shell-login form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        await settle(80);
        assert(mount.querySelector(".login-error").hasAttribute("hidden"), "permitted assertion dismissal stays silent even when create is denied");
      });
    }

    // 3. Unrecognized feature name in featurePolicy falls back to frame detection, so a top-level
    //    page cancelling registration stays silent instead of showing the framed error.
    {
      const { mount, Event } = boot({ config: CONFIG_YAML });
      const assert = check(mount);
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.endsWith("/auth/login/start")) return Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }));
        if (u.endsWith("/auth/register/start")) {
          return Promise.resolve(Response.json({
            state: "st-reg",
            rp: { id: "localhost", name: "localhost" },
            challenge: "Y2hhbA",
            user: { id: "dTE", name: "x", displayName: "x" },
          }));
        }
        return prevFetch(url, init);
      };
      await withEnv({
        top: globalThis,
        featurePolicy: {
          features: () => [],
          allowsFeature: () => false,
        },
        immediateGet: true,
        get: async () => {
          throw Object.assign(new Error("nothing saved"), { name: "NotAllowedError" });
        },
        create: async () => {
          throw Object.assign(new Error("cancelled"), { name: "NotAllowedError" });
        },
      }, async () => {
        const { dropAhead } = await import("./signin.js");
        dropAhead();
        const { createShell } = await import("./shell.js");
        createShell({ config: "./shell.yaml", mount });
        await settle(120);
        mount.querySelector(".shell-login form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        await settle(80);
        const form = mount.querySelector(".shell-login .shell-name-form");
        assert(form, "unknown feature in top-level featurePolicy still opens nameForm");
        form.querySelector("input").value = "Ada";
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        await settle(80);
        assert(form.querySelector(".shell-auth-error").hidden, "unknown create feature cancellation on top-level stays silent");
      });
    }

    // 4. In openAccounts, blocked registration under a split policy keeps the framed error and resumes conditional autofill.
    {
      const { document: doc, Event, mount } = boot({ config: GUEST_YAML });
      const assert = check(mount);
      let conditionalStarts = 0;
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.endsWith("/auth/guest")) return Promise.resolve(Response.json({ token: "tok-g", user: { id: "g1", handle: "fox-01", guest: true } }));
        if (u.endsWith("/auth/login/start")) return Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }));
        if (u.endsWith("/auth/register/start")) {
          return Promise.resolve(Response.json({
            state: "st-reg",
            rp: { id: "localhost", name: "localhost" },
            challenge: "Y2hhbA",
            user: { id: "dTE", name: "x", displayName: "x" },
          }));
        }
        return prevFetch(url, init);
      };
      await withEnv({
        top: {},
        permissionsPolicy: {
          features: () => ["publickey-credentials-get", "publickey-credentials-create"],
          allowsFeature: (f) => f === "publickey-credentials-get",
        },
        immediateGet: false,
        get: (opts) => {
          if (opts.mediation === "conditional") {
            conditionalStarts++;
            return new Promise((_resolve, reject) => {
              opts.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
            });
          }
          return Promise.reject(Object.assign(new Error("dismissed"), { name: "NotAllowedError" }));
        },
        create: async () => {
          throw Object.assign(new Error("blocked"), { name: "NotAllowedError" });
        },
      }, async () => {
        globalThis.PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(true);
        const { dropAhead } = await import("./signin.js");
        dropAhead();
        const { createShell } = await import("./shell.js");
        await createShell({ config: "./shell.yaml", mount });
        await settle(60);
        doc.querySelector("nav .shell-signin").dispatchEvent(new Event("click", { bubbles: true }));
        await settle(60);
        doc.querySelector("nav .shell-passkey").dispatchEvent(new Event("click", { bubbles: true }));
        await settle(80);
        assert(conditionalStarts === 1, `expected initial conditional autofill, got ${conditionalStarts}`);
        const form = doc.querySelector("nav .shell-passkey-form");
        form.querySelector("input").value = "Ada";
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        await settle(100);
        const err = form.querySelector(".shell-auth-error");
        assert(!err.hidden && err.textContent.includes(FRAMED_MSG), "blocked create shows framed error");
        assertOpenTabLink(assert, err);
        assert(conditionalStarts === 2, `expected conditional autofill to resume after blocked create, got ${conditionalStarts}`);
      });
    }

    // 5. Top-level policy denial shows generic failure without a new-tab link, and does not open nameForm or stay silent.
    {
      const { mount, Event } = boot({ config: CONFIG_YAML });
      const assert = check(mount);
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) =>
        String(url).endsWith("/auth/login/start")
          ? Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }))
          : prevFetch(url, init);
      await withEnv({
        top: globalThis,
        permissionsPolicy: {
          features: () => ["publickey-credentials-get", "publickey-credentials-create"],
          allowsFeature: () => false,
        },
        immediateGet: true,
        get: async () => {
          throw Object.assign(new Error("blocked by header"), { name: "NotAllowedError" });
        },
      }, async () => {
        const { dropAhead } = await import("./signin.js");
        dropAhead();
        const { createShell } = await import("./shell.js");
        createShell({ config: "./shell.yaml", mount });
        await settle(120);
        mount.querySelector(".shell-login form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        await settle(80);
        const errorBox = mount.querySelector(".login-error");
        assert(!errorBox.hasAttribute("hidden"), "top-level policy denial must not be silent");
        assert(errorBox.querySelector(".login-error-text").textContent === "That did not go through. Try again.", "top-level policy denial shows generic error");
        assert(!errorBox.querySelector(".shell-auth-open-tab"), "top-level policy denial must not suggest opening the same page in a new tab");
        assert(!mount.querySelector(".shell-name-form"), "top-level policy denial must not open nameForm");
      });
    }

    // 6. An AbortError thrown outside navigator.credentials (e.g. aborted verify fetch) is not swallowed as user cancellation.
    {
      const { mount, Event } = boot({ config: CONFIG_YAML });
      const assert = check(mount);
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.endsWith("/auth/login/start")) return Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }));
        if (u.endsWith("/auth/login/verify")) return Promise.reject(Object.assign(new Error("aborted fetch"), { name: "AbortError" }));
        return prevFetch(url, init);
      };
      await withEnv({
        top: globalThis,
        immediateGet: false,
        get: async () => ({
          id: "Y3JlZA",
          rawId: new Uint8Array([1, 2, 3]).buffer,
          type: "public-key",
          getClientExtensionResults: () => ({}),
          response: {
            clientDataJSON: new Uint8Array([1]).buffer,
            authenticatorData: new Uint8Array([2]).buffer,
            signature: new Uint8Array([3]).buffer,
          },
        }),
      }, async () => {
        const { dropAhead } = await import("./signin.js");
        dropAhead();
        const { createShell } = await import("./shell.js");
        createShell({ config: "./shell.yaml", mount });
        await settle(120);
        mount.querySelector(".shell-login form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        await settle(80);
        const errorBox = mount.querySelector(".login-error");
        assert(!errorBox.hasAttribute("hidden"), "aborted verify fetch must show error");
        assert(errorBox.querySelector(".login-error-text").textContent === "That did not go through. Try again.", "aborted verify fetch shows generic error");
      });
    }

    // 7. In openAccounts, unknown policy resumes autofill after a non-framed face error,
    //    and starting a face ceremony clears any earlier .shell-passkey-form framed error.
    {
      const { document: doc, Event, mount } = boot({ config: GUEST_YAML });
      const assert = check(mount);
      localStorage.setItem("pronto-device-accounts", JSON.stringify([{ id: "u1", handle: "Ada-1234", credential: "Y3JlZA" }]));
      let conditionalStarts = 0;
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.endsWith("/auth/guest")) return Promise.resolve(Response.json({ token: "tok-g", user: { id: "g1", handle: "fox-01", guest: true } }));
        if (u.endsWith("/auth/login/start")) return Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }));
        return prevFetch(url, init);
      };
      await withEnv({
        top: {},
        immediateGet: false,
        get: (opts) => {
          if (opts.mediation === "conditional") {
            conditionalStarts++;
            if (conditionalStarts === 1) return Promise.reject(Object.assign(new Error("blocked"), { name: "NotAllowedError" }));
            return new Promise((_resolve, reject) => {
              opts.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
            });
          }
          return Promise.reject(new Error("transient error"));
        },
      }, async () => {
        globalThis.PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(true);
        const { dropAhead } = await import("./signin.js");
        dropAhead();
        const { createShell } = await import("./shell.js");
        await createShell({ config: "./shell.yaml", mount });
        await settle(60);
        doc.querySelector("nav .shell-signin").dispatchEvent(new Event("click", { bubbles: true }));
        await settle(60);
        doc.querySelector("nav .shell-passkey").dispatchEvent(new Event("click", { bubbles: true }));
        await settle(80);
        const formErr = doc.querySelector("nav .shell-passkey-form .shell-auth-error");
        assert(!formErr.hidden && formErr.textContent.includes(FRAMED_MSG), "initial blocked autofill shows form error");
        doc.querySelector("nav .shell-face-pick").dispatchEvent(new Event("click", { bubbles: true }));
        await settle(100);
        assert(formErr.hidden && formErr.textContent === "", "selecting a face clears the earlier form error");
        assert(doc.querySelectorAll("nav .shell-auth-open-tab").length === 0, "no duplicate framed link remains");
        assert(conditionalStarts === 2, `unknown policy resumes autofill after non-framed face failure, got ${conditionalStarts}`);
      });
    }

    // 8. In openAccounts, denied get() never overwrites registration errors, and submitting the form clears face feedback.
    {
      const { document: doc, Event, mount } = boot({ config: GUEST_YAML });
      const assert = check(mount);
      localStorage.setItem("pronto-device-accounts", JSON.stringify([{ id: "u1", handle: "Ada-1234", credential: "Y3JlZA" }]));
      let conditionalStarts = 0;
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.endsWith("/auth/guest")) return Promise.resolve(Response.json({ token: "tok-g", user: { id: "g1", handle: "fox-01", guest: true } }));
        if (u.endsWith("/auth/login/start")) return Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }));
        if (u.endsWith("/auth/register/start")) return Promise.resolve(Response.json({ error: "name taken" }, { status: 409 }));
        return prevFetch(url, init);
      };
      await withEnv({
        top: {},
        permissionsPolicy: {
          features: () => ["publickey-credentials-get", "publickey-credentials-create"],
          allowsFeature: (f) => f === "publickey-credentials-create",
        },
        immediateGet: false,
        get: (opts) => {
          if (opts.mediation === "conditional") conditionalStarts++;
          return Promise.reject(Object.assign(new Error("blocked"), { name: "NotAllowedError" }));
        },
      }, async () => {
        globalThis.PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(true);
        const { dropAhead } = await import("./signin.js");
        dropAhead();
        const { createShell } = await import("./shell.js");
        await createShell({ config: "./shell.yaml", mount });
        await settle(60);
        doc.querySelector("nav .shell-signin").dispatchEvent(new Event("click", { bubbles: true }));
        await settle(60);
        doc.querySelector("nav .shell-passkey").dispatchEvent(new Event("click", { bubbles: true }));
        await settle(80);
        assert(conditionalStarts === 0, `denied get must not start conditional autofill, got ${conditionalStarts}`);
        const initialErr = doc.querySelector("nav .shell-passkey-form .shell-auth-error");
        assert(!initialErr.hidden && initialErr.textContent.includes(FRAMED_MSG), "opening panel with frame-denied get shows framed guidance");
        assertOpenTabLink(assert, initialErr);

        // Blocked face click renders [data-auth-feedback], then form submit clears it and keeps name_taken.
        doc.querySelector("nav .shell-face-pick").dispatchEvent(new Event("click", { bubbles: true }));
        await settle(80);
        assert(doc.querySelectorAll("nav .shell-accounts > [data-auth-feedback]").length === 1, "face click shows framed feedback");
        const form = doc.querySelector("nav .shell-passkey-form");
        form.querySelector("input").value = "Ada";
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        await settle(80);
        assert(doc.querySelectorAll("nav .shell-accounts > [data-auth-feedback]").length === 0, "form submit clears prior face feedback");
        const err = form.querySelector(".shell-auth-error");
        assert(!err.hidden && err.textContent === "Another account here has that name", `expected name taken error, got ${err.textContent}`);
        assert(conditionalStarts === 0, `denied get must not overwrite registration error, got ${conditionalStarts}`);
      });
    }

    // 9. In an embedded browser without policy introspection, background autofill rejection
    //    must not overwrite an explicit registration error (e.g. name taken).
    {
      const { document: doc, Event, mount } = boot({ config: GUEST_YAML });
      const assert = check(mount);
      let conditionalStarts = 0;
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.endsWith("/auth/guest")) return Promise.resolve(Response.json({ token: "tok-g", user: { id: "g1", handle: "fox-01", guest: true } }));
        if (u.endsWith("/auth/login/start")) return Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }));
        if (u.endsWith("/auth/register/start")) return Promise.resolve(Response.json({ error: "name taken" }, { status: 409 }));
        return prevFetch(url, init);
      };
      await withEnv({
        top: {},
        immediateGet: false,
        get: (opts) => {
          if (opts.mediation === "conditional") {
            conditionalStarts++;
            if (conditionalStarts === 1) {
              return new Promise((_resolve, reject) => {
                opts.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
              });
            }
          }
          return Promise.reject(Object.assign(new Error("blocked"), { name: "NotAllowedError" }));
        },
      }, async () => {
        globalThis.PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(true);
        const { dropAhead } = await import("./signin.js");
        dropAhead();
        const { createShell } = await import("./shell.js");
        await createShell({ config: "./shell.yaml", mount });
        await settle(60);
        doc.querySelector("nav .shell-signin").dispatchEvent(new Event("click", { bubbles: true }));
        await settle(60);
        doc.querySelector("nav .shell-passkey").dispatchEvent(new Event("click", { bubbles: true }));
        await settle(80);
        const form = doc.querySelector("nav .shell-passkey-form");
        form.querySelector("input").value = "Ada";
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        await settle(100);
        const err = form.querySelector(".shell-auth-error");
        assert(conditionalStarts === 2, `unknown policy still resumes autofill, got ${conditionalStarts}`);
        assert(!err.hidden && err.textContent === "Another account here has that name", `background framed error must not overwrite name taken, got ${err.textContent}`);
        assert(!form.querySelector(".shell-auth-open-tab"), "no new-tab link overwriting name taken error");
      });
    }

    // 10. Same-origin iframe without policy API preserves immediate empty->nameForm,
    //     and background autofill server errors never overwrite an explicit framed error.
    {
      const { mount, Event } = boot({ config: CONFIG_YAML });
      const assert = check(mount);
      const origParent = Object.getOwnPropertyDescriptor(globalThis, "parent");
      const origOrigin = globalThis.location.origin;
      const sameOriginParent = { location: { origin: "http://localhost:8080" } };
      Object.defineProperty(globalThis, "location", {
        value: { ...globalThis.location, origin: "http://localhost:8080" },
        configurable: true,
      });
      Object.defineProperty(globalThis, "parent", { value: sameOriginParent, configurable: true });
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) =>
        String(url).endsWith("/auth/login/start")
          ? Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }))
          : prevFetch(url, init);
      try {
        await withEnv({
          top: sameOriginParent,
          immediateGet: true,
          get: async () => {
            throw Object.assign(new Error("nothing saved"), { name: "NotAllowedError" });
          },
        }, async () => {
          const { dropAhead } = await import("./signin.js");
          dropAhead();
          const { createShell } = await import("./shell.js");
          createShell({ config: "./shell.yaml", mount });
          await settle(120);
          mount.querySelector(".shell-login form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
          await settle(80);
          assert(mount.querySelector(".login-error").hasAttribute("hidden"), "same-origin frame without policy API does not show framed error");
          assert(mount.querySelector(".shell-login .shell-name-form"), "same-origin frame without policy API opens nameForm");
        });
      } finally {
        if (origParent) Object.defineProperty(globalThis, "parent", origParent);
        else delete globalThis.parent;
        if (origOrigin === undefined) {
          Object.defineProperty(globalThis, "location", {
            value: { ...globalThis.location, origin: undefined },
            configurable: true,
          });
        }
      }
    }
    {
      const { document: doc, Event, mount } = boot({ config: GUEST_YAML });
      const assert = check(mount);
      let conditionalStarts = 0;
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        const u = String(url);
        if (u.endsWith("/auth/guest")) return Promise.resolve(Response.json({ token: "tok-g", user: { id: "g1", handle: "fox-01", guest: true } }));
        if (u.endsWith("/auth/login/start")) return Promise.resolve(Response.json({ state: "st", rpId: "localhost", challenge: "Y2hhbA" }));
        if (u.endsWith("/auth/register/start")) {
          return Promise.resolve(Response.json({
            state: "st-reg", rp: { id: "localhost", name: "localhost" }, challenge: "Y2hhbA", user: { id: "dTE", name: "x", displayName: "x" },
          }));
        }
        return prevFetch(url, init);
      };
      await withEnv({
        top: {},
        permissionsPolicy: {
          features: () => ["publickey-credentials-get", "publickey-credentials-create"],
          allowsFeature: (f) => f === "publickey-credentials-get",
        },
        immediateGet: false,
        get: (opts) => {
          if (opts.mediation === "conditional") {
            conditionalStarts++;
            if (conditionalStarts === 2) return Promise.reject(new Error("autofill network boom"));
            return new Promise((_resolve, reject) => {
              opts.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
            });
          }
          return Promise.reject(new Error("unexpected"));
        },
        create: async () => {
          throw Object.assign(new Error("blocked"), { name: "NotAllowedError" });
        },
      }, async () => {
        globalThis.PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(true);
        const { dropAhead } = await import("./signin.js");
        dropAhead();
        const { createShell } = await import("./shell.js");
        await createShell({ config: "./shell.yaml", mount });
        await settle(60);
        doc.querySelector("nav .shell-signin").dispatchEvent(new Event("click", { bubbles: true }));
        await settle(60);
        doc.querySelector("nav .shell-passkey").dispatchEvent(new Event("click", { bubbles: true }));
        await settle(80);
        const form = doc.querySelector("nav .shell-passkey-form");
        form.querySelector("input").value = "Ada";
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        await settle(100);
        const err = form.querySelector(".shell-auth-error");
        assert(conditionalStarts === 2, `autofill resumed, got ${conditionalStarts}`);
        assert(!err.hidden && err.textContent.includes(FRAMED_MSG), "background autofill failure must not overwrite framed error");
        assertOpenTabLink(assert, err);
      });
    }
  },
});
