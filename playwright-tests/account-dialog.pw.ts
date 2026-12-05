/// <reference lib="dom" />
import { describe, expect, it, withPage } from "./harness.ts"

// The stylesheet pronto emits, held equal to emit.cue by plugins/pronto/login-design.test.ts.
const CSS: string = JSON.parse(await Deno.readTextFile(new URL("./fixtures/nav-postures.json", import.meta.url))).topbar

// Spanish labels are among the longest the catalogues carry.
const WORDS: Record<string, string> = {
  chrome_this_device: "Este dispositivo",
  chrome_way_manage: "Administrar",
  chrome_device: "Llave de acceso",
}

describe("the account dialog on a phone", () => {
  // At 320px a current brokered way's row held the way, its "This device"
  // pill and its Manage link on one line, so the pill and link ran past the
  // row's edge and the list's overflow clipped them; a long email did the same.
  it("keeps a current brokered way's pill, Manage and long email inside its row at 320px", () => withPage(async (page) => {
    const errors: string[] = []
    page.on("pageerror", (error) => errors.push(error.message))
    const server = Deno.serve({ hostname: "127.0.0.1", port: 0, onListen: () => {} }, async (req) => {
      const path = new URL(req.url).pathname
      if (path === "/") return new Response(`<!doctype html><html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${CSS}</style></head><body><script type="module">
        import { renderSession } from '/interpreter/signin.js';
        import { CHROME } from '/interpreter/chrome.js';
        const words = ${JSON.stringify(WORDS)};
        const nav = document.createElement('nav');
        document.body.prepend(nav);
        nav.append(renderSession({ user: { id: 'u1', handle: 'ana-1a2b' }, token: 't' }, { app: 't', auth: { service: '/auth' }, routes: [] }, {}, (k) => words[k] ?? CHROME[k], null, () => {}));
      </script></body></html>`, { headers: { "content-type": "text/html" } })
      if (path.startsWith("/interpreter/")) return new Response(await Deno.readTextFile(new URL(`..${path}`, import.meta.url)), { headers: { "content-type": "text/javascript" } })
      if (path === "/auth/ways") return Response.json({ recent: true, recovery: false, ways: [
        { kind: "provider", provider: "email", issuer: "https://id.test", sub: "s1", email: "ana.maria.de.los.angeles.fernandez@universidad-nacional.example", current: true, manageUrl: "/auth/oidc/email/manage" },
        { kind: "passkey", id: "Y3JlZA", current: false },
      ] })
      return new Response("not found", { status: 404 })
    })
    try {
      await page.goto(`http://127.0.0.1:${server.addr.port}`)
      await page.locator(".shell-person").click()
      await page.locator(".shell-account-security").click()
      await page.locator("dialog.shell-account-dialog .shell-way-manage").waitFor()
      const escaped = await page.evaluate(() =>
        [...document.querySelectorAll("dialog.shell-account-dialog .shell-way")].flatMap((row) => {
          const box = row.getBoundingClientRect()
          return [...row.querySelectorAll("*")]
            .filter((el) => {
              const r = el.getBoundingClientRect()
              return r.width > 0 && (r.left < box.left - 0.5 || r.right > box.right + 0.5)
            })
            .map((el) => el.getAttribute("class") || el.tagName)
        })
      )
      expect(escaped).toEqual([])
      expect(errors).toEqual([])
    } finally {
      await server.shutdown()
    }
  }, { viewport: { width: 320, height: 640 } }))
})
