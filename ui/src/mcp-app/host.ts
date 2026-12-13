import type { HostPort } from "../host/port";

export class McpHostPort implements HostPort {
  readonly id = "mcp";
  readonly capabilities = { surfaces: ["page"] as Array<"page" | "pane" | "inline">, composer: "none" as const };

  constructor(private readonly call: (name: string) => Promise<string>) {}

  invoke<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (params && Object.keys(params).length) return Promise.reject(new Error("Insight tools do not accept arguments"));
    if (method !== "seamdeck_map" && method !== "seamdeck_context") return Promise.reject(new Error(`Unsupported MCP tool: ${method}`));
    return this.call(method) as Promise<T>;
  }
  openUrl(url: string, external: boolean): void { if (external) window.open(url, "_blank", "noopener,noreferrer"); }
  project(): string | null { return null; }
  locale(): string { return navigator.language || "en"; }
}

export function firstText(result: { content?: Array<{ type?: string; text?: string }>; isError?: boolean }): string {
  const item = result.content?.find((part) => part.type === "text" && typeof part.text === "string");
  if (result.isError || !item?.text) throw new Error(item?.text || "The host returned no readable text.");
  return item.text;
}
