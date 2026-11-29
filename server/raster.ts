/// <reference lib="dom" />
// The raster terminal: one seat's projection drawn in Chromium as a frame —
// an image, its text and the controls drawn on it.
//
//   PORT=8091 deno run --frozen --cached-only --config server/deno.json \
//     --allow-net --allow-env --allow-read --allow-write --allow-run --allow-sys server/raster.ts
//
// POST /raster {html, viewport: {width, height, scale}, selector} answers
// {png, description, controls}: the PNG (base64) and innerText of the one
// element `selector` names, and every enabled, visible `button[data-event]`
// in the document as {id, label, event, payload, primary}. Which of them a
// seat may use is the caller's join with its projection: raster knows no
// machine.
//
// The document reaches nothing. Every request it makes but a data: URL is
// aborted, its scripts do not run, and Chromium's own connections (prefetch,
// preconnect) go to a proxy that refuses them, so a caller inlines its fonts
// and images and a frame cannot carry one seat's projection anywhere. Raster
// reads no row and writes none: it is level 0, and holds nothing between
// requests, each of which gets a context of its own.

import { type Browser, type BrowserContext, chromium } from "playwright";

export type Viewport = { width: number; height: number; scale: number };
export type Control = { id: string; label: string; event: string; payload: Record<string, unknown>; primary: boolean };
export type Frame = { png: string; description: string; controls: Control[] };
export type Limits = { bodyBytes: number; timeoutMs: number; pages: number };

export const LIMITS: Limits = { bodyBytes: 4 << 20, timeoutMs: 15_000, pages: 4 };

/** Chromium as raster runs it: its own connections refused by a proxy that
 * does not listen, loopback included. */
export const launch = () => chromium.launch({
  headless: true,
  args: ["--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=<-loopback>"],
});

export class Refused extends Error {
  constructor(readonly status: 400 | 413 | 422, message: string) {
    super(message);
  }
}
class Late extends Error {}

const text = (status: number, body: string) => new Response(`${body}\n`, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

export async function bounded(req: Request, max: number): Promise<string> {
  if (Number(req.headers.get("content-length") ?? 0) > max) throw new Refused(413, `body over ${max} bytes`);
  if (!req.body) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of req.body) {
    size += chunk.byteLength;
    if (size > max) throw new Refused(413, `body over ${max} bytes`);
    chunks.push(chunk);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(all);
}

type Ask = { html: string; viewport: Viewport; selector: string };

export function asked(body: string): Ask {
  let input: unknown;
  try {
    input = JSON.parse(body);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    throw new Refused(400, "body is not JSON");
  }
  const { html, viewport, selector } = (input ?? {}) as Record<string, unknown>;
  if (typeof html !== "string" || html === "") throw new Refused(400, "html names no document");
  if (typeof selector !== "string" || selector === "" || selector.length > 256) throw new Refused(400, "selector names no element");
  const { width, height, scale } = (viewport ?? {}) as Record<string, unknown>;
  const side = (n: unknown) => Number.isInteger(n) && (n as number) > 0 && (n as number) <= 4096;
  if (!side(width) || !side(height)) throw new Refused(400, "viewport width and height are whole pixels up to 4096");
  if (typeof scale !== "number" || !Number.isFinite(scale) || !(scale > 0 && scale <= 4)) {
    throw new Refused(400, "viewport scale is a device pixel ratio up to 4");
  }
  const w = width as number;
  const h = height as number;
  if (w * scale > 4096 || h * scale > 4096 || w * h * scale * scale > 8_388_608) {
    throw new Refused(400, "rendered viewport pixels exceed 4096x4096 or 8M total pixels");
  }
  return { html, viewport: { width: w, height: h, scale }, selector };
}

function payloadOf(id: string, raw: string | null): Record<string, unknown> {
  if (raw === null) return {};
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    throw new Refused(400, `control ${id} carries a data-payload that is not JSON`);
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) throw new Refused(400, `control ${id} carries a data-payload that is not an object`);
  return payload as Record<string, unknown>;
}

const contextOf = (browser: Browser, viewport: Viewport) => browser.newContext({
  viewport: { width: viewport.width, height: viewport.height },
  deviceScaleFactor: viewport.scale,
  javaScriptEnabled: false,
  serviceWorkers: "block",
});

async function draw(context: BrowserContext, ask: Ask): Promise<Frame> {
  await context.route("**/*", (route) => route.request().url().startsWith("data:") ? route.continue() : route.abort("blockedbyclient"));
  await context.routeWebSocket(/.*/, (ws) => ws.close());
  const page = await context.newPage();
  await page.setContent(ask.html, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const drawn = await page.locator("button[data-event]").evaluateAll((nodes) =>
    nodes
      .filter((node) => {
        const style = getComputedStyle(node);
        return !node.matches(":disabled") && style.visibility !== "hidden" && style.display !== "none" && node.getClientRects().length > 0;
      })
      .map((node) => {
        const button = node as HTMLButtonElement;
        return {
          id: button.id,
          label: button.getAttribute("aria-label") ?? button.textContent!.trim(),
          event: button.dataset.event!,
          payload: button.getAttribute("data-payload"),
          primary: button.dataset.primary === "true",
        };
      })
  );
  const seen = new Set<string>();
  const controls = drawn.map(({ payload, ...control }) => {
    if (control.id === "") throw new Refused(422, `a ${control.event} control carries no id`);
    if (seen.has(control.id)) throw new Refused(422, `control id ${control.id} is drawn twice`);
    seen.add(control.id);
    return { ...control, payload: payloadOf(control.id, payload) };
  });
  const frame = page.locator(ask.selector);
  const found = await frame.count();
  if (found !== 1) throw new Refused(422, `selector matches ${found} elements, not one`);
  const description = await frame.innerText();
  const png = await frame.screenshot({ type: "png" });
  return { png: png.toString("base64"), description, controls };
}

/** The raster handler over one browser, which the caller owns. At most
 * `pages` frames are drawn at once; the rest wait their turn inside their own
 * time bound. */
export function createRaster(browser: Browser, limits: Limits = LIMITS) {
  let free = limits.pages;
  const waiting: (() => void)[] = [];
  const take = () => free > 0 ? (free--, Promise.resolve()) : new Promise<void>((resolve) => waiting.push(resolve));
  const give = () => {
    const next = waiting.shift();
    if (next) next();
    else free++;
  };

  async function raster(ask: Ask): Promise<Frame> {
    // A frame past its bound has its context closed under it, which ends
    // whatever step it was on.
    let expired = false;
    let context: BrowserContext | undefined;
    const work = (async () => {
      await take();
      try {
        if (expired) throw new Late();
        context = await contextOf(browser, ask.viewport);
        if (expired) throw new Late();
        return await draw(context, ask);
      } finally {
        await context?.close();
        give();
      }
    })();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) =>
      timer = setTimeout(() => {
        expired = true;
        context?.close();
        reject(new Late());
      }, limits.timeoutMs)
    );
    try {
      // The losing side of the race settles into the race's own handlers.
      return await Promise.race([work, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  return async function handle(req: Request): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (pathname === "/health" && req.method === "GET") return text(200, "ok");
    if (pathname !== "/raster") return text(404, "not found");
    if (req.method !== "POST") return text(405, "POST a frame to draw");
    try {
      return Response.json(await raster(asked(await bounded(req, limits.bodyBytes))), { headers: { "cache-control": "no-store" } });
    } catch (err) {
      if (err instanceof Refused) return text(err.status, err.message);
      if (err instanceof Late) {
        console.error(`raster: a frame took longer than ${limits.timeoutMs} ms`);
        return text(504, `frame not drawn within ${limits.timeoutMs} ms`);
      }
      throw err;
    }
  };
}

if (import.meta.main) {
  const port = Number(Deno.env.get("PORT"));
  if (!Number.isInteger(port) || port <= 0) throw new Error(`PORT is ${Deno.env.get("PORT")}: raster listens where it is told`);
  const browser = await launch();
  // A raster without its browser draws nothing: it exits so whatever runs it
  // starts it again.
  browser.on("disconnected", () => {
    console.error("raster: Chromium exited");
    Deno.exit(1);
  });
  const handle = createRaster(browser);
  Deno.serve({
    port,
    hostname: "0.0.0.0",
    onListen: () => console.error(`raster: listening on ${port}`),
    onError(err) {
      console.error(err);
      Deno.exit(1);
    },
  }, handle);
}
