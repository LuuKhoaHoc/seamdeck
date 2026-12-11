import { useCallback, useSyncExternalStore } from "react";

/**
 * Where the user is, kept in the URL hash so a reload or a shared link lands on the same view,
 * layout and filters: `#/v/<viewId>?layout=board&q=..&open=<id>` or `#/settings/<tab>`.
 */
export type Route =
  | { page: "home" }
  | { page: "settings"; tab: string | null }
  | { page: "view"; id: string; params: URLSearchParams }
  | { page: "insight"; params: URLSearchParams };

export function parseRoute(hash: string): Route {
  const [path = "", query = ""] = hash.replace(/^#/, "").split("?");
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] === "settings") return { page: "settings", tab: parts[1] ?? null };
  if (parts[0] === "insight") return { page: "insight", params: new URLSearchParams(query) };
  if (parts[0] === "v" && parts[1]) return { page: "view", id: parts[1], params: new URLSearchParams(query) };
  return { page: "home" };
}

export function viewHref(id: string, params?: URLSearchParams | Record<string, string>): string {
  const q = new URLSearchParams(params);
  for (const [k, v] of [...q.entries()]) if (!v) q.delete(k);
  const s = q.toString();
  return `#/v/${encodeURIComponent(id)}${s ? `?${s}` : ""}`;
}

const subscribe = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};

export function useRoute(): [Route, (href: string, replace?: boolean) => void] {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  const go = useCallback((href: string, replace = false) => {
    if (replace) {
      window.history.replaceState(null, "", href);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    } else window.location.hash = href.replace(/^#/, "");
  }, []);
  return [parseRoute(hash), go];
}
