import { describe, expect, it } from "@test/harness";
import { withStepUp } from "../interpreter/signin.js";

const refused = () => Object.assign(new Error("step up"), { status: 401, body: { error: "insufficient_user_authentication" } });

describe("credential step-up", () => {
  it("retries the refused operation only after adopting the verified session", async () => {
    const fetcher = globalThis.fetch;
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    const visited: string[] = [];
    const credential = "Y3JlZA";
    const challenge = "Y2hhbGxlbmdl";
    const buffer = new Uint8Array([1, 2, 3]).buffer;
    const session = { token: "proof", user: { id: "same-account", handle: "person" } };
    // No passkey metadata: this fixture exercises assertion and resumption,
    // not the device's remembered-account list.
    globalThis.fetch = (async (url: string | URL | Request) => {
      visited.push(String(url));
      return Response.json(String(url).endsWith("/start")
        ? { state: "bound-state", challenge, rpId: "app.test", userVerification: "required", allowCredentials: [{ type: "public-key", id: credential }] }
        : session);
    }) as typeof fetch;
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { credentials: { get: ({ publicKey }: { publicKey: PublicKeyCredentialRequestOptions }) => {
      expect(publicKey.userVerification).toBe("required");
      expect(publicKey.allowCredentials?.length).toBe(1);
      return Promise.resolve({ id: credential, rawId: buffer, type: "public-key", getClientExtensionResults: () => ({}), response: { clientDataJSON: buffer, authenticatorData: buffer, signature: buffer } });
    } } } });
    try {
      let attempts = 0;
      let adopted = false;
      const result = await withStepUp("/auth", () => {
        if (++attempts === 1) throw refused();
        expect(adopted).toBe(true);
        return "changed";
      }, (next: unknown) => {
        expect(next).toEqual(session);
        adopted = true;
      });
      expect(result).toBe("changed");
      expect(attempts).toBe(2);
      expect(visited).toEqual(["/auth/step-up/start", "/auth/step-up/verify"]);
    } finally {
      globalThis.fetch = fetcher;
      if (descriptor) Object.defineProperty(globalThis, "navigator", descriptor);
      else Reflect.deleteProperty(globalThis, "navigator");
    }
  });

  it("does not retry errors that could follow a committed operation", async () => {
    for (const error of [new Error("connection lost"), Object.assign(new Error("unauthorized"), { status: 401, body: { error: "not signed in" } })]) {
      let calls = 0;
      await expect(withStepUp("/auth", () => { calls++; throw error; }, () => { throw new Error("unexpected step-up"); })).rejects.toThrow(error.message);
      expect(calls).toBe(1);
    }
  });
});
