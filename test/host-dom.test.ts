// A single-file page has no network to import a host-DOM hatch from, so it
// hands the terminal the modules it compiled in; given that map, a hatch it
// does not hold is refused rather than fetched.
import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { hostDomScreen } from "../interpreter/host-dom.js";

const route = { hatches: ["press"] };
const declarations = { press: { src: "shell/hatches/press.js", note: "prints" } };
const APP = "https://app.example/";

Deno.test("a compiled hatch is mounted from the page's own module, by its src", async () => {
  const mounted: string[] = [];
  const hostDomModules = { "shell/hatches/press.js": { default: () => (mounted.push("press"), () => mounted.push("stopped")) } };
  const screen = await hostDomScreen(route, APP, declarations, { hostDomModules });
  screen.start({} as HTMLElement, {});
  screen.stop();
  assertEquals(mounted, ["press", "stopped"]);
});

Deno.test("given compiled hatches, one the page does not hold is refused", async () => {
  await assertRejects(
    () => hostDomScreen(route, APP, declarations, { hostDomModules: {} }),
    Error,
    "host-DOM hatch shell/hatches/press.js is not compiled into this page",
  );
});

Deno.test("host callbacks compile before mount without ambient browser authority", async () => {
  let result;
  const screen = await hostDomScreen(route, APP, declarations, { hostDomModules: {
    "shell/hatches/press.js": {callbacks: {filter: "value => typeof document === 'undefined' && value === 'ok'"},
      default: (_screen, environment) => {result = environment.callbacks.filter("ok"); return () => {}; }},
  }});
  screen.start({} as HTMLElement, {});
  assertEquals(result, true);
  screen.stop();
});

Deno.test("invalid callback fails acquisition before any mount", async () => {
  let mounted = false;
  await assertRejects(() => hostDomScreen(route, APP, declarations, { hostDomModules: {
    "shell/hatches/press.js": {callbacks: {filter: "42"}, default: () => {mounted = true; return () => {}; }},
  }}), Error, "callback function");
  assertEquals(mounted, false);
});

Deno.test("a compiled registry mounts only the current screen and tears it down in reverse", async () => {
  const events: string[] = [];
  const control = (name: string) => ({
    module: { default: () => { events.push(name); return () => events.push("-" + name); } },
  });
  const src = "shell/hatches/native/_immutable-abc-components.js";
  const modules = { [src]: { nativeScreens: {
    home: { first: control("first"), second: control("second") },
    away: { other: control("other") },
  } } };
  const open = (screen: string) => hostDomScreen({ screen, hatches: ["native_components"] }, APP,
    { native_components: { src, note: "controls" } }, { hostDomModules: modules });
  const route = await open("home");
  route.start({} as HTMLElement, {});
  route.stop();
  assertEquals(events, ["first", "second", "-second", "-first"]);
  await assertRejects(() => open("missing"), Error, "Missing compiled controls");
});
