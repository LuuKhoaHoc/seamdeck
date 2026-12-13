/** What an MCP Apps host says about its look (`hostContext` of `ui/initialize`, and its updates). */
export interface HostLook {
  theme?: "light" | "dark";
  styles?: { variables?: Record<string, string | undefined> };
}

/** The `--sd-*` colours that stay the page's own, per theme: they do not come from a host palette. */
const OWN = {
  dark: {
    "--sd-brand-d": "#82bca3",
    "--sd-merged": "#a77bf3",
    "--sd-merge-bg": "#1d7a34",
    "--sd-shadow": "0 1px 2px rgba(0, 0, 0, 0.4)",
    "--sd-shadow-pop": "0 12px 32px rgba(0, 0, 0, 0.5), 0 2px 6px rgba(0, 0, 0, 0.35)",
  },
  light: {
    "--sd-brand-d": "#4f9a78",
    "--sd-merged": "#8250df",
    "--sd-merge-bg": "#1a7f37",
    "--sd-shadow": "0 1px 2px rgba(31, 35, 40, 0.06)",
    "--sd-shadow-pop": "0 8px 24px rgba(31, 35, 40, 0.12), 0 1px 3px rgba(31, 35, 40, 0.08)",
  },
} as const;

const mix = (a: string, pct: number, b: string) => `color-mix(in srgb, ${a} ${pct}%, ${b})`;

/**
 * The host's palette as the page's own `--sd-*` tokens, so the page looks like the app around it.
 * Only tokens the host actually gave are returned: the rest keep the stylesheet's defaults.
 * Values are literal (no `var()`), so a variable the host later drops cannot blank a token.
 */
export function hostTokens(look: HostLook): Record<string, string> {
  const v = look.styles?.variables ?? {};
  const theme = look.theme === "light" ? "light" : "dark";
  const bg = v["--color-background-primary"];
  const text = v["--color-text-primary"];
  const out: Record<string, string> = { ...OWN[theme] };
  const set = (name: string, value: string | undefined) => {
    if (value) out[name] = value;
  };
  set("--sd-bg", bg);
  set("--sd-surface", v["--color-background-secondary"]);
  if (bg) {
    // The sidebar sits a step below the page: darker on dark, a faint grey on light.
    out["--sd-panel"] = theme === "dark" ? mix("#000000", 18, bg) : mix("#000000", 3, bg);
    if (text) out["--sd-raised"] = mix(text, 8, bg);
  }
  if (text) {
    out["--sd-hover"] = mix(text, 6, "transparent");
    out["--sd-border-strong"] = mix(text, 14, "transparent");
  }
  set("--sd-fg", text);
  set("--sd-fg-2", v["--color-text-secondary"]);
  set("--sd-muted", v["--color-text-tertiary"]);
  set("--sd-faint", v["--color-text-disabled"]);
  set("--sd-border", v["--color-border-primary"]);
  set("--sd-ok", v["--color-text-success"]);
  set("--sd-warn", v["--color-text-warning"]);
  set("--sd-danger", v["--color-text-danger"]);
  const accent = v["--color-ring-primary"];
  if (accent) {
    out["--sd-accent"] = accent;
    out["--sd-accent-strong"] = mix(accent, 88, "#000000");
    out["--sd-accent-soft"] = mix(accent, 14, "transparent");
    // Text on an accent button: the host's inverse text, which reads on its own accent.
    set("--sd-accent-fg", v["--color-text-inverse"]);
  }
  return out;
}

/** Put the host's theme on a document: its colour scheme and the tokens above. */
export function applyHostLook(look: HostLook, root: HTMLElement = document.documentElement): void {
  const scheme = look.theme === "light" ? "light" : "dark";
  root.style.colorScheme = scheme;
  root.dataset.hostTheme = scheme;
  for (const [name, value] of Object.entries(hostTokens(look))) root.style.setProperty(name, value);
}
