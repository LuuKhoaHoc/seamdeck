import type { Connection } from "@schema/Connection";
import type { View } from "@schema/View";
import { CircleDot, GitPullRequest, Layers, Menu, Settings, Workflow, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { type Pong, coreApi } from "../core/api";
import { useHost } from "../host/context";
import { CoreError } from "../host/port";
import { useT } from "../i18n";
import { ToastProvider } from "../kit/overlay";
import { SettingsPage, type Tab } from "../settings/SettingsPage";
import { resolve } from "../work/transport";
import { State, WorkView } from "../work/ui/WorkView";
import { type Route, useRoute, viewHref } from "./route";

const KIND_ICON: Record<View["kind"], LucideIcon> = { issues: CircleDot, mrs: GitPullRequest, pipelines: Workflow };

interface Loaded {
  views: View[];
  connections: Connection[];
  active: string | null;
  pong: Pong;
}

/**
 * The whole app: a sidebar of saved views (Linear), the open view, and Settings. The route lives in
 * the URL hash so reloads and links keep the view, its layout and filters.
 */
export function App() {
  const t = useT();
  return (
    <ToastProvider closeLabel={t("common.close")}>
      <Shell />
    </ToastProvider>
  );
}

function Shell() {
  const t = useT();
  const host = useHost();
  const api = useMemo(() => coreApi(host), [host]);
  const [route, go] = useRoute();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<{ text: string; unauthorized: boolean } | null>(null);
  const [navOpen, setNavOpen] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      // First run in a host that kept views before seamdeck: core imports them once (AC-W07).
      const legacy = host.legacyWork ? await host.legacyWork().catch(() => null) : null;
      if (legacy) await api.importLegacy(legacy).catch(() => undefined);
      const [cfg, pong] = await Promise.all([api.getConfig(), api.ping()]);
      setLoaded({ views: cfg.views, connections: cfg.connections, active: cfg.active ?? null, pong });
    } catch (e) {
      setError({ text: (e as Error).message, unauthorized: e instanceof CoreError && e.kind === "Unauthorized" });
    }
  }, [api, host]);
  useEffect(() => {
    void load();
  }, [load]);

  // Home opens the view marked "open first", else the first one.
  useEffect(() => {
    if (route.page !== "home" || !loaded) return;
    const first = loaded.views.find((v) => v.id === loaded.active) ?? loaded.views[0];
    if (first) go(viewHref(first.id), true);
  }, [route.page, loaded, go]);

  useEffect(() => setNavOpen(false), [route]);

  if (error && !loaded)
    return (
      <main className="sd-page">
        <div className="sd-notice sd-notice-error" role="alert">
          <p>{error.unauthorized ? t("error.unauthorized") : t("settings.loadFailed", { message: error.text })}</p>
        </div>
        <button type="button" className="sd-btn" onClick={() => void load()}>
          {t("common.retry")}
        </button>
      </main>
    );
  if (!loaded) return <main className="sd-page sd-muted">{t("common.loading")}</main>;

  const write = loaded.pong.capabilities.write;
  const current = route.page === "view" ? loaded.views.find((v) => v.id === route.id) : undefined;
  const byConn = groupByConnection(loaded.views, loaded.connections);

  return (
    <div className="sd-app" data-nav={navOpen ? "open" : "closed"}>
      <nav className="sd-side" aria-label={t("nav.views")}>
        <div className="sd-brand">
          <span className="sd-brand-mark">
            <Layers className="sd-icon" />
          </span>
          seamdeck
        </div>
        <div className="sd-side-scroll">
          {loaded.views.length === 0 ? <p className="sd-side-label">{t("nav.noViews")}</p> : null}
          {byConn.map(([conn, views]) => (
            <div key={conn} className="sd-side-group">
              <div className="sd-side-label">{conn}</div>
              {views.map((v) => {
                const Icon = KIND_ICON[v.kind];
                return (
                  <a key={v.id} className="sd-nav" href={viewHref(v.id)} aria-current={current?.id === v.id ? "page" : undefined}>
                    <Icon className="sd-icon" />
                    <span className="sd-nav-text">{v.name}</span>
                  </a>
                );
              })}
            </div>
          ))}
        </div>
        <div className="sd-side-foot">
          <a className="sd-nav" href="#/settings" aria-current={route.page === "settings" ? "page" : undefined}>
            <Settings className="sd-icon" />
            <span className="sd-nav-text">{t("nav.settings")}</span>
          </a>
          <div className="sd-mode" title={loaded.pong.host}>
            <span className={write ? "sd-dot sd-dot-ok" : "sd-dot"} />
            {`${write ? t("nav.canWrite") : t("nav.readOnly")} · ${loaded.pong.host}`}
          </div>
        </div>
      </nav>
      <div className="sd-scrim" onClick={() => setNavOpen(false)} />

      <main className="sd-main">
        <header className="sd-topbar">
          <button type="button" className="sd-btn sd-btn-ghost sd-btn-icon sd-menu-btn" aria-label={t("nav.menu")} onClick={() => setNavOpen(true)}>
            <Menu className="sd-icon" />
          </button>
          <Crumbs route={route} view={current} connections={loaded.connections} />
        </header>
        <Page route={route} loaded={loaded} write={write} go={go} onSaved={() => void load()} />
      </main>
    </div>
  );
}

function groupByConnection(views: View[], conns: Connection[]): Array<[string, View[]]> {
  const m = new Map<string, View[]>();
  for (const v of views) {
    const name = conns.find((c) => c.id === v.connId)?.name ?? "—";
    m.set(name, [...(m.get(name) ?? []), v]);
  }
  return [...m.entries()];
}

function Crumbs({ route, view, connections }: { route: Route; view: View | undefined; connections: Connection[] }) {
  const t = useT();
  if (route.page === "settings")
    return (
      <div className="sd-crumbs">
        <Settings className="sd-icon" />
        <h1>{t("settings.title")}</h1>
      </div>
    );
  if (!view) return <div className="sd-crumbs" />;
  const Icon = KIND_ICON[view.kind];
  const conn = connections.find((c) => c.id === view.connId)?.name;
  return (
    <div className="sd-crumbs">
      {conn ? (
        <>
          <span className="sd-muted sd-hide-narrow">{conn}</span>
          <span className="sd-sep sd-hide-narrow">/</span>
        </>
      ) : null}
      <Icon className="sd-icon" />
      <h1 title={view.project || view.team}>{view.name}</h1>
    </div>
  );
}

function Page(props: { route: Route; loaded: Loaded; write: boolean; go: (href: string, replace?: boolean) => void; onSaved: () => void }) {
  const t = useT();
  const { route, loaded, go } = props;

  if (route.page === "settings")
    return (
      <div className="sd-content">
        <SettingsPage tab={(route.tab as Tab | null) ?? "connections"} onTab={(k) => go(`#/settings/${k}`, true)} onSaved={props.onSaved} />
      </div>
    );

  if (route.page === "home" || loaded.views.length === 0)
    return (
      <div className="sd-content">
        <State icon={<Layers className="sd-icon" />} title={t("home.title")} text={t("home.body")}>
          <a className="sd-btn sd-btn-primary" href="#/settings/connections">
            {t("home.cta")}
          </a>
        </State>
      </div>
    );

  const view = loaded.views.find((v) => v.id === route.id);
  const target = resolve(view, loaded.connections);
  if (!view || !target)
    return (
      <div className="sd-content">
        <State icon={<Layers className="sd-icon" />} title={view ? view.name : t("view.missing")} text={view ? t("view.noConnection") : undefined}>
          <a className="sd-btn" href="#/settings/views">
            {t("view.edit")}
          </a>
        </State>
      </div>
    );

  const setParams = (patch: Record<string, string | null>, replace = false) => {
    const next = new URLSearchParams(route.params);
    for (const [k, v] of Object.entries(patch)) if (v == null || v === "") next.delete(k);
    else next.set(k, v);
    go(viewHref(view.id, next), replace);
  };

  return (
    <WorkView
      key={view.id}
      view={view}
      target={target}
      write={props.write}
      params={route.params}
      setParams={setParams}
      onEditView={() => go("#/settings/views")}
    />
  );
}
