import { CoreError, type HostPort } from "./port";

const TOKEN_KEY = "seamdeck.webToken";
const PROJECT_KEY = "seamdeck.webProject";

/**
 * Take the one-run token `seamdeck web` put in the URL fragment, keep it for this tab only and
 * drop it from the address bar so it is not copied along with the link.
 */
export function takeToken(loc: Location, store: Storage, history: History): string | null {
  const m = /(?:^#|&)token=([0-9a-f]{64})(?:&|$)/.exec(loc.hash);
  if (m?.[1]) {
    store.setItem(TOKEN_KEY, m[1]);
    const p = /&project=([^&]+)/.exec(loc.hash)?.[1];
    if (p) store.setItem(PROJECT_KEY, decodeURIComponent(p));
    history.replaceState(null, "", loc.pathname + loc.search);
    return m[1];
  }
  return store.getItem(TOKEN_KEY);
}

/** The web host: a browser tab opened from `seamdeck web`, core reached over `POST /rpc`. */
export function webHost(token: string | null, fetchFn: typeof fetch = fetch.bind(globalThis)): HostPort {
  let next = 0;
  return {
    id: "web",
    capabilities: { surfaces: ["page"], composer: "none", projectPicker: true },
    async invoke<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
      if (!token) {
        throw new CoreError(401, "Unauthorized", "Open the link that `seamdeck web` printed.");
      }
      const res = await fetchFn("/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++next, method, params }),
      });
      if (!res.ok) {
        throw new CoreError(res.status, res.status === 401 ? "Unauthorized" : "HttpError", await res.text());
      }
      const body = (await res.json()) as {
        result?: T;
        error?: { code: number; message: string; data?: { kind?: string } };
      };
      if (body.error) {
        throw new CoreError(body.error.code, body.error.data?.kind ?? "Error", body.error.message);
      }
      return body.result as T;
    },
    openUrl(url: string) {
      if (/^https?:\/\//i.test(url)) window.open(url, "_blank", "noopener,noreferrer");
    },
    // The project `seamdeck web --project` named; null lets the Insight page ask for one.
    project: () => (typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(PROJECT_KEY)),
    locale: () => navigator.language || "en",
    onLocaleChange: (cb) => {
      addEventListener("languagechange", cb);
      return () => removeEventListener("languagechange", cb);
    },
  };
}
