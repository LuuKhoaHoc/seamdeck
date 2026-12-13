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

// The whole app (Work and Insight) for a host that renders MCP Apps and lets the page call the
// server's `seamdeck_rpc` tool. Mermaid stays inside, evaluated the first time a diagram opens.
const APP_MAX = 8 * 1024 * 1024; // the server refuses a larger file (Antigravity's own cap is 10 MiB)
const app = await build({
  absWorkingDir: root,
  plugins: [englishLocalePlugin],
  alias: { "@schema": "../schema/ts" },
  charset: "utf8",
  entryPoints: { app: "src/mcp-app/full.tsx" },
  bundle: true,
  minify: true,
  write: false,
  outdir: "app-out",
  format: "iife",
  platform: "browser",
  target: "es2022",
  legalComments: "none",
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "info",
});
const text = (ext) => app.outputFiles.find((f) => f.path.endsWith(ext))?.text;
const appJs = text(".js");
const appCss = text(".css");
if (!appJs || !appCss) throw new Error("esbuild did not produce the Seamdeck app bundle");
// A literal `</script` inside the inlined script would end it early.
const safe = appJs.replaceAll("</script", "<\\/script").replaceAll("<!--", "<\\!--");
const appHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>Seamdeck</title><style>${appCss}</style></head><body><div id="app"></div><script>${safe}</script></body></html>`;
const appBytes = Buffer.byteLength(appHtml);
if (appBytes > APP_MAX) throw new Error(`Seamdeck app is ${appBytes} bytes, over the ${APP_MAX} byte limit`);
await writeFile(`${outDir}/seamdeck.html`, appHtml);
console.log(`Built ${outDir}/seamdeck.html (${appBytes} bytes of ${APP_MAX})`);
