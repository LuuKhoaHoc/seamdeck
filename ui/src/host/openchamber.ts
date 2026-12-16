import { CoreError, type HostPort } from "./port";

/** What the adapter uses of the OpenChamber SDK's `HostClient` (`connectHost()`), so tests pass a fake. */
export interface OpenChamberClient {
  onReady(listener: (ctx: OpenChamberReady) => void): () => void;
  onDirectory(listener: (directory: string | null) => void): () => void;
  serviceRequest(request: {
    method: "POST";
    path: string;
    body?: string;
    bytes?: Uint8Array<ArrayBuffer>;
  }): Promise<{ status: number; body?: string }>;
  compose(request: { text: string; mode?: "append" | "replace" }): Promise<void>;
  openUrl(url: string): Promise<void>;
  writeClipboard(text: string): Promise<void>;
}

export interface OpenChamberReady {
  locale: string;
  directory: string | null;
  surface: string;
  features?: { serviceBytes?: true };
  device?: { formFactor: "phone" | "tablet" | "desktop" };
}

/** A text call carries at most 64 000 characters (`GUEST_REQUEST_BODY_MAX`); a bigger body goes as bytes. */
const TEXT_BODY_MAX = 60_000;

const BRIDGE_HINT: Record<string, string> = {
  NO_SERVICE: "Allow the Seamdeck service in Settings → Extensions, then reload this panel.",
  DISABLED: "The Seamdeck extension is paused in Settings → Extensions.",
  SERVICE_FAILED: "The Seamdeck service did not start. Check the installed extension and its service permission.",
  REQUEST_FAILED: "The Seamdeck service did not answer.",
  HOST_TIMEOUT: "OpenChamber did not answer in time.",
  FILE_TOO_LARGE: "That file is too large to send to Seamdeck.",
  RESPONSE_TOO_LARGE: "The answer from Seamdeck is too large for OpenChamber.",
};

function bridgeError(error: unknown): CoreError {
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  const hint = typeof code === "string" ? BRIDGE_HINT[code] : undefined;
  const message = hint ?? (error instanceof Error ? error.message : "OpenChamber is unavailable");
  return new CoreError(-32000, "Bridge", message);
}

/**
 * The OpenChamber adapter. The panel is a sandboxed iframe with no sockets, so every core command
 * crosses `serviceRequest` to `hosts/openchamber/service`, which selects the bundled core or Unix socket.
 * Text, theme, project and composer come from the SDK client.
 */
export function openchamberHost(client: OpenChamberClient): HostPort & { ready: Promise<void> } {
  let ctx: OpenChamberReady | undefined;
  let resolveReady: () => void = () => undefined;
  const ready = new Promise<void>((resolve) => {
    resolveReady = resolve;
  });
  const projectListeners = new Set<() => void>();
  const localeListeners = new Set<() => void>();

  client.onReady((next) => {
    const localeChanged = ctx !== undefined && ctx.locale !== next.locale;
    const projectChanged = ctx !== undefined && ctx.directory !== next.directory;
    ctx = next;
    resolveReady();
    if (localeChanged) localeListeners.forEach((l) => l());
    if (projectChanged) projectListeners.forEach((l) => l());
  });
  client.onDirectory((directory) => {
    if (!ctx || ctx.directory === directory) return;
    ctx = { ...ctx, directory };
    projectListeners.forEach((l) => l());
  });

  return {
    id: "openchamber",
    get capabilities(): HostPort["capabilities"] {
      return { surfaces: [ctx?.surface === "page" ? "page" : "pane"], composer: "insert" };
    },
    async invoke<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
      await ready;
      const body = JSON.stringify({ method, params, project: ctx?.directory ?? null });
      let reply: { status: number; body?: string };
      try {
        if (body.length <= TEXT_BODY_MAX) {
          reply = await client.serviceRequest({ method: "POST", path: "/rpc", body });
        } else if (ctx?.features?.serviceBytes) {
          reply = await client.serviceRequest({ method: "POST", path: "/rpc", bytes: new TextEncoder().encode(body) });
        } else {
          throw new CoreError(-32000, "Bridge", "This OpenChamber is too old to send a file to Seamdeck. Update it.");
        }
      } catch (error) {
        throw error instanceof CoreError ? error : bridgeError(error);
      }
      let message: { result?: unknown; error?: { code: number; message: string; data?: { kind?: string } } };
      try {
        message = JSON.parse(reply.body ?? "");
      } catch {
        throw new CoreError(-32000, "Bridge", `Unexpected reply from the Seamdeck service (HTTP ${reply.status})`);
      }
      if (message.error) {
        const { code, message: text, data } = message.error;
        throw new CoreError(code, data?.kind ?? "Error", text);
      }
      return message.result as T;
    },
    async addToChat(text) {
      await client.compose({ text, mode: "append" });
    },
    copy: (text) => client.writeClipboard(text),
    openUrl(url) {
      if (/^https?:\/\//i.test(url)) void client.openUrl(url).catch(() => undefined);
    },
    project: () => ctx?.directory ?? null,
    locale: () => ctx?.locale ?? "en",
    onProjectChange(listener) {
      projectListeners.add(listener);
      return () => projectListeners.delete(listener);
    },
    onLocaleChange(listener) {
      localeListeners.add(listener);
      return () => localeListeners.delete(listener);
    },
    ready,
  };
}
