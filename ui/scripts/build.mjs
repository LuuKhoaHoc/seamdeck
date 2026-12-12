// Build the bundles:
//   dist/{index.html, favicon.svg, seamdeck.js, seamdeck.css}  the web page (`seamdeck web`)
//   dist/codex/{seamdeck.js, seamdeck.css, mermaid.js}  injected into Codex desktop (`seamdeck serve --codex`)
import { build } from "esbuild";
import { copyFile, mkdir, readFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { scopeCss } from "./scope-css.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
await rm(`${root}dist`, { recursive: true, force: true });
await mkdir(`${root}dist/codex`, { recursive: true });

const common = {
  absWorkingDir: root,
  bundle: true,
  minify: true,
  alias: { "@schema": "../schema/ts" },
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "info",
};

await build({
  ...common,
  entryPoints: { seamdeck: "src/web/main.tsx" },
  format: "esm",
  // Mermaid (Insight's Map) is a lazy chunk: loaded the first time a diagram is opened.
  splitting: true,
  chunkNames: "chunk-[hash]",
  target: "es2022",
  sourcemap: true,
  outdir: "dist",
});
await copyFile(`${root}src/web/index.html`, `${root}dist/index.html`);
await copyFile(`${root}src/web/favicon.svg`, `${root}dist/favicon.svg`);

// Codex: one classic script (CDP evaluates it, there is no module loader), Mermaid as a second
// script, and the stylesheet scoped to `.sd-scope` so neither page restyles the other.
const codex = {
  name: "codex",
  setup(b) {
    b.onResolve({ filter: /^\.\/mermaid$/ }, (a) =>
      a.importer.endsWith("Diagram.tsx") ? { path: `${root}src/codex/mermaid.ts` } : undefined,
    );
    b.onLoad({ filter: /\.css$/ }, async (a) => ({ contents: scopeCss(await readFile(a.path, "utf8")), loader: "css" }));
  },
};
await build({
  ...common,
  entryPoints: { seamdeck: "src/codex/main.tsx" },
  format: "iife",
  target: ["es2022", "chrome120"],
  outdir: "dist/codex",
  plugins: [codex],
});
await build({
  ...common,
  entryPoints: { mermaid: "src/codex/mermaid-global.ts" },
  format: "iife",
  target: "es2022",
  outdir: "dist/codex",
});
// The script core injects first: rail button, surfaces, bridge (hosts/codex/host.js).
await copyFile(`${root}../hosts/codex/host.js`, `${root}dist/codex/host.js`);
