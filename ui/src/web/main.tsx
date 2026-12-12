import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HostProvider } from "../host/context";
import { takeToken, webHost } from "../host/web";
import { HostI18nProvider } from "../i18n";
import { App } from "../app/App";
import "../styles.css";
import "../deck.css";

const host = webHost(takeToken(window.location, window.sessionStorage, window.history));
const el = document.getElementById("root");
if (el) {
  document.documentElement.lang = host.locale();
  createRoot(el).render(
    <StrictMode>
      <HostProvider host={host}>
        <HostI18nProvider host={host}>
          <App />
        </HostI18nProvider>
      </HostProvider>
    </StrictMode>,
  );
}
