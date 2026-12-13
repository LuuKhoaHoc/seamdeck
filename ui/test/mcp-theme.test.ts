import { describe, expect, it } from "vitest";
import { applyHostLook, hostTokens, type HostLook } from "../src/host/mcpTheme";

// What Antigravity sent when this was written (Dracula): see docs/plan/p2.md, P2p.
const dracula: HostLook = {
  theme: "dark",
  styles: {
    variables: {
      "--color-background-primary": "#282A36",
      "--color-background-secondary": "color-mix(in srgb, #ffffff 4.8%, #282A36)",
      "--color-text-primary": "#F8F8F2",
      "--color-text-secondary": "color-mix(in srgb, #F8F8F2 73%, #282A36)",
      "--color-text-tertiary": "color-mix(in srgb, #F8F8F2 51%, #282A36)",
      "--color-text-disabled": "color-mix(in srgb, #F8F8F2 37%, #282A36)",
      "--color-text-inverse": "#282A36",
      "--color-text-success": "#7aae66",
      "--color-text-warning": "#f3c949",
      "--color-text-danger": "#de5555",
      "--color-border-primary": "rgb(255 255 255 / 0.08)",
      "--color-ring-primary": "#BD93F9",
    },
  },
};

describe("hostTokens", () => {
  it("maps the host palette onto the page tokens", () => {
    const t = hostTokens(dracula);
    expect(t["--sd-bg"]).toBe("#282A36");
    expect(t["--sd-surface"]).toBe("color-mix(in srgb, #ffffff 4.8%, #282A36)");
    expect(t["--sd-fg"]).toBe("#F8F8F2");
    expect(t["--sd-accent"]).toBe("#BD93F9");
    expect(t["--sd-accent-fg"]).toBe("#282A36");
    expect(t["--sd-ok"]).toBe("#7aae66");
    expect(t["--sd-warn"]).toBe("#f3c949");
    expect(t["--sd-danger"]).toBe("#de5555");
    expect(t["--sd-border"]).toBe("rgb(255 255 255 / 0.08)");
  });

  it("derives the steps the host has no name for from its own colours", () => {
    const t = hostTokens(dracula);
    expect(t["--sd-panel"]).toBe("color-mix(in srgb, #000000 18%, #282A36)");
    expect(t["--sd-raised"]).toBe("color-mix(in srgb, #F8F8F2 8%, #282A36)");
    expect(t["--sd-accent-soft"]).toBe("color-mix(in srgb, #BD93F9 14%, transparent)");
  });

  it("returns literal values only, never var() (a dropped host variable cannot blank a token)", () => {
    for (const value of Object.values(hostTokens(dracula))) expect(value).not.toContain("var(");
  });

  it("leaves a token alone when the host did not give its source", () => {
    const t = hostTokens({ theme: "dark", styles: { variables: { "--color-background-primary": "#111111" } } });
    expect(t["--sd-bg"]).toBe("#111111");
    for (const name of ["--sd-fg", "--sd-accent", "--sd-accent-fg", "--sd-ok", "--sd-border", "--sd-raised", "--sd-hover"]) {
      expect(t, name).not.toHaveProperty(name);
    }
    expect(hostTokens({})).toMatchObject({ "--sd-merged": "#a77bf3" });
  });

  it("keeps the page's own colours for the host's theme, not the OS's", () => {
    expect(hostTokens({ theme: "light" })["--sd-merged"]).toBe("#8250df");
    expect(hostTokens({ theme: "dark" })["--sd-merged"]).toBe("#a77bf3");
    const light = hostTokens({ theme: "light", styles: { variables: { "--color-background-primary": "#ffffff" } } });
    expect(light["--sd-panel"]).toBe("color-mix(in srgb, #000000 3%, #ffffff)");
  });
});

describe("applyHostLook", () => {
  it("sets the colour scheme, a theme marker and the tokens on the root, and follows a change", () => {
    const root = document.createElement("html");
    applyHostLook(dracula, root);
    expect(root.style.colorScheme).toBe("dark");
    expect(root.dataset.hostTheme).toBe("dark");
    expect(root.style.getPropertyValue("--sd-bg")).toBe("#282A36");
    applyHostLook({ theme: "light", styles: { variables: { "--color-background-primary": "#fafafa" } } }, root);
    expect(root.style.colorScheme).toBe("light");
    expect(root.dataset.hostTheme).toBe("light");
    expect(root.style.getPropertyValue("--sd-bg")).toBe("#fafafa");
  });
});
