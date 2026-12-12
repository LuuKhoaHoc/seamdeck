/** Mermaid, loaded the first time a diagram is drawn (a lazy chunk on the web page). */
export const loadMermaid = (): Promise<typeof import("mermaid").default> => import("mermaid").then((m) => m.default);
