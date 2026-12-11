import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "lint-host-globals.mjs");

function lint(source: string): { code: number; out: string } {
  const dir = mkdtempSync(join(tmpdir(), "sd-lint-"));
  mkdirSync(join(dir, "x"));
  writeFileSync(join(dir, "x", "a.tsx"), source);
  try {
    return { code: 0, out: execFileSync(process.execPath, [script, dir], { stdio: "pipe" }).toString() };
  } catch (e) {
    const err = e as { status: number; stderr: Buffer };
    return { code: err.status, out: String(err.stderr) };
  }
}

describe("AC-X03 host-globals lint", () => {
  it("fails on omp and Codex globals", () => {
    expect(existsSync(script)).toBe(true);
    const r = lint("const t = window.OMP_TR;\n");
    expect(r.code).toBe(1);
    expect(r.out).toContain("host global OMP_TR");
    expect(lint("window.__cdxTabs.addToChat('x');\n").code).toBe(1);
  });
  it("passes HostPort code", () => {
    expect(lint("host.addToChat?.('x');\n")).toEqual({ code: 0, out: "host globals: none\n" });
  });
});
