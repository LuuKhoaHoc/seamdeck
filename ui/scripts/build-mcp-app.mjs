import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const require = createRequire(import.meta.url);
const outDir = `${root}dist/mcp-app`;
await mkdir(outDir, { recursive: true });
const englishLocalePlugin = {
  name: "english-zod-locale-only",
  setup(build) {
    build.onLoad({ filter: /zod[\\/]v4[\\/]locales[\\/]index\\.js$/ }, () => ({
      contents: "export { default } from './en.js';",
      loader: "js",
      resolveDir: dirname(require.resolve("zod/v4/locales/en.js", { paths: [root] })),
    }));
  },
};
const result = await build({ absWorkingDir: root, plugins: [englishLocalePlugin], charset: "utf8", entryPoints: ["src/mcp-app/entry.ts"], bundle: true, minify: true, write: false, outfile: "bundle.js", format: "iife", platform: "browser", target: "es2022", legalComments: "none", define: { "process.env.NODE_ENV": '"production"' }, logLevel: "info" });
const js = result.outputFiles[0]?.text;
const css = await readFile(`${root}src/mcp-app/style.css`, "utf8");
if (!js) throw new Error("esbuild did not produce the MCP App bundle");
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>Seamdeck Insight</title><style>${css}</style></head><body><div id="app"></div><script>${js}</script></body></html>`;
await writeFile(`${outDir}/insight.html`, html);
console.log(`Built ${outDir}/insight.html (${Buffer.byteLength(html)} bytes)`);
