import { build } from "esbuild";

await build({
  entryPoints: ["browser.js"],
  outfile: "browser.bundle.js",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  define: { "process.env.NODE_ENV": '"production"' },
  minify: true,
});
