import { describe, expect, it, vi } from "vitest";
import { CoreError } from "../src/host/port";
import { takeToken, webHost } from "../src/host/web";

const TOKEN = "ab".repeat(32);

describe("web host", () => {
  it("takes the token from the fragment, keeps it per tab and clears the address bar", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } as Storage;
    const replaceState = vi.fn();
    const loc = { hash: `#token=${TOKEN}`, pathname: "/", search: "" } as Location;
    expect(takeToken(loc, storage, { replaceState } as unknown as History)).toBe(TOKEN);
    expect(replaceState).toHaveBeenCalledWith(null, "", "/");
    // reload: no fragment, token still there for this tab
    expect(takeToken({ ...loc, hash: "" } as Location, storage, { replaceState } as unknown as History)).toBe(TOKEN);
    // a malformed token is ignored
    store.clear();
    expect(takeToken({ ...loc, hash: "#token=nothex" } as Location, storage, { replaceState } as unknown as History)).toBeNull();
  });

  it("sends JSON-RPC with the bearer token and maps errors to CoreError", async () => {
    const fetchFn = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { id: number; method: string };
      const payload =
        body.method === "ping"
          ? { jsonrpc: "2.0", id: body.id, result: { version: "1.0.0" } }
          : { jsonrpc: "2.0", id: body.id, error: { code: -32001, message: "Read-only", data: { kind: "PermissionError" } } };
      return new Response(JSON.stringify(payload), { status: 200 });
    });
    const h = webHost(TOKEN, fetchFn as typeof fetch);
    await expect(h.invoke("ping")).resolves.toEqual({ version: "1.0.0" });
    const init = fetchFn.mock.calls[0]?.[1];
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    const err = await h.invoke("work.cli").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CoreError);
    expect((err as CoreError).kind).toBe("PermissionError");
  });

  it("without a token it never calls the server", async () => {
    const fetchFn = vi.fn();
    const err = await webHost(null, fetchFn as unknown as typeof fetch).invoke("ping").catch((e: unknown) => e);
    expect((err as CoreError).kind).toBe("Unauthorized");
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
