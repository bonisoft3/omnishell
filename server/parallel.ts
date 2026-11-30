import { createRenderServer } from "./render.ts";

let handle: ((req: Request) => Promise<Response> | Response) | undefined;
// The door can wait for this port, so module evaluation cannot wait for it.
void createRenderServer().then((ready) => { handle = ready; }).catch((error) => {
  // SES changes unhandled-rejection reporting; startup must fail the supervisor.
  console.error(error);
  Deno.exit(1);
});

export default {
  fetch(req: Request) {
    if (handle) return handle(req);
    const health = new URL(req.url).pathname === "/health";
    return new Response(health ? "syncing\n" : "starting\n", { status: 503, headers: { "Retry-After": "1" } });
  },
} satisfies Deno.ServeDefaultExport;
