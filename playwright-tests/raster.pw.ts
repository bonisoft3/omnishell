// The raster terminal held to its contract over a real Chromium: a frame is
// the PNG and text of one element plus the enabled, visible controls; what it
// cannot draw truthfully it refuses; and the document reaches no network.
import { createRaster, launch, LIMITS } from "../server/raster.ts"

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}

const page = (body: string) => `<html><body><section id="screen"><p>Mão 1. Sua vez.</p></section>${body}</body></html>`
const ask = (html: string, rest: Record<string, unknown> = {}) =>
  new Request("http://raster/raster", {
    method: "POST",
    body: JSON.stringify({ html, viewport: { width: 390, height: 330, scale: 2 }, selector: "#screen", ...rest }),
  })

Deno.test("raster draws one seat's frame and refuses what it cannot draw truthfully", async (t) => {
  const browser = await launch()
  try {
    const handle = createRaster(browser)

    await t.step("health answers", async () => {
      assert((await handle(new Request("http://raster/health"))).status === 200, "health is not ok")
    })

    await t.step("a frame is a PNG, its text and the enabled visible controls", async () => {
      const res = await handle(ask(page(`
        <button id="play-0" data-event="play" data-primary="true" data-payload='{"slot":0,"covered":false}'>1: 4♦</button>
        <button id="raise" data-event="raise" aria-label="Pedir truco">Truco!</button>
        <button id="off" data-event="resign" disabled>Abandonar</button>
        <fieldset disabled><button id="inside" data-event="fold">Correr</button></fieldset>
        <button id="hidden" data-event="accept" style="visibility:hidden">Aceitar</button>
        <button id="gone" data-event="accept" style="display:none">Aceitar</button>
        <button id="plain">Sem evento</button>`)))
      if (res.status !== 200) throw new Error(`status ${res.status}: ${await res.text()}`)
      const frame = await res.json()
      const png = Uint8Array.from(atob(frame.png), (c) => c.charCodeAt(0))
      assert(png[0] === 0x89 && String.fromCharCode(...png.slice(1, 4)) === "PNG", "not a PNG")
      // 2x the element's CSS width, which is the viewport's less the body's margin.
      const width = new DataView(png.buffer).getUint32(16)
      assert(width === (390 - 16) * 2, `PNG is ${width} px wide`)
      assert(frame.description === "Mão 1. Sua vez.", `description ${JSON.stringify(frame.description)}`)
      assert(JSON.stringify(frame.controls) === JSON.stringify([
        { id: "play-0", label: "1: 4♦", event: "play", primary: true, payload: { slot: 0, covered: false } },
        { id: "raise", label: "Pedir truco", event: "raise", primary: false, payload: {} },
      ]), `controls ${JSON.stringify(frame.controls)}`)
    })

    await t.step("a malformed payload is a 400, not a guess", async () => {
      for (const payload of [`{slot:0}`, `[0]`, `null`]) {
        const res = await handle(ask(page(`<button id="p" data-event="play" data-payload='${payload}'>x</button>`)))
        assert(res.status === 400, `payload ${payload} answered ${res.status}`)
        await res.body?.cancel()
      }
    })

    await t.step("two controls with one id, or one without, are a 422", async () => {
      for (const body of [`<button id="a" data-event="play">1</button><button id="a" data-event="raise">2</button>`, `<button data-event="play">1</button>`]) {
        const res = await handle(ask(page(body)))
        assert(res.status === 422, `answered ${res.status}`)
        await res.body?.cancel()
      }
    })

    await t.step("a selector naming no single element is a 422", async () => {
      const res = await handle(ask(page(""), { selector: "#nowhere" }))
      assert(res.status === 422, `answered ${res.status}`)
      await res.body?.cancel()
    })

    await t.step("malformed requests are a 400 and an oversized body a 413", async () => {
      for (const body of ["not json", JSON.stringify({ html: "<p>", viewport: { width: 0, height: 330, scale: 2 }, selector: "#screen" })]) {
        const res = await handle(new Request("http://raster/raster", { method: "POST", body }))
        assert(res.status === 400, `answered ${res.status}`)
        await res.body?.cancel()
      }
      const res = await handle(ask("x".repeat(LIMITS.bodyBytes)))
      assert(res.status === 413, `answered ${res.status}`)
      await res.body?.cancel()
    })

    await t.step("a frame past its time bound is a 504", async () => {
      const slow = createRaster(browser, { ...LIMITS, timeoutMs: 1 })
      const res = await slow(ask(page("")))
      assert(res.status === 504, `answered ${res.status}`)
      await res.body?.cancel()
    })

    await t.step("the document reaches no network, loopback included", async () => {
      let hits = 0
      const server = Deno.serve({ hostname: "127.0.0.1", port: 0, onListen: () => {} }, () => {
        hits++
        return new Response("body{background:red}", { headers: { "content-type": "text/css" } })
      })
      const at = `http://127.0.0.1:${server.addr.port}`
      try {
        const res = await handle(ask(`<html><head>
          <link rel="stylesheet" href="${at}/style.css"><link rel="preconnect" href="${at}"><link rel="prefetch" href="${at}/next">
          <style>@font-face{font-family:x;src:url(${at}/font.woff2)} p{font-family:x}</style>
          <script>fetch("${at}/script")</script></head>
          <body><section id="screen"><p>oi</p><img src="${at}/image.png"><iframe src="${at}/frame"></iframe></section></body></html>`))
        assert(res.status === 200, `answered ${res.status}`)
        await res.body?.cancel()
        // Anything Chromium sent on its own would have landed by now.
        await new Promise((resolve) => setTimeout(resolve, 500))
        assert(hits === 0, `the document reached the network ${hits} times`)
      } finally {
        await server.shutdown()
      }
    })
  } finally {
    await browser.close()
  }
})
