import { CoreError, type HostPort } from "./port";

export interface VsCodeApi {
  postMessage(message: unknown): void;
}

interface InitMessage {
  type: "init";
  host: string;
  project: string | null;
  locale: string;
  mode: "page" | "panel";
  hash: string;
}

interface PendingCall {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timeout: ReturnType<typeof setTimeout>;
}

const INIT_TIMEOUT_MS = 10_000;
const RPC_TIMEOUT_MS = 30_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isInit(value: unknown): value is InitMessage {
  return isRecord(value) && value.type === "init" && typeof value.host === "string" &&
    (typeof value.project === "string" || value.project === null) && typeof value.locale === "string" &&
    (value.mode === "page" || value.mode === "panel") && typeof value.hash === "string";
}

/** The VS Code webview adapter: all core access and host actions cross the extension message port. */
export function vscodeHost(api: VsCodeApi, win: Window = window): HostPort & {
  openFile(path: string, line?: number): void;
  ready: Promise<void>;
} {
  let initialized: InitMessage | undefined;
  let initResolve: ((value: InitMessage) => void) | undefined;
  let initReject: ((error: Error) => void) | undefined;
  let nextId = 0;
  const pending = new Map<number, PendingCall>();
  const projectListeners = new Set<() => void>();
  const ready = new Promise<InitMessage>((resolve, reject) => {
    initResolve = resolve;
    initReject = reject;
  });
  const initTimeout = setTimeout(() => initReject?.(new Error("VS Code host initialization timed out")), INIT_TIMEOUT_MS);

  const onMessage = (event: MessageEvent<unknown>) => {
    const message = event.data;
    if (!initialized && isInit(message)) {
      initialized = message;
      clearTimeout(initTimeout);
      if (message.hash && win.location.hash !== message.hash) {
        const hash = message.hash.startsWith("#") ? message.hash : `#${message.hash}`;
        win.history.replaceState(null, "", hash);
        win.dispatchEvent(new HashChangeEvent("hashchange"));
      }
      initResolve?.(message);
      return;
    }
    if (!isRecord(message)) return;
    if (message.type === "project" && (typeof message.project === "string" || message.project === null)) {
      if (initialized && initialized.project !== message.project) {
        initialized = { ...initialized, project: message.project };
        projectListeners.forEach((listener) => listener());
      }
      return;
    }
    if (message.type === "navigate" && typeof message.hash === "string") {
      const hash = message.hash.startsWith("#") ? message.hash : `#${message.hash}`;
      if (win.location.hash !== hash) {
        win.history.replaceState(null, "", hash);
        win.dispatchEvent(new HashChangeEvent("hashchange"));
      }
      return;
    }
    if (message.type !== "reply" || typeof message.id !== "number") return;
    const call = pending.get(message.id);
    if (!call) return;
    pending.delete(message.id);
    clearTimeout(call.timeout);
    if (isRecord(message.error) && typeof message.error.code === "number" && typeof message.error.message === "string") {
      const data = isRecord(message.error.data) ? message.error.data : {};
      call.reject(new CoreError(message.error.code, typeof data.kind === "string" ? data.kind : "Core", message.error.message));
    } else {
      call.resolve(message.result);
    }
  };
  win.addEventListener("message", onMessage);
  api.postMessage({ type: "ready" });

  const host: HostPort & { openFile(path: string, line?: number): void; ready: Promise<void> } = {
    get id() { return initialized?.host ?? "vscode"; },
    get capabilities(): HostPort["capabilities"] {
      const surface = initialized?.mode === "panel" ? "pane" : "page";
      return { surfaces: [surface], composer: "none" };
    },
    async invoke<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
      await ready;
      const id = ++nextId;
      return new Promise<T>((resolve, reject) => {
        const timeout = setTimeout(() => {
          pending.delete(id);
          reject(new CoreError(-32000, "Timeout", `VS Code request timed out: ${method}`));
        }, RPC_TIMEOUT_MS);
        pending.set(id, { resolve: (value) => resolve(value as T), reject, timeout });
        api.postMessage({ type: "rpc", id, method, params });
      });
    },
    openUrl(url: string) {
      if (/^https?:\/\//i.test(url)) api.postMessage({ type: "openUrl", url });
    },
    openFile(path: string, line?: number) {
      if (!path || path.startsWith("/") || path.split(/[\\/]/).includes("..")) return;
      api.postMessage({ type: "openFile", path, ...(typeof line === "number" && Number.isInteger(line) && line > 0 ? { line } : {}) });
    },
    project: () => initialized?.project ?? null,
    locale: () => initialized?.locale ?? "en",
    surface: {
      get mode() { return initialized?.mode === "panel" ? "panel" : "page"; },
      toggle() { api.postMessage({ type: "toggle", hash: win.location.hash }); },
    },
    ready: ready.then(() => undefined),
    onProjectChange(listener) {
      projectListeners.add(listener);
      return () => projectListeners.delete(listener);
    },
  };
  return host;
}

export function acquireVsCodeApi(): VsCodeApi {
  const vscodeWindow = window as Window & { acquireVsCodeApi?: () => VsCodeApi };
  if (!vscodeWindow.acquireVsCodeApi) throw new Error("VS Code webview API is unavailable");
  return vscodeWindow.acquireVsCodeApi();
}
