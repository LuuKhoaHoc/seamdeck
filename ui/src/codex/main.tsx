import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "../app/App";
import { RouteProvider, internalLink, memoryRoutes } from "../app/route";
import { type CodexBridge, codexHost } from "../host/codex";
import { HostProvider } from "../host/context";
import { HostI18nProvider } from "../i18n";
import { setMermaidSource } from "./mermaid";
import "../styles.css";
import "../deck.css";

/**
 * Entry of the bundle injected into Codex desktop. `hosts/codex/host.js` draws the one rail button
 * and the page it opens (over Codex's sidebar and main area), then mounts the whole app there:
 * Work views and Insight in seamdeck's own sidebar. Styles are scoped to `.sd-scope` at build time
 * and routes stay in memory, so the UI leaves Codex's page, styles and URL alone.
 */
function mount(el: HTMLElement, bridge: CodexBridge & { mermaid(): Promise<unknown> }): () => void {
  setMermaidSource(() => bridge.mermaid() as never);
  const host = codexHost(bridge);
  const routes = memoryRoutes();
  const scope = document.createElement("div");
  scope.className = "sd-scope sd-codex";
  scope.addEventListener("click", (e) => internalLink(e, routes));
  el.replaceChildren(scope);
  const root = createRoot(scope);
  root.render(
    <StrictMode>
      <HostProvider host={host}>
        <HostI18nProvider host={host}>
          <RouteProvider store={routes}>
            <App />
          </RouteProvider>
        </HostI18nProvider>
      </HostProvider>
    </StrictMode>,
  );
  return () => {
    root.unmount();
    scope.remove();
  };
}

(globalThis as { seamdeck?: unknown }).seamdeck = { mount, version: 1 };
