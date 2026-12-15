import { verifyRegistrationResponse } from "@simplewebauthn/server"
import { describe, expect, it } from "@test/harness"
import { passkeySession } from "../check-visual.ts"

function registration(rpId: string, refuse = false) {
  const seen: { path: string; host: string; origin: string }[] = []
  const challenge = btoa("a challenge of the service").replace(/=+$/, "")
  const session = passkeySession("https://caddy:8443", {
    async post(url, { data, headers }) {
      const path = new URL(url).pathname
      seen.push({ path, host: headers.Host, origin: headers.Origin })
      const response = await handle(path, data)
      return {
        ok: () => response.ok,
        status: () => response.status,
        text: () => response.text(),
        json: () => response.json(),
      }
    },
  })

  async function handle(path: string, data: unknown) {
    if (path === "/auth/register/start") return Response.json({ state: "s1", challenge, rp: { id: rpId } })
    if (refuse) return new Response("not from this page", { status: 403 })
    const { state, response } = data as { state: string; response: Parameters<typeof verifyRegistrationResponse>[0]["response"] }
    const { verified } = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: `https://${rpId}:8443`,
      expectedRPID: rpId,
      requireUserVerification: false,
    })
    if (!verified || state !== "s1") return new Response("unverified", { status: 400 })
    return Response.json({ token: "t", user: { id: "u1", handle: "member" } })
  }
  return { seen, session }
}

describe("check-visual passkey session", () => {
  it("registers a passkey the auth service can verify", async () => {
    const { seen, session } = registration("caddy")
    expect(await session).toEqual({ token: "t", user: { id: "u1", handle: "member" } })
    expect(seen.map((request) => request.path)).toEqual(["/auth/register/start", "/auth/register/verify"])
  })

  it("uses the relying party's origin when the cluster has a different hostname", async () => {
    const { seen, session } = registration("localhost")
    expect((await session).user.id).toBe("u1")
    expect(seen[1]).toEqual({ path: "/auth/register/verify", host: "localhost:8443", origin: "https://localhost:8443" })
  })

  it("reports the refused ceremony step", async () => {
    await expect(registration("localhost", true).session).rejects.toThrow("POST /auth/register/verify -> 403 not from this page")
  })

  it("requires the auth service to identify the relying party", async () => {
    await expect(registration("").session).rejects.toThrow("returned no rp.id")
  })
})
