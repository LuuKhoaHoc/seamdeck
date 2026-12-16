import { describe, expect, it, vi } from "vitest";
import { type OpenChamberClient, type OpenChamberReady, openchamberHost } from "../src/host/openchamber";
import { CoreError } from "../src/host/port";

function fake(ctx: Partial<OpenChamberReady> = {}) {
  let ready: (c: OpenChamberReady) => void = () => undefined;
  let directory: (d: string | null) => void = () => undefined;
  const client = {
    onReady: vi.fn((l: (c: OpenChamberReady) => void) => ((ready = l), () => undefined)),
    onDirectory: vi.fn((l: (d: string | null) => void) => ((directory = l), () => undefined)),
    serviceRequest: vi.fn(async (_request: Parameters<OpenChamberClient["serviceRequest"]>[0]) => ({ status: 200, body: JSON.stringify({ result: { ok: 1 } }) })),
    compose: vi.fn(async () => undefined),
    openUrl: vi.fn(async () => undefined),
    writeClipboard: vi.fn(async () => undefined),
  } satisfies OpenChamberClient;
  const base: OpenChamberReady = { locale: "vi-VN", directory: "/work/repo", surface: "panel", features: { serviceBytes: true }, ...ctx };
  return { client, ready: (c: Partial<OpenChamberReady> = {}) => ready({ ...base, ...c }), directory: (d: string | null) => directory(d) };
}

describe("OpenChamber host", () => {
  it("sends each core command to the service with the open project, and returns the result", async () => {
    const f = fake();
    const h = openchamberHost(f.client);
    f.ready();
    await expect(h.invoke("work.check", { id: 3 })).resolves.toEqual({ ok: 1 });
    expect(f.client.serviceRequest).toHaveBeenCalledWith({
      method: "POST",
      path: "/rpc",
      body: JSON.stringify({ method: "work.check", params: { id: 3 }, project: "/work/repo" }),
    });
    expect(h.id).toBe("openchamber");
    expect(h.project()).toBe("/work/repo");
    expect(h.locale()).toBe("vi-VN");
  });

  it("waits for the first ready before it sends anything", async () => {
    const f = fake();
    const h = openchamberHost(f.client);
    const pending = h.invoke("ping");
    await Promise.resolve();
    expect(f.client.serviceRequest).not.toHaveBeenCalled();
    f.ready();
    await pending;
    expect(f.client.serviceRequest).toHaveBeenCalledOnce();
  });

  it("keeps core's error code and kind, and explains a bridge failure", async () => {
    const f = fake();
    const h = openchamberHost(f.client);
    f.ready();
    f.client.serviceRequest.mockResolvedValueOnce({ status: 200, body: JSON.stringify({ error: { code: -32010, message: "write is off", data: { kind: "Forbidden" } } }) });
    const denied = await h.invoke("work.http").catch((e: unknown) => e);
    expect(denied).toBeInstanceOf(CoreError);
    expect(denied).toMatchObject({ code: -32010, kind: "Forbidden", message: "write is off" });

    f.client.serviceRequest.mockRejectedValueOnce(Object.assign(new Error("raw"), { code: "NO_SERVICE" }));
    const blocked = await h.invoke("ping").catch((e: unknown) => e);
    expect(blocked).toMatchObject({ kind: "Bridge", message: expect.stringContaining("Settings → Extensions") });

    f.client.serviceRequest.mockResolvedValueOnce({ status: 502, body: "<html>" });
    await expect(h.invoke("ping")).rejects.toMatchObject({ kind: "Bridge", message: expect.stringContaining("HTTP 502") });
  });

  it("sends a body over the text limit as bytes, and refuses when this OpenChamber cannot", async () => {
    const f = fake();
    const h = openchamberHost(f.client);
    f.ready();
    await h.invoke("work.upload", { data: "a".repeat(70_000) });
    const call = f.client.serviceRequest.mock.calls[0]![0];
    expect(call.body).toBeUndefined();
    expect(JSON.parse(new TextDecoder().decode(call.bytes))).toMatchObject({ method: "work.upload", project: "/work/repo" });

    f.ready({ features: {} });
    await expect(h.invoke("work.upload", { data: "a".repeat(70_000) })).rejects.toMatchObject({ kind: "Bridge", message: expect.stringContaining("too old") });
    expect(f.client.serviceRequest).toHaveBeenCalledOnce();
  });

  it("follows the project and the language, and reports the surface it is on", () => {
    const f = fake();
    const h = openchamberHost(f.client);
    const project = vi.fn();
    const locale = vi.fn();
    h.onProjectChange!(project);
    h.onLocaleChange!(locale);
    f.ready();
    expect(h.capabilities).toEqual({ surfaces: ["pane"], composer: "insert" });
    f.ready(); // a theme refresh repeats ready: nothing changed
    expect(project).not.toHaveBeenCalled();
    f.directory("/work/other");
    expect(h.project()).toBe("/work/other");
    expect(project).toHaveBeenCalledOnce();
    f.ready({ locale: "en", directory: "/work/other", surface: "page" });
    expect(locale).toHaveBeenCalledOnce();
    expect(h.capabilities.surfaces).toEqual(["page"]);
  });

  it("puts text in the composer, copies through OpenChamber, and opens only http(s) links", async () => {
    const f = fake();
    const h = openchamberHost(f.client);
    f.ready();
    await h.addToChat!("hello");
    expect(f.client.compose).toHaveBeenCalledWith({ text: "hello", mode: "append" });
    await h.copy!("x");
    expect(f.client.writeClipboard).toHaveBeenCalledWith("x");
    h.openUrl("https://example.com/a", true);
    h.openUrl("javascript:alert(1)", true);
    expect(f.client.openUrl).toHaveBeenCalledOnce();
    expect(f.client.openUrl).toHaveBeenCalledWith("https://example.com/a");
  });
});
