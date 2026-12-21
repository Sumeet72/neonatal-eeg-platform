// Builds the website into dist/ with esbuild: node build.mjs
import { createRequire } from "node:module";
const { build } = createRequire(import.meta.url)("esbuild");
import { readFileSync, writeFileSync } from "node:fs";

await build({
  entryPoints: { app: "src/main.jsx" }, bundle: true, minify: true, outdir: "dist", target: "es2020",
  jsx: "automatic", external: ["https://*"], nodePaths: (process.env.NODE_PATH || "").split(":").filter(Boolean),
  define: { "import.meta.env.VITE_API_URL": '"same-origin"', "process.env.NODE_ENV": '"production"' },
});
// A new address for each build, so that browsers do not keep an old copy.
const page = readFileSync("dist/index.html", "utf8").replace(/\/app\.(css|js)(\?v=\w+)?/g, `/app.$1?v=${Date.now().toString(36)}`);
writeFileSync("dist/index.html", page);
