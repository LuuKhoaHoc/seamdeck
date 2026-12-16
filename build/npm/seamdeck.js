#!/usr/bin/env node
// Launcher: runs the native seamdeck binary that matches this machine.
"use strict";
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const key = `${process.platform}-${process.arch}`;
const supported = { "linux-x64": "linux-x64", "darwin-arm64": "darwin-arm64", "win32-x64": "win32-x64" };
const dir = supported[key];
if (!dir) {
  console.error(`seamdeck: no prebuilt binary for ${key}. Supported: ${Object.keys(supported).join(", ")}.`);
  process.exit(1);
}
if (key === "linux-x64") {
  const glibc = process.report && process.report.getReport().header.glibcVersionRuntime;
  if (!glibc) {
    console.error("seamdeck: the Linux binary needs glibc (musl, for example Alpine, is not supported).");
    process.exit(1);
  }
}
const binary = path.join(__dirname, dir, process.platform === "win32" ? "seamdeck.exe" : "seamdeck");
if (process.platform !== "win32") {
  try { fs.chmodSync(binary, 0o755); } catch {}
}
const run = spawnSync(binary, process.argv.slice(2), { stdio: "inherit" });
if (run.error) {
  console.error(`seamdeck: ${run.error.message}`);
  process.exit(1);
}
if (run.signal) process.kill(process.pid, run.signal);
process.exit(run.status ?? 1);
