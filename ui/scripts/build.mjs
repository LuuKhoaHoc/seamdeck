// Build the web bundle: dist/{index.html, seamdeck.js, seamdeck.css}.
import { build } from "esbuild";
import { copyFile, mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
await rm(`${root}dist`, { recursive: true, force: true });
await mkdir(`${root}dist`, { recursive: true });
await build({
  absWorkingDir: root,
  entryPoints: { seamdeck: "src/web/main.tsx" },
  bundle: true,
  format: "esm",
  // Mermaid (Insight's Map) is a lazy chunk: loaded the first time a diagram is opened.
  splitting: true,
  chunkNames: "chunk-[hash]",
  target: "es2022",
  minify: true,
  sourcemap: true,
  outdir: "dist",
  alias: { "@schema": "../schema/ts" },
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "info",
});
await copyFile(`${root}src/web/index.html`, `${root}dist/index.html`);
