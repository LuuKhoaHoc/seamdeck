import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HostProvider } from "../host/context";
import { takeToken, webHost } from "../host/web";
import { I18nProvider } from "../i18n";
import { SettingsPage } from "../settings/SettingsPage";
import "../styles.css";

const host = webHost(takeToken(window.location, window.sessionStorage, window.history));
const el = document.getElementById("root");
if (el) {
  document.documentElement.lang = host.locale();
  createRoot(el).render(
    <StrictMode>
      <HostProvider host={host}>
        <I18nProvider locale={host.locale()}>
          <SettingsPage />
        </I18nProvider>
      </HostProvider>
    </StrictMode>,
  );
}
