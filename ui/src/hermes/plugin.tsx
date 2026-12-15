import { PALETTE_AREA, ROUTES_AREA, SIDEBAR_NAV_AREA, host, openExternalLink, type PluginContext } from "@hermes/plugin-sdk";
import { App } from "../app/App";
import { internalLink, memoryRoutes, RouteProvider } from "../app/route";
import { HostProvider } from "../host/context";
import { hermesHost } from "../host/hermes";
import { HostI18nProvider } from "../i18n";
import styles from "virtual:seamdeck-scoped-css";

function SeamdeckPage({ port, routes }: { port: ReturnType<typeof hermesHost>; routes: ReturnType<typeof memoryRoutes> }) {
  return (
    <div className="sd-scope sd-hermes-page" onClick={(event) => internalLink(event, routes)}>
      <style>{styles}</style>
      <HostProvider host={port}>
        <HostI18nProvider host={port}>
          <RouteProvider store={routes}>
            <App />
          </RouteProvider>
        </HostI18nProvider>
      </HostProvider>
    </div>
  );
}

const PAGE = "/seamdeck";
const PANE_WIDTH = "440px";

const locale = () => document.documentElement.lang || navigator.language || "en";

export default {
  id: "seamdeck",
  name: "Seamdeck",
  register(ctx: PluginContext) {
    const routes = memoryRoutes();
    let closePane: (() => void) | null = null;
    // One page, two surfaces: the route (full page) and a right-hand pane (beside the chat). They
    // share the route store, so the panel opens on what the page was showing. The pane exists only
    // while it is open: it is registered on demand and disposed when the user expands it again.
    const makePort = (mode: "page" | "panel", toggle: () => void) =>
      hermesHost({
        request: (body) => ctx.rest("/rpc", { method: "POST", body, timeoutMs: 40_000 }),
        project: () => host.state.cwd.get() || null,
        onProject: (cb) => host.state.cwd.subscribe(cb),
        locale,
        onLocale(cb) {
          const observer = new MutationObserver(cb);
          observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
          return () => observer.disconnect();
        },
        async insert(text) {
          const session = host.state.focusedStoredSessionId.get();
          if (session) {
            await host.openSession(session, { awaitHydration: true });
          } else {
            host.navigate("/");
            // Wait for the fresh composer to answer; a hidden Desktop can stop painting frames.
            const readyBy = Date.now() + 1_000;
            while (await host.composer.getDraft("new") === null) {
              if (Date.now() >= readyBy) return false;
              await new Promise<void>((resolve) => setTimeout(resolve, 40));
            }
          }
          return host.composer.insertText(session ?? "new", text, { mode: "block" });
        },
        open(url, external) {
          if (external) void ctx.os.openExternal(url);
          else openExternalLink(url);
        },
        surface: { mode, toggle },
      });
    const openPanel = () => {
      closePane?.();
      closePane = ctx.register({
        id: "pane",
        area: "panes",
        title: "Seamdeck",
        data: { placement: "right", width: PANE_WIDTH },
        render: () => <SeamdeckPage port={panelPort} routes={routes} />,
      });
      host.navigate("/");
    };
    const openPage = () => {
      closePane?.();
      closePane = null;
      host.navigate(PAGE);
    };
    const port = makePort("page", openPanel);
    const panelPort = makePort("panel", openPage);
    ctx.register({
      id: "page",
      area: ROUTES_AREA,
      title: "Seamdeck",
      data: { path: PAGE },
      render: () => <SeamdeckPage port={port} routes={routes} />,
    });
    ctx.register({
      id: "nav",
      area: SIDEBAR_NAV_AREA,
      data: { path: PAGE, label: "Seamdeck", codicon: "layers" },
    });
    ctx.register({
      id: "open",
      area: PALETTE_AREA,
      data: { id: "seamdeck.open", label: "Open Seamdeck", keywords: ["work", "insight"], run: () => host.navigate(PAGE) },
    });
    ctx.register({
      id: "panel",
      area: PALETTE_AREA,
      data: { id: "seamdeck.panel", label: "Open Seamdeck as a side panel", keywords: ["work", "insight", "sidebar"], run: openPanel },
    });
  },
};
