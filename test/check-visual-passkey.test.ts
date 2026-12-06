import { verifyRegistrationResponse } from "@simplewebauthn/server"
import { describe, expect, it } from "@test/harness"
import { type Connect, passkeySession, postAs } from "../check-visual.ts"

// An app that refuses guests is linted as a member, so the battery runs the
// registration a browser would. The stand-in auth service below judges it with
// the library a real one uses, and notes the Host each request named.
type Seen = { path: string; host: string | null; length: number }
async function withAuth(rpId: string, run: (port: number, seen: Seen[]) => Promise<void>, refuse = false) {
  const seen: Seen[] = []
  const challenge = btoa("a challenge of the service").replace(/=+$/, "")
  const server = Deno.serve({ hostname: "127.0.0.1", port: 0, onListen: () => {} }, async (req) => {
    const path = new URL(req.url).pathname
    const text = await req.text()
    seen.push({ path, host: req.headers.get("host"), length: text.length })
    if (path === "/auth/register/start") return Response.json({ state: "s1", challenge, rp: { id: rpId } })
    if (refuse) return new Response("not from this page", { status: 403 })
    const { state, response } = JSON.parse(text)
    const { verified } = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: `http://${rpId}:${server.addr.port}`,
      expectedRPID: rpId,
      requireUserVerification: false,
    })
    return verified && state === "s1" ? Response.json({ token: "t", user: { id: "u1", handle: "member" } }) : new Response("unverified", { status: 400 })
  })
  try {
    await run(server.addr.port, seen)
  } finally {
    await server.shutdown()
  }
}

// Plain TCP in place of TLS, taking at most `most` bytes of each write, as a
// socket with a full buffer does.
const plain = (most = Infinity): Connect => async (at) => {
  const conn = await Deno.connect(at)
  const write = conn.write.bind(conn)
  conn.write = (bytes) => write(bytes.subarray(0, most))
  return conn
}

describe("check-visual passkey session", () => {
  it("registers a passkey the service's library verifies, and answers the member's session", async () => {
    await withAuth("127.0.0.1", async (port, seen) => {
      const session = await passkeySession(`http://127.0.0.1:${port}`, () => Promise.reject(new Error("the RP's own host needs no other Host")))
      expect(session).toEqual({ token: "t", user: { id: "u1", handle: "member" } })
      expect(seen.map((s) => s.path)).toEqual(["/auth/register/start", "/auth/register/verify"])
    })
  })

  it("signs for the RP and names its host when the app is reached under another", async () => {
    await withAuth("localhost", async (port, seen) => {
      const session = await passkeySession(`http://127.0.0.1:${port}`, plain())
      expect(session.user.id).toBe("u1")
      expect(seen.map((s) => s.host)).toEqual([`127.0.0.1:${port}`, `localhost:${port}`])
    })
  })

  it("says which request the service refused, and why", async () => {
    await withAuth("localhost", async (port) => {
      await expect(passkeySession(`http://127.0.0.1:${port}`, plain())).rejects.toThrow("POST /auth/register/verify -> 403 not from this page")
    }, true)
  })

  it("sends the whole request when the socket takes it in pieces", async () => {
    await withAuth("localhost", async (port, seen) => {
      const body = { pad: "x".repeat(5000) }
      const r = await postAs(`http://127.0.0.1:${port}`, "localhost", "/auth/register/start", body, plain(700))
      expect(r.status).toBe(200)
      expect((await r.json()).state).toBe("s1")
      expect(seen).toEqual([{ path: "/auth/register/start", host: "localhost", length: JSON.stringify(body).length }])
    })
  })
})
