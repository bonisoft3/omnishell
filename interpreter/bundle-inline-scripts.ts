// Minifies the scripts a served document runs inline into the JSON its writer
// (document.js) and every policy's hash of them (terminal.cue) both read.
import { fileURLToPath } from "node:url";

const minify = async (name: string) => {
  const output = await new Deno.Command(Deno.execPath(), {
    args: ["bundle", "--quiet", "--no-config", "--no-lock", "--platform", "browser", "--format", "iife", "--minify", fileURLToPath(new URL(name, import.meta.url))],
  }).output();
  if (!output.success) throw new Error(`bundling ${name} failed:\n${new TextDecoder().decode(output.stderr)}`);
  const script = new TextDecoder().decode(output.stdout).trim();
  if (/<\/script|<!--/i.test(script)) throw new Error(`${name} cannot stand inside a script element`);
  return script;
};

const [out] = Deno.args;
await Deno.writeTextFile(out, JSON.stringify({
  earlyGestures: await minify("early-gestures.js"),
  revealScreen: await minify("reveal-screen.js"),
}, null, 2) + "\n");
