import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "../app/App";
import { RouteProvider, hashRoutes } from "../app/route";
import { HostProvider } from "../host/context";
import { acquireVsCodeApi, vscodeHost } from "../host/vscode";
import { HostI18nProvider } from "../i18n";
import "../styles.css";
import "../deck.css";
import "./vscode.css";

const api = acquireVsCodeApi();
const host = vscodeHost(api);
const rootElement = document.getElementById("root");
document.documentElement.dataset.host = "vscode";
rootElement?.classList.add("sd-app");
window.addEventListener("hashchange", () => api.postMessage({ type: "route", hash: window.location.hash }));

if (rootElement) {
  void host.ready.then(() => {
    createRoot(rootElement).render(
      <StrictMode>
        <HostProvider host={host}>
          <HostI18nProvider host={host}>
            <RouteProvider store={hashRoutes}><App /></RouteProvider>
          </HostI18nProvider>
        </HostProvider>
      </StrictMode>,
    );
  }).catch((error: unknown) => {
    rootElement.textContent = error instanceof Error ? error.message : String(error);
  });
}
