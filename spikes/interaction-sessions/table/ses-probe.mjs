import { build } from "esbuild";
import "../../../interpreter/vendor/ses.umd.min.js";

const bundled = await build({
  entryPoints: ["ses-entry.js"],
  bundle: true,
  format: "iife",
  globalName: "TableCoreProbe",
  platform: "browser",
  write: false,
  define: { "process.env.NODE_ENV": '"production"' },
});

lockdown();
const output = new Compartment().evaluate(`${bundled.outputFiles[0].text}\nJSON.stringify(TableCoreProbe.run())`);
process.stdout.write(output);
