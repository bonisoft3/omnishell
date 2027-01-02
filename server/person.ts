// A signed-in reader's page (`ssr: "ppr"`): the frame the release made goes out
// at once, and the regions follow in the same response, drawn with the reader's
// own session and read as them through the door.
//
// Nothing here outlives its request. Every render has its own session, store and
// read capture, passed by argument; none is joined to another or kept.
//
// Whatever keeps the rows from coming, the frame's own text takes the place of
// what was not sent, and the app loads over it as over any frame.

import { withSignal } from "../interpreter/abort.js";
import { RenderCapacity, renderQueue } from "./render-queue.ts";

export type PersonSession = { token: string; user: { id: string; guest?: boolean } };
type Found = { route: { screen: string; path: string }; params: Record<string, unknown>; locale?: string; written?: string };
type Piece = { at: string; text: string };

/** Draws the page for `session`, answering the scripts that end it: the one that
 * ends the frame's loading, and the one that carries its reads. */
export type Draw = (render: {
  found: Found;
  url: URL;
  session: PersonSession;
  /** The person's reads, through the door. */
  request: (url: string, init?: RequestInit) => Promise<Response>;
  signal: AbortSignal;
  onChunk: (chunk: string) => void;
  onMark: (at: string) => void;
}) => Promise<string>;

/** Why a page went out without all its rows, in words that name no one: a
 * table, a status, a limit. Any other error is reported by its kind alone,
 * since a message can quote an address or a row. */
export class PersonFault extends Error {}

export type FirstRowsEvent = { screen: string; elapsedMs: number; sent: number; of: number; reason: string; at?: string[] };

/** An error as the log may have it: its kind and where it was thrown. */
export const unnamed = (error: unknown) => ({
  reason: (error as Error)?.name ?? "unknown",
  at: (error as Error)?.stack?.split("\n").filter((line) => /^\s+at /.test(line)).slice(0, 4).map((line) => line.trim()),
});

const SESSION = "__Host-mecha_session";
const HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "private, no-store",
  "Vary": "Cookie",
};
const GATE = /<style id="pronto-gate">[^<]*<\/style>/;
const witness = (html: string) => /content="([^"]*)"/.exec(/<meta [^>]*name="pronto-cas"[^>]*>/.exec(html)?.[0] ?? "")?.[1];

const sessionCookie = (req: Request) =>
  (req.headers.get("cookie") ?? "").split(";").map((c) => c.trim()).find((c) => c.startsWith(`${SESSION}=`));

export async function createPersonRenderer({ door, limitMs, queue, concurrency, draw, route, frames, pieces, admits, name, entry, report }: {
  door: string;
  /** From the request's arrival to the last of its rows. */
  limitMs: number;
  queue: number;
  concurrency: number;
  draw: Draw;
  route: (pathname: string, search: string) => Found | null;
  /** The release's document for each `<route's path> <locale>`. */
  frames: Map<string, string>;
  pieces: (html: string) => Promise<Piece[]>;
  admits: (session: PersonSession) => boolean;
  /** Names the account in the text of the region the page's rows start with. */
  name: (region: string, account: string) => string;
  /** The app's `auth.entry`: a function of its own, asked as the person, that
   * answers `admit` for whoever may see a screen. */
  entry?: { rpc: string; admit: string };
  report: (event: FirstRowsEvent) => void;
}): Promise<(req: Request) => Promise<Response>> {
  const schedule = renderQueue(queue, concurrency);
  const framed = new Map<string, { gated: string; cas: string; parts: Piece[] }>();
  for (const [key, html] of frames) {
    const cas = witness(html);
    if (cas === undefined || !GATE.test(html)) throw new Error(`the frame of ${key} is no gated document`);
    framed.set(key, { gated: html, cas, parts: await pieces(html.replace(GATE, "")) });
  }

  async function exchange(cookie: string, signal: AbortSignal): Promise<PersonSession> {
    const res = await fetch(`${door}/auth/session`, { method: "POST", headers: { cookie }, signal });
    if (!res.ok) {
      await res.body?.cancel();
      throw new PersonFault(`the session exchange answered ${res.status}`);
    }
    const session = await res.json() as PersonSession;
    if (!admits(session)) throw new PersonFault("the session is not one this app admits");
    return session;
  }

  /** Asks what the browser asks before it mounts a screen (`requiredSession`). */
  async function enter(session: PersonSession, signal: AbortSignal): Promise<void> {
    if (entry === undefined) return;
    const res = await fetch(`${door}/crud/rpc/${entry.rpc}`, {
      method: "POST", body: "{}", signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new PersonFault(`the entry check answered ${res.status}`);
    }
    if (await res.json() !== entry.admit) throw new PersonFault("the entry check does not admit this session");
  }

  /** Reads as `session`. A read that fails ends the whole render: a region
   * left to draw without it would say there is nothing where there is. */
  const reading = (session: PersonSession, stop: AbortController) => async (at: string, init?: RequestInit) => {
    const table = new URL(at).pathname.slice(new URL(`${door}/crud/`).pathname.length).split("/")[0];
    const failed = (how: string) => {
      const fault = new PersonFault(how);
      stop.abort(fault);
      return fault;
    };
    if ((init?.method ?? "GET") !== "GET") throw failed(`the screen writes ${table} as it draws`);
    const headers = new Headers(init?.headers);
    headers.set("Authorization", `Bearer ${session.token}`);
    let res;
    try {
      res = await fetch(at, { ...init, headers, signal: init?.signal ? AbortSignal.any([init.signal, stop.signal]) : stop.signal });
    } catch (error) {
      if (init?.signal?.aborted || stop.signal.aborted) throw error;
      throw failed(`reading ${table} found no answer`);
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw failed(`reading ${table} answered ${res.status}`);
    }
    let text;
    try {
      text = await res.text();
      JSON.parse(text);
    } catch (error) {
      if (init?.signal?.aborted || stop.signal.aborted) throw error;
      throw failed(`reading ${table} answered ${error instanceof SyntaxError ? "no JSON" : "in part"}`);
    }
    return new Response(text, { status: res.status, headers: res.headers });
  };

  return async (req) => {
    const url = new URL(req.url);
    const found = req.method === "GET" ? route(url.pathname, url.search) : null;
    if (found === null) return new Response("no such address\n", { status: 404 });
    const frame = framed.get(`${found.route.path} ${found.locale}`);
    if (frame === undefined) throw new Error(`no frame for ${found.route.screen} in ${found.locale}`);
    const cookie = sessionCookie(req);
    if (cookie === undefined) return new Response(frame.gated, { headers: HEADERS });

    const started = performance.now();
    let left = false;
    const stop = new AbortController();
    const expire = () => stop.abort(new PersonFault("the time limit passed"));
    const timer = setTimeout(expire, limitMs);
    // By the clock too: a busy thread runs the timer late.
    const withinLimit = () => {
      if (performance.now() - started >= limitMs) expire();
      stop.signal.throwIfAborted();
    };
    const encoder = new TextEncoder();
    const { parts } = frame;
    const body = new ReadableStream<Uint8Array>({
      async start(out) {
        const send = (text: string) => {
          if (text !== "") out.enqueue(encoder.encode(text));
        };
        send(parts[0].text);
        // Pieces sent, and the text of the one being drawn: a piece goes whole
        // or not at all, so the frame's can follow it.
        let sent = 1;
        let marks = 0;
        let drawing = "";
        // Pieces drawn while the entry check is still out.
        let held: string[] = [];
        let entered = false;
        const release = () => {
          for (const piece of held) {
            send(piece);
            sent++;
          }
          held = [];
        };
        let account = "";
        const onMark = (at: string) => {
          withinLimit();
          if (marks === 0 && witness(drawing) !== frame.cas) throw new PersonFault("the frame was made from another template");
          if (parts[marks + 1]?.at !== at) throw new PersonFault(`the page reaches ${at} where the frame does not`);
          if (marks > 0) {
            // With the first region, so a page cut short after it is named too.
            held.push(marks === 1 ? name(drawing, account) : drawing);
            if (entered) release();
          }
          marks++;
          drawing = "";
        };
        // One place in the queue holds the exchange, the entry check and the
        // drawing, so a page past a full queue asks nothing of anyone.
        const render = () => schedule(async () => {
          const session = await exchange(cookie, stop.signal);
          account = session.user.id;
          const drawn = draw({
            found, url, session, request: reading(session, stop), signal: stop.signal, onMark,
            onChunk: (chunk) => { drawing += chunk; },
          });
          const entering = enter(session, stop.signal).then(() => {
            withinLimit();
            entered = true;
            release();
          });
          try {
            const [carried] = await Promise.all([drawn, entering]);
            withinLimit();
            if (sent !== parts.length - 1) throw new PersonFault("the page ends before the frame does");
            send(carried + drawing);
          } catch (error) {
            // The place is given up once neither is still at work.
            stop.abort(error);
            await Promise.allSettled([drawn, entering]);
            throw error;
          }
        }, stop.signal, "interactive");
        try {
          await withSignal(render(), stop.signal);
        } catch (error) {
          if (left) return;
          // A late piece of a render still unwinding must not follow the frame's.
          stop.abort(error);
          report({
            screen: found.route.screen, elapsedMs: Math.round(performance.now() - started), sent: sent - 1, of: parts.length - 1,
            ...(error instanceof PersonFault ? { reason: error.message }
              : error instanceof RenderCapacity ? { reason: "too many pages waiting to be drawn" }
              : unnamed(error)),
          });
          send(parts.slice(sent).map((part) => part.text).join(""));
        } finally {
          clearTimeout(timer);
        }
        out.close();
      },
      cancel() {
        left = true;
        clearTimeout(timer);
        stop.abort(new DOMException("the reader left", "AbortError"));
      },
    });
    return new Response(body, { headers: HEADERS });
  };
}
