// Assemble the npm package: node build/npm/make.mjs <linux-x64 binary> <darwin-arm64 binary> <new output dir>
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [linux, darwin, out] = process.argv.slice(2).map(p => p && resolve(p));
if (!linux || !darwin || !out) throw new Error("usage: make.mjs <linux-x64 binary> <darwin-arm64 binary> <new output dir>");
if (existsSync(out)) throw new Error(`output exists: ${out}`);
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const version = /^version = "([^"]+)"/m.exec(readFileSync(join(root, "Cargo.toml"), "utf8"))?.[1];
if (!version) throw new Error("no version in Cargo.toml");

for (const [dir, bin] of [["linux-x64", linux], ["darwin-arm64", darwin]]) {
  mkdirSync(join(out, "bin", dir), { recursive: true });
  copyFileSync(bin, join(out, "bin", dir, "seamdeck"));
  chmodSync(join(out, "bin", dir, "seamdeck"), 0o755);
}
copyFileSync(join(here, "seamdeck.js"), join(out, "bin", "seamdeck.js"));
chmodSync(join(out, "bin", "seamdeck.js"), 0o755);
copyFileSync(join(root, "README.md"), join(out, "README.md"));
copyFileSync(join(root, "LICENSE"), join(out, "LICENSE"));
writeFileSync(
  join(out, "package.json"),
  JSON.stringify(
    {
      name: "seamdeck",
      version,
      description: "One deck for the work around your coding agent: tickets, merge requests, insight and the done-gate.",
      license: "MIT",
      repository: { type: "git", url: "git+https://github.com/LuuKhoaHoc/seamdeck.git" },
      homepage: "https://github.com/LuuKhoaHoc/seamdeck",
      bugs: { url: "https://github.com/LuuKhoaHoc/seamdeck/issues" },
      bin: { seamdeck: "bin/seamdeck.js" },
      os: ["linux", "darwin"],
      cpu: ["x64", "arm64"],
      files: ["bin", "README.md", "LICENSE"],
      mcpName: "io.github.luukhoahoc/seamdeck",
      publishConfig: { access: "public", registry: "https://registry.npmjs.org/" },
    },
    null,
    2,
  ) + "\n",
);
console.log(`npm package ${version} at ${out}`);
