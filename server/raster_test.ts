import assert from "node:assert/strict";
import { asked, bounded, Refused } from "./raster.ts";

Deno.test("bounded resolves empty on null body instead of hanging", async () => {
  const empty = await bounded(new Request("http://raster.local/raster", { method: "POST" }), 1024);
  assert.equal(empty, "");
});

Deno.test("asked accepts bounded Truco viewports and refuses excessive pixel buffers", () => {
  const valid = asked(JSON.stringify({
    html: "<section id='screen'></section>",
    viewport: { width: 390, height: 330, scale: 2 },
    selector: "#screen",
  }));
  assert.deepEqual(valid.viewport, { width: 390, height: 330, scale: 2 });

  const atLimit = asked(JSON.stringify({
    html: "<section id='screen'></section>",
    viewport: { width: 2048, height: 1024, scale: 2 },
    selector: "#screen",
  }));
  assert.deepEqual(atLimit.viewport, { width: 2048, height: 1024, scale: 2 });

  for (const viewport of [
    { width: 4096, height: 4096, scale: 4 },
    { width: 2048, height: 2048, scale: 2 },
    { width: 1200, height: 1200, scale: 4 },
    { width: 800, height: 600, scale: Number.NaN },
  ]) {
    assert.throws(
      () => asked(JSON.stringify({ html: "<div/>", viewport, selector: "div" })),
      Refused,
    );
  }
});
