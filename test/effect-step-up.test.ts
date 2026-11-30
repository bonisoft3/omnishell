import { describe, expect, it } from "@test/harness";
import { http } from "../interpreter/data-sync.js";

const refusal = () => Response.json({ code: "PT401", message: "insufficient_user_authentication", details: JSON.stringify({ level: "strong", maxAge: "5m" }) }, { status: 401 });

describe("a transaction refused for step-up", () => {
  for (const outcome of ["verified", "cancelled", "switched", "still refused", "unavailable"] as const) {
    it(outcome, async () => {
      const real = globalThis.fetch;
      const before = localStorage.getItem("pronto-token");
      const session = (token: string, id = "operator") => localStorage.setItem("pronto-token", JSON.stringify({ token, user: { id } }));
      session("old");
      const sent: string[] = [];
      let prompts = 0;
      globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
        sent.push(new Headers(init.headers).get("Authorization")!);
        return sent.length === 1 || outcome === "still refused" ? refusal() : Response.json([]);
      }) as typeof fetch;
      try {
        const identity = async (policy: unknown) => {
          prompts++;
          expect(policy).toEqual({ level: "strong", maxAge: "5m" });
          if (outcome === "cancelled") throw new DOMException("cancelled", "NotAllowedError");
          session("fresh", outcome === "switched" ? "someone-else" : "operator");
        };
        const result = http("/crud/payment", { method: "PATCH", body: '{"status":"charging"}' }, undefined, outcome === "unavailable" ? undefined : identity);
        if (outcome === "verified") expect((await result).status).toBe(200);
        else await expect(result).rejects.toThrow();
        expect(prompts).toBe(outcome === "unavailable" ? 0 : 1);
        expect(sent).toEqual(outcome === "verified" || outcome === "still refused" ? ["Bearer old", "Bearer fresh"] : ["Bearer old"]);
        expect(localStorage.getItem("pronto-token")).not.toBe(null);
      } finally {
        globalThis.fetch = real;
        if (before === null) localStorage.removeItem("pronto-token");
        else localStorage.setItem("pronto-token", before);
      }
    });
  }
});
