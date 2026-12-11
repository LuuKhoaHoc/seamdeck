// BR-X01 / AC-X03: the UI talks to hosts only through HostPort. Any reference to a host's own
// globals (omp's window.OMP_*, Codex's __cdxTabs) under the given directories fails the lint.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const FORBIDDEN = [/\bOMP_[A-Z_]+/, /__cdxTabs/];
const dirs = process.argv.slice(2);
if (dirs.length === 0) {
  console.error("usage: lint-host-globals.mjs <dir>...");
  process.exit(2);
}

async function* files(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(e.name)) yield p;
  }
}

let bad = 0;
for (const dir of dirs) {
  for await (const f of files(dir)) {
    const lines = (await readFile(f, "utf8")).split("\n");
    lines.forEach((line, i) => {
      for (const re of FORBIDDEN) {
        const m = line.match(re);
        if (m) {
          console.error(`${f}:${i + 1}: host global ${m[0]}: go through HostPort (BR-X01)`);
          bad++;
        }
      }
    });
  }
}
if (bad) process.exit(1);
console.log("host globals: none");
