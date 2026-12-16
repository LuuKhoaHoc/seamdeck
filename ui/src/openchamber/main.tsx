import { connectHost } from "@openchamber/sdk";
import { applyHostReady } from "@openchamber/sdk/ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "../app/App";
import { RouteProvider, internalLink, memoryRoutes } from "../app/route";
import { HostProvider } from "../host/context";
import { ensureStorage } from "../host/mcpApp";
import { openchamberHost } from "../host/openchamber";
import { HostI18nProvider } from "../i18n";
import "../styles.css";
import "../deck.css";
import "./openchamber.css";

/**
 * Entry of the OpenChamber extension panel (`hosts/openchamber/panel/index.html`). OpenChamber runs
 * it in a sandboxed iframe on the rail, as a full page, and as a phone tab; the same bundle serves
 * all three, and the deck's own breakpoints lay it out for the narrow ones. Routes stay in memory:
 * the frame has no URL of its own to keep them in. `onReady` repeats on every theme change, so the
 * tree mounts once and the theme is only re-applied.
 */
// The frame is sandboxed without allow-same-origin, so `localStorage` throws: keep the small
// settings (sidebar, drawer width, insight filters) in memory for the life of the panel.
ensureStorage();
const client = connectHost();
const host = openchamberHost(client);
const rootElement = document.getElementById("root");
document.documentElement.dataset.host = "openchamber";

client.onReady((ctx) => {
  applyHostReady(ctx, document.documentElement);
  document.documentElement.lang = ctx.locale;
  document.documentElement.dataset.device = ctx.device?.formFactor ?? "desktop";
});

if (rootElement) {
  const routes = memoryRoutes();
  rootElement.addEventListener("click", (e) => internalLink(e, routes));
  void host.ready.then(() => {
    createRoot(rootElement).render(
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
  });
}
