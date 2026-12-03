/// <reference lib="dom" />
import { describe, expect, it, withPage } from "./harness.ts"

describe("credential changes after step-up", () => {
  for (const cancel of [false, true]) {
    it(cancel ? "cancelling leaves the pending change unapplied" : "confirms the account and resumes the pending removal", () => withPage(async (page) => {
      let fresh = false
      let removed = false
      let attempts = 0
      const errors: string[] = []
      page.on("pageerror", (error) => errors.push(error.message))
      const user = { id: "operator", handle: "operator-1234" }
      const server = Deno.serve({ hostname: "127.0.0.1", port: 0, onListen: () => {} }, async (req) => {
        const path = new URL(req.url).pathname
        if (path === "/") return new Response(`<!doctype html><html><body><script type="module">
          import { renderSession } from '/interpreter/signin.js';
          navigator.credentials.get = async ({publicKey}) => {
            if (publicKey.userVerification !== 'required' || publicKey.allowCredentials.length !== 1) throw new Error('wrong ceremony');
            ${cancel ? "throw new DOMException('cancelled', 'NotAllowedError');" : ""}
            const buffer = new Uint8Array([1,2,3]).buffer;
            return {id:'Y3JlZA',rawId:buffer,type:'public-key',getClientExtensionResults:()=>({}),response:{clientDataJSON:buffer,authenticatorData:buffer,signature:buffer}};
          };
          window.upgraded = false;
          document.body.append(renderSession({user:${JSON.stringify(user)},token:'old'}, {auth:{service:'/auth'}}, {}, key=>key, null,
            session=>{if(session.user.id !== 'operator') throw new Error('account switched'); window.upgraded=true;}));
        </script></body></html>`, { headers: { "content-type": "text/html" } })
        if (path.startsWith("/interpreter/")) return new Response(await Deno.readTextFile(new URL(`..${path}`, import.meta.url)), { headers: { "content-type": "text/javascript" } })
        if (path === "/auth/ways") return Response.json({ recent: fresh, recovery: false, ways: [
          {kind:"passkey",id:"Y3JlZA",current:true},
          ...removed ? [] : [{kind:"provider",provider:"google",issuer:"https://accounts.google.com",sub:"operator",current:false}],
        ] })
        if (path === "/auth/ways/remove") {
          attempts++
          if (!fresh) return Response.json({error:"insufficient_user_authentication",max_age:600}, {status:401})
          removed = true
          return Response.json({removed:true})
        }
        if (path === "/auth/step-up/start") return Response.json({state:"bound",challenge:"Y2hhbGxlbmdl",userVerification:"required",allowCredentials:[{type:"public-key",id:"Y3JlZA"}]})
        if (path === "/auth/step-up/verify") { fresh = true; return Response.json({token:"fresh",user}) }
        return new Response("not found", {status:404})
      })
      try {
        await page.goto(`http://127.0.0.1:${server.addr.port}`)
        await page.locator(".shell-person").click()
        await page.locator(".shell-account-security").click()
        await page.locator(".shell-way-remove").click()
        if (cancel) {
          await page.waitForFunction(() => !document.querySelector(".shell-ways")?.hasAttribute("aria-busy"))
          expect(removed).toBe(false)
          expect(await page.locator(".shell-way").count()).toBe(2)
          expect(attempts).toBe(1)
        } else {
          await page.waitForFunction(() => document.querySelectorAll(".shell-way").length === 1)
          expect(removed).toBe(true)
          expect(attempts).toBe(2)
          expect(await page.evaluate(() => (window as unknown as {upgraded:boolean}).upgraded)).toBe(true)
        }
        expect(errors).toEqual([])
      } finally {
        await server.shutdown()
      }
    }))
  }
})
