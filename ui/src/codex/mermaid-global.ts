// The Mermaid script core injects into Codex the first time a diagram is drawn.
import mermaid from "mermaid";

(globalThis as { __seamdeckMermaid?: unknown }).__seamdeckMermaid = mermaid;
