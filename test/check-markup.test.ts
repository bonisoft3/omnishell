// The markup check's own claims, run by the test verb rather than by hand:
// check-markup.ts is a checker, not a suite, so its cases reach CI only
// through this file.
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { screenFindings, selfTest } from "../check-markup.ts";

Deno.test({
  name: "check-markup self-test",
  async fn() {
    const { failures } = await selfTest();
    if (failures.length > 0) throw new Error(failures.join("\n"));
  },
});

Deno.test("check-markup distinguishes aggregate result cardinality from grouped input rows", () => {
  const schema = { stat: { durability: "server", fields: [
    { name: "id", type: "uuid", pk: true },
    { name: "team_id", type: "uuid" },
    { name: "minutes", type: "int32" },
  ] } };
  const findings = (select: string) => screenFindings("totals.html",
    `<div data-live="stat" data-select="${select}" data-filter="team_id=eq.{param.team}&amp;limit=1"><span data-text="{total}"></span></div>`,
    schema, new Set(), []);
  assertEquals(findings("total:minutes.sum()"), []);
  const grouped = findings("team_id,total:minutes.sum()");
  assertEquals(grouped.length, 1);
  assertStringIncludes(grouped[0].message, "may bind more than one row");
});

Deno.test("markup refuses executable content after parsing attributes and nested templates", () => {
  for (const html of [
    '<script src="/code.js"></script>', '<svg><script>run()</script></svg>',
    '<img ONERROR=run()>', '<template><button onclick="run()">run</button></template>',
    '<a href="java&#x73;cript:run()">run</a>', '<a href="java&#10;script:run()">run</a>',
    '<iframe srcdoc="&lt;script>run()&lt;/script>"></iframe>', '<object data="/code"></object>',
  ]) {
    const findings = screenFindings("code.html", html, {}, new Set(), []);
    assertEquals(findings.some((f) => f.message.startsWith("markup refused:")), true, html);
  }
  assertEquals(screenFindings("prose.html", '<p>&lt;script&gt; is text</p><!-- <script>run()</script> --><span data-on-click="save">Save</span>', {}, new Set(["save"]), []), []);
});

Deno.test("markup host-DOM ownership requires manifest declaration and selection on every screen route", async () => {
  const { checkApp } = await import("../check-markup.ts");
  const directory = await Deno.makeTempDir();
  const app = new URL(`file://${directory}/`);
  try {
    await Deno.mkdir(new URL("shell/screens/", app), { recursive: true });
    await Deno.writeTextFile(new URL("shell/screens/print.html", app), '<button data-host-dom="checkout">Pay</button>');
    await Deno.mkdir(new URL("shell/hatches/native/", app), { recursive: true });
    await Deno.writeTextFile(new URL("shell/hatches/native/ownership.json", app), JSON.stringify({
      print: { checkout: {} }, other: { foreign: {} },
    }));
    const native = { native_components: { src: "shell/hatches/native/components.js", note: "Controls" } };
    for (const [hostDom, routes, accepted] of [
      [native, [{ screen: "print", path: "/", hatches: ["native_components"] }], true],
      [native, [{ screen: "print", path: "/", hatches: ["native_components"] }, { screen: "print", path: "/other" }], false],
      [{ checkout: { src: "shell/hatches/checkout.js", note: "Payment controls" } }, [{ path: "/print", screen: "print", hatches: ["checkout"] }], true],
      [{}, [{ path: "/print", screen: "print", hatches: ["checkout"] }], false],
      [{ checkout: {} }, [{ path: "/print", screen: "print" }], false],
      [{ checkout: {} }, [{ path: "/print", screen: "print", hatches: ["checkout"] }, { path: "/other", screen: "print" }], false],
    ] as const) {
      await Deno.writeTextFile(new URL("shell/shell.json", app), JSON.stringify({ schema: {}, hostDom, routes: routes.map(route => ({ ...route, files: { html: "shell/screens/print.html" } })) }));
      const result = await checkApp(app);
      assertEquals(result.checked, 1);
      assertEquals(result.findings.length === 0, accepted, JSON.stringify(result.findings));
    }
  } finally {
    await Deno.remove(directory, { recursive: true });
  }
});

Deno.test("markup accepts the exact server hatch URL while shell routes still require data-route", async () => {
  const { checkApp } = await import("../check-markup.ts");
  const directory = await Deno.makeTempDir();
  const app = new URL(`file://${directory}/`);
  const screen = "shell/screens/chat.html";
  try {
    await Deno.mkdir(new URL("shell/screens/", app), { recursive: true });
    await Deno.writeTextFile(new URL("shell/shell.json", app), JSON.stringify({ schema: {}, routes: [{ path: "/chat", screen: "chat", files: { html: screen } }] }));
    const paths = ["/browser", "/browser/extra", "/browser?job=x", "/unknown", "/chat"];
    await Deno.writeTextFile(new URL(screen, app), paths.map(path => `<a href="${path}">Open</a>`).join(""));
    assertEquals((await checkApp(app)).findings.length, 5);
    await Deno.mkdir(new URL(".pronto/", app));
    await Deno.writeTextFile(new URL(".pronto/edge-hatches.json", app), JSON.stringify(["/browser", "/chat"].map(route => ({ edge: { route } }))));
    const { findings } = await checkApp(app);
    assertEquals(findings.length, 4);
    for (const [i, path] of paths.slice(1).entries()) assertStringIncludes(findings[i].message, `href="${path}"`);
  } finally {
    await Deno.remove(directory, { recursive: true });
  }
});

Deno.test("a secret field's control is a password, which the browser keeps no draft of", () => {
  const schema = { payment: { durability: "server", fields: [
    { name: "id", type: "uuid", pk: true },
    { name: "status", type: "string" },
    { name: "pin", type: "string", secret: true },
  ] } };
  const form = (control: string) => screenFindings("pay.html",
    `<form data-entity="payment" data-action="update"><input type="hidden" name="status" value="paying">${control}<button type="submit">Pay</button></form>`,
    schema, new Set(), []).map((f) => f.message);
  assertEquals(form(`<input type="password" name="pin" autocomplete="off">`), []);
  for (const control of [`<input name="pin">`, `<input type="text" name="pin">`, `<input type="number" name="pin">`, `<textarea name="pin"></textarea>`]) {
    const found = form(control);
    assertEquals(found.length, 1, control);
    assertStringIncludes(found[0], `"pin" is a secret field, so its control is <input type="password">`);
  }
});

// Asked for a pressed button per difficulty, an agent wrote the comparison: PLACEHOLDER does not match it, so
// the binder left `{mines == 10}` in aria-pressed as written, and nothing said so.
Deno.test("a comparison in braces is refused, naming the projection that answers it", () => {
  const schema = { game: { durability: "tab", fields: [{ name: "id", type: "string", pk: true }, { name: "mines", type: "int32" }] } };
  const found = (attr: string) => screenFindings("game.html",
    `<div data-live="game" data-filter="id=eq.game"><template data-item><button type="button" data-on-click="pick" ${attr}>Easy</button></template></div>`,
    schema, new Set(["pick"]), []).map((f) => `${f.severity}: ${f.message}`);
  for (const attr of [`aria-pressed="{mines == 10}"`, `aria-pressed='{ mines === "10" }'`, `data-easy="{mines!=10}"`]) {
    const [why, ...rest] = found(attr);
    assertEquals(rest, [], attr);
    assertStringIncludes(why, `error: `);
    assertStringIncludes(why, `data-project='{"<name>":{"eq":["mines","10"]}}'`);
  }
  assertEquals(found(`aria-pressed="{mines}"`), []);
  assertEquals(found(`data-machine='{"field":"mines","initial":"a","states":{"a":{}}}'`).filter((m) => m.includes("expression")), []);
});

Deno.test("native screen command needs an owned button and a matching machine event", () => {
  const machine = JSON.stringify({field:"phase", initial:"draft", states:{draft:{on:{"command-archive":"done"}}, done:{}}});
  const html = (source: string) => `<section class="screen"><dialog id="question"><button id="confirm" type="button" ${source}>Archive</button></dialog><div data-live="book" data-filter="id=eq.main" id="machine" data-machine='${machine}'></div></section>`;
  const schema = {book:{durability:"tab", fields:[{name:"id", type:"string", pk:true},{name:"phase", type:"string"}]}};
  const findings = (source: string, command: string) => screenFindings("book.html", html(source), schema, new Set(), [], {}, [], new Set(), {}, new Set(), [], [{[command]:{source:"confirm",target:"machine"}}]);
  assertEquals(findings('command="close" commandfor="question"', "archive"), []);
  assertEquals(findings('command="close" commandfor="another"', "archive").some(f => f.message.includes("distinct static source")), true);
  assertEquals(findings("", "other").some(f => f.message.includes("command-other")), true);
});

Deno.test("markup allows /blobs/ links only when blobs capability is enabled in shell.json", async () => {
  const { checkApp } = await import("../check-markup.ts");
  const directory = await Deno.makeTempDir();
  const app = new URL(`file://${directory}/`);
  const screen = "shell/screens/files.html";
  try {
    await Deno.mkdir(new URL("shell/screens/", app), { recursive: true });
    await Deno.writeTextFile(new URL(screen, app), '<a href="/blobs/mecha-objects/{key}" download>Download</a>');
    await Deno.writeTextFile(new URL("shell/shell.json", app), JSON.stringify({ blobs: false, schema: {}, routes: [{ path: "/files", screen: "files", files: { html: screen } }] }));
    assertEquals((await checkApp(app)).findings.length, 1);
    await Deno.writeTextFile(new URL("shell/shell.json", app), JSON.stringify({ blobs: true, schema: {}, routes: [{ path: "/files", screen: "files", files: { html: screen } }] }));
    assertEquals((await checkApp(app)).findings, []);
  } finally {
    await Deno.remove(directory, { recursive: true });
  }
});
