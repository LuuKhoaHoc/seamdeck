import { afterEach, describe, expect, it, vi } from "vitest";
import { firstText, McpHostPort } from "../src/mcp-app/host";

const sdk = vi.hoisted(() => ({
  connect: vi.fn<() => Promise<void>>(),
  callServerTool: vi.fn<(request: { name: string }) => Promise<unknown>>(),
}));
vi.mock("@modelcontextprotocol/ext-apps", () => ({
  App: class {
    connect = sdk.connect;
    callServerTool = sdk.callServerTool;
    constructor() {}
  },
}));

async function mountApp(language = "en-US"): Promise<void> {
  vi.resetModules();
  Object.defineProperty(navigator, "language", { configurable: true, value: language });
  document.body.innerHTML = '<div id="app"></div>';
  await import("../src/mcp-app/entry");
}
function button(label: string): HTMLButtonElement {
  const match = [...document.querySelectorAll("button")].find((item) => item.textContent === label);
  if (!match) throw new Error(`Missing button: ${label}`);
  return match;
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
afterEach(() => { vi.clearAllMocks(); document.body.innerHTML = ""; });

describe("MCP Insight host port", () => {
  it("passes only approved tool names with empty arguments", async () => {
    const call = vi.fn(async (name: string) => name);
    const port = new McpHostPort(call);
    await expect(port.invoke("seamdeck_map", {})).resolves.toBe("seamdeck_map");
    await expect(port.invoke("seamdeck_context", {})).resolves.toBe("seamdeck_context");
    expect(call.mock.calls).toEqual([["seamdeck_map"], ["seamdeck_context"]]);
  });
  it("rejects arbitrary tools and non-empty arguments", async () => {
    const port = new McpHostPort(vi.fn(async () => ""));
    await expect(port.invoke("other_tool", {})).rejects.toThrow("Unsupported MCP tool");
    await expect(port.invoke("seamdeck_map", { path: "/secret" })).rejects.toThrow("do not accept arguments");
  });
  it("reads first text block and reports tool/empty failures", () => {
    expect(firstText({ content: [{ type: "image" }, { type: "text", text: "map" }] })).toBe("map");
    expect(() => firstText({ isError: true, content: [{ type: "text", text: "denied" }] })).toThrow("denied");
    expect(() => firstText({ content: [] })).toThrow("no readable text");
  });
});

describe("rendered MCP Insight app", () => {
  it("waits for connect before reporting connected or calling tools", async () => {
    const handshake = deferred<void>();
    sdk.connect.mockReturnValue(handshake.promise);
    await mountApp();
    expect(document.querySelector(".host-status")?.textContent).toContain("Connecting");
    expect(sdk.callServerTool).not.toHaveBeenCalled();
    handshake.resolve();
    await vi.waitFor(() => expect(sdk.callServerTool).toHaveBeenCalledWith({ name: "seamdeck_map", arguments: {} }));
    expect(document.querySelector(".host-status")?.textContent).toContain("connected");
  });
  it("loads data on tab change and ignores stale responses and errors", async () => {
    sdk.connect.mockResolvedValue();
    const map = deferred<unknown>();
    const context = deferred<unknown>();
    sdk.callServerTool.mockReturnValueOnce(map.promise).mockReturnValueOnce(context.promise);
    await mountApp();
    await vi.waitFor(() => expect(sdk.callServerTool).toHaveBeenCalledTimes(1));
    button("Topic context").click();
    await vi.waitFor(() => expect(sdk.callServerTool).toHaveBeenCalledTimes(2));
    context.resolve({ content: [{ type: "text", text: "Fresh context" }] });
    await vi.waitFor(() => expect(document.querySelector(".result")?.textContent).toBe("Fresh context"));
    map.reject(new Error("stale map error"));
    await Promise.resolve();
    expect(document.querySelector(".result")?.textContent).toBe("Fresh context");
    expect(document.querySelector(".detail")).toBeNull();
  });
  it("retries a failed connection and keeps Vietnamese and Chinese labels", async () => {
    sdk.connect.mockReset().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce();
    sdk.callServerTool.mockResolvedValue({ content: [{ type: "text", text: "Map" }] });
    await mountApp("vi-VN");
    await vi.waitFor(() => expect(document.querySelector(".detail")?.textContent).toBe("offline"));
    expect(button("Thử lại")).toBeTruthy();
    button("Thử lại").click();
    await vi.waitFor(() => expect(sdk.callServerTool).toHaveBeenCalledTimes(1));
    expect(document.querySelector(".host-status")?.textContent).toContain("đã kết nối");

    sdk.connect.mockResolvedValue();
    await mountApp("zh-CN");
    await vi.waitFor(() => expect(sdk.callServerTool).toHaveBeenCalled());
    expect(button("代码库地图")).toBeTruthy();
    expect(button("主题上下文")).toBeTruthy();
  });
});
