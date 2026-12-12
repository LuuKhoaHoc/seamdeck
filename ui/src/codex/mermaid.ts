/**
 * Mermaid in Codex: the bundle injected into Codex is one script (no lazy chunks), so Mermaid is a
 * second script core injects on demand. `mount` sets where it comes from.
 */
type Mermaid = typeof import("mermaid").default;
let source: (() => Promise<Mermaid>) | null = null;

export function setMermaidSource(load: () => Promise<Mermaid>): void {
  source = load;
}

export const loadMermaid = (): Promise<Mermaid> => (source ? source() : Promise.reject(new Error("diagrams are not available here")));
